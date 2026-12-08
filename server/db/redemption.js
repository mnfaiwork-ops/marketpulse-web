const { query, queryRows, queryOne } = require('./pool')
const { isLowRepurchase } = require('./productNames')

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const SETTINGS_KEY = 'redemption_settings'
const TIKTOK = 'TikTok Shop'
const SHOPEE = 'Shopee'
const CHECKPOINTS = { 3: [3], 2: [2], all: [2, 3] }

const DEFAULT_SETTINGS = {
  windowDays: 90,
  toleranceRp: 100,
  nominal: { Amura: 20000, Reglow: 7000 },
}

function daysBetween(fromLocal, toLocal) {
  const t = s => Date.parse(s.replace(' ', 'T') + (s.length === 16 ? ':00Z' : 'Z'))
  return Math.floor((t(toLocal) - t(fromLocal)) / 86400000)
}

function shiftLocal(local, days) {
  const d = new Date(local.slice(0, 16).replace(' ', 'T') + ':00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 16).replace('T', ' ')
}

const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null)

async function getSettings() {
  let stored = {}
  try {
    const row = await queryOne('SELECT value FROM app_settings WHERE key = $1', [SETTINGS_KEY])
    if (row) stored = JSON.parse(row.value) || {}
  } catch {
    stored = {}
  }
  const pick = (k) => (Number.isInteger(stored[k]) ? stored[k] : DEFAULT_SETTINGS[k])
  const nominal = { ...DEFAULT_SETTINGS.nominal }
  if (stored.nominal && typeof stored.nominal === 'object') {
    for (const [brand, v] of Object.entries(stored.nominal)) if (Number.isInteger(v) && v > 0) nominal[brand] = v
  }
  return { windowDays: pick('windowDays'), toleranceRp: pick('toleranceRp'), nominal }
}

async function saveSettings(input) {
  const s = input || {}
  const int = (v) => Number.isInteger(v)
  if (!int(s.windowDays) || s.windowDays < 1 || s.windowDays > 365) return { error: 'Jendela harus 1–365 hari.' }
  if (!int(s.toleranceRp) || s.toleranceRp < 0) return { error: 'Toleransi harus angka bulat ≥ 0.' }
  if (!s.nominal || typeof s.nominal !== 'object') return { error: 'Nominal voucher wajib diisi.' }
  for (const [brand, v] of Object.entries(s.nominal)) {
    if (!int(v) || v <= 0) return { error: `Nominal voucher ${brand} harus angka bulat > 0.` }
  }
  const value = JSON.stringify({
    windowDays: s.windowDays, toleranceRp: s.toleranceRp, nominal: s.nominal,
  })
  await query(`
    INSERT INTO app_settings (key, value) VALUES ($1, $2)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `, [SETTINGS_KEY, value])
  return { ok: true, settings: await getSettings() }
}

function emptyTally() {
  return {
    sent: 0, sentShopee: 0, sentTiktok: 0, reordered: 0,
    voucher: 0, reorderUntracked: 0, reorderUnknown: 0, reorderNoVoucher: 0, pending: 0, none: 0,
    gmvReorder: 0, gmvVoucher: 0, reorderRate: null, voucherRate: null, untrackedRate: null,
  }
}

const STATUS_FIELD = {
  voucher: 'voucher', reorder_untracked: 'reorderUntracked', reorder_unknown: 'reorderUnknown',
  reorder_no_voucher: 'reorderNoVoucher', pending: 'pending', none: 'none',
}

function tally(rows) {
  const t = emptyTally()
  for (const r of rows) {
    t.sent++
    if (r.marketplace === SHOPEE) t.sentShopee++
    if (r.marketplace === TIKTOK) t.sentTiktok++
    t[STATUS_FIELD[r.status]]++
    t.gmvReorder += r.gmvInWindow
    t.gmvVoucher += r.gmvVoucher
  }
  t.reordered = t.voucher + t.reorderUntracked + t.reorderUnknown + t.reorderNoVoucher
  t.reorderRate = pct(t.reordered, t.sent)
  t.voucherRate = pct(t.voucher, t.sentShopee)
  t.untrackedRate = pct(t.reorderUntracked, t.sentTiktok)
  return t
}

