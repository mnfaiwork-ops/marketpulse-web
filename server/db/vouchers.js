const { queryRows, queryOne, withTransaction } = require('./pool')

const MARKETPLACES = ['Shopee', 'TikTok Shop']
const BROADCAST_CATEGORIES = ['Retention', 'Loyal Customer', 'Payday', 'Tanggal Kembar']
const CRM_CATEGORIES = ['Pembeli Baru (Cat 1 & 2)', 'Retention']

function rowTemplate() {
  const rows = []
  for (const marketplace of MARKETPLACES) {
    for (const category of BROADCAST_CATEGORIES) {
      rows.push({ marketplace, section: 'broadcast', category })
    }
    for (const category of CRM_CATEGORIES) {
      rows.push({ marketplace, section: 'crm', category })
    }
  }
  return rows
}

async function getEntriesForDate({ date, brand }) {
  const existing = await queryRows(`
    SELECT marketplace, section, category,
      vouchers_claimed AS "vouchersClaimed", orders, gmv
    FROM voucher_entries
    WHERE date = $1 AND brand = $2
  `, [date, brand])

  const byKey = {}
  for (const r of existing) byKey[`${r.marketplace}|${r.section}|${r.category}`] = r

  const entries = rowTemplate().map(t => {
    const found = byKey[`${t.marketplace}|${t.section}|${t.category}`]
    const vouchersClaimed = found?.vouchersClaimed || 0
    const orders = found?.orders || 0
    const gmv = found?.gmv || 0
    const crPercent = t.section === 'crm' && vouchersClaimed > 0
      ? Math.round((orders / vouchersClaimed) * 1000) / 10
      : null
    return { ...t, vouchersClaimed, orders, gmv, crPercent }
  })

  const crmRows = entries.filter(e => e.section === 'crm')
  const crmClaimed = crmRows.reduce((s, e) => s + e.vouchersClaimed, 0)
  const crmOrders = crmRows.reduce((s, e) => s + e.orders, 0)
  const blendedCR = crmClaimed > 0 ? Math.round((crmOrders / crmClaimed) * 1000) / 10 : null

  return { entries, blendedCR }
}

async function upsertEntries({ date, brand, entries, updatedBy }) {
  if (!date) throw new Error('date is required')

  const upsertSql = `
    INSERT INTO voucher_entries
      (date, brand, marketplace, section, category, vouchers_claimed, orders, gmv,
       created_by, updated_by, updated_at)
    VALUES
      ($1, $2, $3, $4, $5, $6, $7, $8,
       $9, $9, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
    ON CONFLICT(date, brand, marketplace, section, category)
    DO UPDATE SET
      vouchers_claimed = EXCLUDED.vouchers_claimed,
      orders = EXCLUDED.orders,
      gmv = EXCLUDED.gmv,
      created_by = COALESCE(voucher_entries.created_by, EXCLUDED.created_by),
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at
    RETURNING id
  `

  const logSql = `
    INSERT INTO voucher_entry_log
      (entry_id, date, brand, marketplace, section, category,
       vouchers_claimed, orders, gmv, agent, written_at)
    VALUES
      ($1, $2, $3, $4, $5, $6,
       $7, $8, $9, $10, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
  `

  await withTransaction(async (client) => {
    for (const row of entries || []) {
      const vouchersClaimed = Math.round(Number(row.vouchersClaimed) || 0)
      const orders = Math.round(Number(row.orders) || 0)
      const gmv = Math.round(Number(row.gmv) || 0)
      const agent = updatedBy || null

      const { rows } = await client.query(upsertSql, [
        date, brand, row.marketplace, row.section, row.category,
        vouchersClaimed, orders, gmv, agent,
      ])
      const entryId = rows[0].id
      await client.query(logSql, [
        entryId, date, brand, row.marketplace, row.section, row.category,
        vouchersClaimed, orders, gmv, agent,
      ])
    }
  })

  return { ok: true }
}

const METRIC_KEYS = ['vouchersClaimed', 'orders', 'gmv']
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MIN_TREND_DAYS = 3

function pad2(n) { return String(n).padStart(2, '0') }

function daysInMonth(year, month1) {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate()
}

function zeroMetrics() {
  return { vouchersClaimed: 0, orders: 0, gmv: 0 }
}

function classifyTrend(current, previous, windowDays) {
  const diff = current - previous
  if (previous === 0 && current === 0) {
    return { current, previous, diff: 0, pct: null, state: 'no-data' }
  }
  if (previous === 0) {
    return { current, previous, diff, pct: null, state: 'no-prev' }
  }
  const pct = Math.round((diff / previous) * 1000) / 10
  if (windowDays < MIN_TREND_DAYS) {
    return { current, previous, diff, pct, state: 'too-early' }
  }
  return { current, previous, diff, pct, state: diff === 0 ? 'flat' : (diff > 0 ? 'up' : 'down') }
}

async function dailyTotals({ brand, start, end }) {
  const rows = await queryRows(`
    SELECT date,
           SUM(vouchers_claimed) AS "vouchersClaimed",
           SUM(orders)           AS orders,
           SUM(gmv)              AS gmv
    FROM voucher_entries
    WHERE brand = $1 AND date >= $2 AND date <= $3
    GROUP BY date
  `, [brand, start, end])

  const byDay = new Map()
  for (const r of rows) {
    byDay.set(Number(r.date.slice(8, 10)), {
      vouchersClaimed: r.vouchersClaimed || 0,
      orders: r.orders || 0,
      gmv: r.gmv || 0,
    })
  }
  return byDay
}

async function getVoucherComparison({ brand, refDate }) {
  const emptyTrend = {}
  for (const k of METRIC_KEYS) emptyTrend[k] = { current: 0, previous: 0, diff: 0, pct: null, state: 'no-data' }
  const emptyResult = {
    window: { currentStart: null, currentEnd: null, prevStart: null, prevEnd: null, dayOfMonth: 0, prevDays: 0 },
    days: [], totals: { current: zeroMetrics(), previous: zeroMetrics() },
    emptyDays: { current: 0, previous: 0 }, trend: emptyTrend,
  }
  if (!DATE_RE.test(refDate || '') || !brand) return emptyResult

  const year = Number(refDate.slice(0, 4))
  const month = Number(refDate.slice(5, 7))
  const dayOfMonth = Number(refDate.slice(8, 10))

  const prevMonth = month === 1 ? 12 : month - 1
  const prevYear  = month === 1 ? year - 1 : year
  const prevDays  = Math.min(dayOfMonth, daysInMonth(prevYear, prevMonth))

  const currentStart = `${year}-${pad2(month)}-01`
  const currentEnd   = refDate
  const prevStart    = `${prevYear}-${pad2(prevMonth)}-01`
  const prevEnd      = `${prevYear}-${pad2(prevMonth)}-${pad2(prevDays)}`

  const [cur, prev] = await Promise.all([
    dailyTotals({ brand, start: currentStart, end: currentEnd }),
    dailyTotals({ brand, start: prevStart, end: prevEnd }),
  ])

  const days = []
  const totals = { current: zeroMetrics(), previous: zeroMetrics() }
  const emptyDays = { current: 0, previous: 0 }

  for (let d = 1; d <= dayOfMonth; d++) {
    const c = cur.get(d) || null
    const p = d <= prevDays ? (prev.get(d) || null) : null
    days.push({ day: d, current: c, previous: p })

    if (c) { for (const k of METRIC_KEYS) totals.current[k] += c[k] } else { emptyDays.current++ }
    if (d <= prevDays) {
      if (p) { for (const k of METRIC_KEYS) totals.previous[k] += p[k] } else { emptyDays.previous++ }
    }
  }

  const trend = {}
  for (const k of METRIC_KEYS) trend[k] = classifyTrend(totals.current[k], totals.previous[k], dayOfMonth)

  return {
    window: { currentStart, currentEnd, prevStart, prevEnd, dayOfMonth, prevDays },
    days, totals, emptyDays, trend,
  }
}

async function dailyTotalsByDate({ brand, start, end }) {
  const rows = await queryRows(`
    SELECT date,
           SUM(vouchers_claimed) AS "vouchersClaimed",
           SUM(orders)           AS orders,
           SUM(gmv)              AS gmv
    FROM voucher_entries
    WHERE brand = $1 AND date >= $2 AND date <= $3
    GROUP BY date
  `, [brand, start, end])
  return new Map(rows.map(r => [r.date, {
    vouchersClaimed: r.vouchersClaimed || 0, orders: r.orders || 0, gmv: r.gmv || 0,
  }]))
}