async function getRedemption({ brand, marketplace = 'All', start, end, cs = 'All', checkpoint = '3', today } = {}) {
  if (!brand || !DATE_RE.test(start || '') || !DATE_RE.test(end || '') || start > end || !DATE_RE.test(today || '')) {
    return { error: 'Periode tidak valid.' }
  }
  const cps = Object.hasOwn(CHECKPOINTS, checkpoint) ? CHECKPOINTS[checkpoint] : null
  if (!cps) return { error: 'Checkpoint tidak valid.' }
  const settings = await getSettings()
  const nominal = settings.nominal[brand]
  if (!nominal) return { error: `Nominal voucher untuk ${brand} belum diatur.` }
  const tol = settings.toleranceRp

  const contactSql = n => `
    SELECT j.id AS "journeyId", j.customer_id AS "customerId", j.order_id AS "cpOrderId",
           c.username AS username, o.marketplace AS marketplace,
           o.order_date AS "cpOrderDate", po.name AS "cpProduct",
           ${n} AS cp, j.cp${n}_updated_by AS cs,
           to_char(j.cp${n}_contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS') AS "sentAt"
    FROM onboarding_journey j
    JOIN orders o ON o.order_id = j.order_id
    LEFT JOIN products_dim po ON po.id = o.product_id
    LEFT JOIN customers c ON c.id = j.customer_id
    WHERE j.cp${n}_status IN ('Sent', 'Responded', 'Done')
      AND j.cp${n}_contacted_at IS NOT NULL
      AND j.customer_id IS NOT NULL
      AND o.brand = $1
  `
  const contacts = await queryRows(`
    SELECT * FROM (${cps.map(contactSql).join(' UNION ALL ')}) AS sub
    WHERE "sentAt" IS NOT NULL
    ORDER BY "sentAt", "journeyId", cp
  `, [brand])

  const sentByCustomer = new Map()
  for (const e of contacts) {
    if (!sentByCustomer.has(e.customerId)) sentByCustomer.set(e.customerId, [])
    sentByCustomer.get(e.customerId).push(e.sentAt)
  }
  const events = contacts.filter(e => {
    const day = e.sentAt.slice(0, 10)
    return day >= start && day <= end && (marketplace === 'All' || e.marketplace === marketplace)
  })

  const ordersSql = `
    SELECT order_id AS "orderId", order_date AS "orderDate", amount, marketplace,
           seller_voucher AS "sellerVoucher"
    FROM orders
    WHERE customer_id = $1 AND brand = $2 AND order_id != $3
      AND COALESCE(status, '') != 'Dibatalkan'
      AND order_date > substr($4, 1, 16)
      AND order_date <= $5
    ORDER BY order_date, order_id
  `

  const priorSql = `
    SELECT LEAST(COUNT(DISTINCT order_day), 2) AS n FROM orders
    WHERE customer_id = $1 AND brand = $2 AND status != 'Dibatalkan' AND order_day < LEFT($3, 10)
  `
  const itemsSql = `
    SELECT p.name AS name
    FROM order_items i
    JOIN products_dim p ON p.id = i.product_id
    WHERE i.order_id = $1
  `
  const priorityByJourney = new Map()
  async function priorityOf(e) {
    let p = priorityByJourney.get(e.journeyId)
    if (p) return p
    const priorRow = await queryOne(priorSql, [e.customerId, brand, e.cpOrderDate])
    const prior = priorRow.n
    if (prior >= 1) p = prior
    else {
      const itemRows = await queryRows(itemsSql, [e.cpOrderId])
      const names = itemRows.map(i => i.name)
      if (!names.length) names.push(e.cpProduct || '')
      p = names.every(n => isLowRepurchase(brand, n) === 1) ? 4 : 3
    }
    priorityByJourney.set(e.journeyId, p)
    return p
  }

  function classify(order) {
    if (order.marketplace === TIKTOK) return { kind: 'untracked', detected: null }
    if (order.sellerVoucher == null) return { kind: 'unknown', detected: null }
    return { kind: Math.abs(order.sellerVoucher - nominal) <= tol ? 'match' : 'no', detected: order.sellerVoucher }
  }

  const coverageMap = new Map()
  const rows = []
  for (const e of events) {
    const next = sentByCustomer.get(e.customerId).find(t => t > e.sentAt)
    let windowEnd = shiftLocal(e.sentAt, settings.windowDays)
    if (next && next.slice(0, 16) < windowEnd) windowEnd = next.slice(0, 16)
    const [orderRows, priority] = await Promise.all([
      queryRows(ordersSql, [e.customerId, brand, e.cpOrderId, e.sentAt, windowEnd]),
      priorityOf(e),
    ])
    const judged = orderRows.map(o => ({ ...o, ...classify(o) }))
    const hit = judged.find(o => o.kind === 'match')
    let status, reason = null
    let shown = null
    if (hit) {
      status = 'voucher'
      shown = hit
    } else if (judged.length) {
      shown = judged[0]
      if (judged.some(o => o.kind === 'unknown')) { status = 'reorder_unknown'; reason = 'no_data' }
      else if (judged.some(o => o.kind === 'untracked')) status = 'reorder_untracked'
      else status = 'reorder_no_voucher'
    } else {
      status = windowEnd.slice(0, 10) >= today ? 'pending' : 'none'
    }

    for (const o of judged) {
      if (o.kind !== 'unknown') continue
      let c = coverageMap.get(o.marketplace)
      if (!c) coverageMap.set(o.marketplace, (c = { marketplace: o.marketplace, ids: new Set(), minDate: null, maxDate: null }))
      c.ids.add(o.orderId)
      const d = o.orderDate.slice(0, 10)
      if (!c.minDate || d < c.minDate) c.minDate = d
      if (!c.maxDate || d > c.maxDate) c.maxDate = d
    }

    rows.push({
      journeyId: e.journeyId,
      cp: e.cp,
      priority,
      customerId: e.customerId,
      username: e.username,
      marketplace: e.marketplace,
      cs: e.cs || null,
      sentAt: e.sentAt,
      windowEnd,
      status,
      reason,
      orderId: shown ? shown.orderId : null,
      orderDate: shown ? shown.orderDate : null,
      daysAfter: shown ? daysBetween(e.sentAt, shown.orderDate) : null,
      amount: shown ? shown.amount : null,
      detectedVoucher: shown ? shown.detected : null,
      ordersInWindow: judged.length,
      gmvInWindow: judged.reduce((s, o) => s + (o.amount || 0), 0),
      gmvVoucher: hit ? hit.amount || 0 : 0,
    })
  }

  const csGroups = new Map()
  for (const r of rows) {
    const key = r.cs || '—'
    if (!csGroups.has(key)) csGroups.set(key, [])
    csGroups.get(key).push(r)
  }
  const byCs = [...csGroups].map(([name, list]) => ({ cs: name, ...tally(list) }))
    .sort((a, b) => (a.cs === '—') - (b.cs === '—') || b.sent - a.sent || a.cs.localeCompare(b.cs))

  const picked = cs === 'All' ? rows : rows.filter(r => (r.cs || '—') === cs)

  const monthGroups = new Map()
  for (const r of picked) {
    const key = r.sentAt.slice(0, 7) + '|' + r.marketplace
    if (!monthGroups.has(key)) monthGroups.set(key, [])
    monthGroups.get(key).push(r)
  }
  const byMonth = [...monthGroups].map(([key, list]) => {
    const [month, mp] = key.split('|')
    const windowClosesOn = list.reduce((m, r) => (r.windowEnd.slice(0, 10) > m ? r.windowEnd.slice(0, 10) : m), '')
    return { month, marketplace: mp, ...tally(list), windowOpen: windowClosesOn >= today, windowClosesOn }
  }).sort((a, b) => b.month.localeCompare(a.month) || a.marketplace.localeCompare(b.marketplace))

  const typeGroups = new Map()
  for (const r of picked) {
    if (!typeGroups.has(r.priority)) typeGroups.set(r.priority, [])
    typeGroups.get(r.priority).push(r)
  }
  const byType = [...typeGroups].map(([priority, list]) => ({ priority, ...tally(list) }))
    .sort((a, b) => a.priority - b.priority)

  const coverage = [...coverageMap.values()].map(c => ({
    marketplace: c.marketplace, orders: c.ids.size, minDate: c.minDate, maxDate: c.maxDate,
  }))

  return {
    settings,
    window: { start, end, today },
    coverage,
    checkpoint: String(checkpoint),
    totals: tally(picked),
    byMonth,
    byCs,
    byType,
    customers: [...picked].sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.journeyId - a.journeyId || b.cp - a.cp),
  }
}

module.exports = { getRedemption, getSettings, saveSettings, DEFAULT_SETTINGS }