function addDaysISO(iso, n) {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

async function getRangeComparison({ brand, start, end, prevStart: ps, prevEnd: pe }) {
  if (!brand || !DATE_RE.test(start || '') || !DATE_RE.test(end || '') || start > end) {
    return { error: 'Periode tidak valid.' }
  }
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1
  const custom = DATE_RE.test(ps || '') && DATE_RE.test(pe || '') && ps <= pe
  const prevEnd = custom ? pe : addDaysISO(start, -1)
  const prevStart = custom ? ps : addDaysISO(prevEnd, -(days - 1))
  const prevDays = Math.round((Date.parse(prevEnd) - Date.parse(prevStart)) / 86400000) + 1

  const [cur, prev] = await Promise.all([
    dailyTotalsByDate({ brand, start, end }),
    dailyTotalsByDate({ brand, start: prevStart, end: prevEnd }),
  ])

  const out = []
  const totals = { current: zeroMetrics(), previous: zeroMetrics() }
  const emptyDays = { current: 0, previous: 0 }
  for (let i = 0; i < Math.max(days, prevDays); i++) {
    const cDate = i < days ? addDaysISO(start, i) : null
    const pDate = i < prevDays ? addDaysISO(prevStart, i) : null
    const c = cDate ? (cur.get(cDate) || null) : null
    const p = pDate ? (prev.get(pDate) || null) : null
    out.push({ day: i + 1, date: cDate, prevDate: pDate, current: c, previous: p })
    if (cDate) { if (c) { for (const k of METRIC_KEYS) totals.current[k] += c[k] } else { emptyDays.current++ } }
    if (pDate) { if (p) { for (const k of METRIC_KEYS) totals.previous[k] += p[k] } else { emptyDays.previous++ } }
  }

  const trend = {}
  for (const k of METRIC_KEYS) trend[k] = classifyTrend(totals.current[k], totals.previous[k], days)

  return {
    window: { currentStart: start, currentEnd: end, prevStart, prevEnd, days, prevDays },
    days: out, totals, emptyDays, trend,
  }
}

async function getRetentionSeries({ months, brand, marketplace }) {
  const b = (!brand || brand === 'All') ? 'All' : brand
  const m = (!marketplace || marketplace === 'All') ? 'All' : marketplace

  const sql = `
    SELECT COALESCE(SUM(vouchers_claimed), 0) AS claimed,
           COALESCE(SUM(orders), 0)           AS orders,
           COALESCE(SUM(gmv), 0)              AS gmv
    FROM voucher_entries
    WHERE substr(date, 1, 7) = $1
      AND section = 'crm' AND category = 'Retention'
      AND ($2 = 'All' OR brand = $2)
      AND ($3 = 'All' OR marketplace = $3)
  `

  const out = []
  for (const month of months || []) {
    const r = await queryOne(sql, [month, b, m])
    out.push({
      month,
      brand: b,
      marketplace: m,
      claimed: r.claimed,
      orders: r.orders,
      gmv: r.gmv,
      redemptionRate: r.claimed > 0 ? Math.round((r.orders / r.claimed) * 1000) / 10 : null,
      gmvPerVoucher: r.claimed > 0 ? Math.round(r.gmv / r.claimed) : null,
    })
  }
  return out
}

async function getPeriodSummary({ brand, start, end, prevStart: ps, prevEnd: pe }) {
  if (!brand || !DATE_RE.test(start || '') || !DATE_RE.test(end || '') || start > end) {
    return { error: 'Periode tidak valid.' }
  }
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1
  const custom = DATE_RE.test(ps || '') && DATE_RE.test(pe || '') && ps <= pe
  const prevEnd = custom ? pe : addDaysISO(start, -1)
  const prevStart = custom ? ps : addDaysISO(prevEnd, -(days - 1))

  const aggSql = `
    SELECT marketplace, section, category,
           COALESCE(SUM(vouchers_claimed), 0) AS "vouchersClaimed",
           COALESCE(SUM(orders), 0)           AS orders,
           COALESCE(SUM(gmv), 0)              AS gmv
    FROM voucher_entries
    WHERE brand = $1 AND date >= $2 AND date <= $3
    GROUP BY marketplace, section, category
  `
  const filledSql = `
    SELECT COUNT(DISTINCT date) AS n FROM voucher_entries
    WHERE brand = $1 AND date >= $2 AND date <= $3
      AND (vouchers_claimed > 0 OR orders > 0 OR gmv > 0)
  `

  const [curRows, prevRows, curFilled, prevFilled] = await Promise.all([
    queryRows(aggSql, [brand, start, end]),
    queryRows(aggSql, [brand, prevStart, prevEnd]),
    queryOne(filledSql, [brand, start, end]),
    queryOne(filledSql, [brand, prevStart, prevEnd]),
  ])

  const key = r => `${r.marketplace}|${r.section}|${r.category}`
  const cur = new Map(curRows.map(r => [key(r), r]))
  const prev = new Map(prevRows.map(r => [key(r), r]))
  const rate = m => (m.vouchersClaimed > 0 ? Math.round((m.orders / m.vouchersClaimed) * 1000) / 10 : null)
  const pick = r => ({ vouchersClaimed: r?.vouchersClaimed || 0, orders: r?.orders || 0, gmv: r?.gmv || 0 })

  const rows = rowTemplate().map(t => {
    const c = pick(cur.get(key(t)))
    const p = pick(prev.get(key(t)))
    return { ...t, current: { ...c, rate: rate(c) }, previous: { ...p, rate: rate(p) } }
  })

  const sectionTotals = (section, side) => {
    const m = zeroMetrics()
    for (const r of rows) if (r.section === section) for (const k of METRIC_KEYS) m[k] += r[side][k]
    return { ...m, rate: rate(m) }
  }
  const totals = {}
  for (const section of ['crm', 'broadcast']) {
    totals[section] = { current: sectionTotals(section, 'current'), previous: sectionTotals(section, 'previous') }
  }

  return {
    window: { start, end, prevStart, prevEnd, days },
    daysWithData: { current: curFilled.n, previous: prevFilled.n },
    rows,
    totals,
  }
}

module.exports = {
  getEntriesForDate,
  getPeriodSummary,
  upsertEntries,
  getVoucherComparison,
  getRangeComparison,
  getRetentionSeries,
  METRIC_KEYS,
  MARKETPLACES,
  BROADCAST_CATEGORIES,
  CRM_CATEGORIES,
}
