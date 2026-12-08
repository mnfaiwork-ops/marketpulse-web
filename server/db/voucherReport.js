const { query, queryRows, queryOne } = require('./pool')
const {
  a1ToR1c1, escapeHtml, numberFormatAttr, cellStyle,
  daysInMonth, monthLabel, previousMonth, meetingWeeks, calendarWeeks,
} = require('./retentionReport')
const { TEMPLATES } = require('./kpiTargets')

const SHOPEE = 'Shopee'
const TIKTOK = 'TikTok Shop'
const PLATFORMS = [SHOPEE, TIKTOK]
const FRIDAY = 5

const STRAY_RATIO = 0.1
const STRAY_MIN_ROWS = 3
const CHECK_RATE_ABOVE = 0.6
const CHECK_RATE_MIN_CLAIMED = 100
const CHECK_AOV_BELOW = 0.5
const CHECK_SPIKE_ABOVE = 3

function pad(n) { return String(n).padStart(2, '0') }
function div(a, b) { return b ? a / b : 0 }
function median(values) {
  const xs = values.filter(v => v > 0).sort((a, b) => a - b)
  if (!xs.length) return 0
  const m = Math.floor(xs.length / 2)
  return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2
}
function rupiah(n) { return 'Rp' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') }
function count(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') }

function isFilled(r) { return r.claimed > 0 || r.orders > 0 }

function cutoffs(rows) {
  const filled = rows.filter(isFilled)
  const withGmv = filled.filter(r => r.gmv > 0)
  return {
    cut: filled.length ? filled[filled.length - 1].day : 0,
    gmvCut: withGmv.length ? withGmv[withGmv.length - 1].day : 0,
  }
}

function spreadSeries(rows) {
  const filled = rows.filter(isFilled)
  const medClaimed = median(filled.map(r => r.claimed))
  const medOrders = median(filled.map(r => r.orders))
  const stray = (r) => filled.length >= STRAY_MIN_ROWS
    && r.claimed < medClaimed * STRAY_RATIO && r.orders < medOrders * STRAY_RATIO
  const days = new Map()
  let start = 1
  let carry = { claimed: 0, orders: 0, gmv: 0 }
  filled.forEach((r, i) => {
    if (i < filled.length - 1 && stray(r)) {
      carry = { claimed: carry.claimed + r.claimed, orders: carry.orders + r.orders, gmv: carry.gmv + r.gmv }
      return
    }
    const span = r.day - start + 1
    for (let d = start; d <= r.day; d++) {
      days.set(d, {
        claimed: (r.claimed + carry.claimed) / span,
        orders: (r.orders + carry.orders) / span,
        gmv: (r.gmv + carry.gmv) / span,
        estimated: span > 1,
      })
    }
    start = r.day + 1
    carry = { claimed: 0, orders: 0, gmv: 0 }
  })
  return days
}

function dailySeries(rows) {
  const days = new Map()
  for (const r of rows) {
    if (isFilled(r)) days.set(r.day, { claimed: r.claimed, orders: r.orders, gmv: r.gmv, estimated: false })
  }
  return days
}

function buildSeries(platform, rows) {
  const sorted = [...rows].sort((a, b) => a.day - b.day)
  return {
    platform,
    hasData: sorted.some(isFilled),
    ...cutoffs(sorted),
    days: platform === TIKTOK ? spreadSeries(sorted) : dailySeries(sorted),
  }
}

function emptyTally() { return { claimed: 0, orders: 0, gmv: 0, gmvOrders: 0 } }

function addTally(a, b) {
  return { claimed: a.claimed + b.claimed, orders: a.orders + b.orders, gmv: a.gmv + b.gmv, gmvOrders: a.gmvOrders + b.gmvOrders }
}

function pairPlatform(cur, prev, cap = {}) {
  const prevHasData = prev.hasData
  const limit = (a, b) => (prevHasData ? Math.min(a, b) : a)
  const cut = Math.min(limit(cur.cut, prev.cut), cap.cut ?? Infinity)
  const gmvCut = Math.min(limit(cur.gmvCut, prev.gmvCut), cut, cap.gmvCut ?? Infinity)
  const excluded = []
  const days = []
  for (let d = 1; d <= cut; d++) {
    const both = cur.days.has(d) && (!prevHasData || prev.days.has(d))
    if (both) days.push(d)
    else if (cur.platform === SHOPEE) excluded.push(d)
  }
  return { platform: cur.platform, cut, gmvCut, days, excluded, cur, prev }
}

function tallyRange(pair, from, to) {
  const current = emptyTally()
  const previous = emptyTally()
  const take = (t, v, d) => {
    if (!v) return
    t.claimed += v.claimed
    t.orders += v.orders
    if (d <= pair.gmvCut) { t.gmv += v.gmv; t.gmvOrders += v.orders }
  }
  for (const d of pair.days) {
    if (d < from || d > to) continue
    take(current, pair.cur.days.get(d), d)
    take(previous, pair.prev.days.get(d), d)
  }
  return { current, previous }
}

function metrics(t) {
  return { claimed: t.claimed, orders: t.orders, rate: div(t.orders, t.claimed), gmv: t.gmv, aov: div(t.gmv, t.gmvOrders) }
}

function buildVoucherReport(input) {
  const { brand, month, compareMonth, weeks, target } = input
  const dim = daysInMonth(month)
  const cap = input.lastDay ? { cut: input.lastDay } : {}
  const series = (rows, p) => buildSeries(p, rows?.[p] || [])
  const pairs = {}
  for (const p of PLATFORMS) pairs[p] = pairPlatform(series(input.rows, p), series(input.previousRows, p), cap)

  const live = PLATFORMS.filter(p => pairs[p].cur.hasData)
  const totalCut = live.length ? Math.min(...live.map(p => pairs[p].cut)) : 0
  const totalGmvCut = live.length ? Math.min(...live.map(p => pairs[p].gmvCut)) : 0
  const capped = PLATFORMS.map(p => pairPlatform(pairs[p].cur, pairs[p].prev, { cut: totalCut, gmvCut: totalGmvCut }))
    .filter(pair => pair.cur.hasData)

  const sumOver = (list, from, to) => list.reduce((acc, pair) => {
    const r = tallyRange(pair, from, to)
    return { current: addTally(acc.current, r.current), previous: addTally(acc.previous, r.previous) }
  }, { current: emptyTally(), previous: emptyTally() })

  const block = (list, cut, gmvCut) => {
    const r = sumOver(list, 1, 31)
    return { cut, gmvCut, current: metrics(r.current), previous: metrics(r.previous) }
  }
  const blocks = {
    total: block(capped, totalCut, totalGmvCut),
    [SHOPEE]: block([pairs[SHOPEE]], pairs[SHOPEE].cut, pairs[SHOPEE].gmvCut),
    [TIKTOK]: block([pairs[TIKTOK]], pairs[TIKTOK].cut, pairs[TIKTOK].gmvCut),
  }

  const goal = {
    claimed: target.claimed * div(totalCut, dim),
    rate: target.rate,
    gmv: target.gmv * div(totalGmvCut, dim),
  }

  const weekResults = weeks.map((w, i) => {
    const hasData = w.start <= totalCut
    const r = sumOver(capped, w.start, w.end)
    const gmvDays = Math.max(0, Math.min(w.end, totalGmvCut) - w.start + 1)
    return {
      label: `Week ${i + 1} (${w.start}-${w.end})`,
      start: w.start, end: w.end, hasData,
      current: metrics(r.current), previous: metrics(r.previous),
      targetGmv: target.gmv * div(gmvDays, dim),
    }
  })

  const compareDim = daysInMonth(compareMonth)
  const merged = (s) => (day) => s.reduce((acc, one) => {
    const v = one.days.get(day)
    if (!v) return acc
    return { claimed: (acc?.claimed || 0) + v.claimed, orders: (acc?.orders || 0) + v.orders, gmv: (acc?.gmv || 0) + v.gmv }
  }, null)
  const curDay = merged(PLATFORMS.map(p => pairs[p].cur))
  const prevDay = merged(PLATFORMS.map(p => pairs[p].prev))
  const dailyRows = []
  for (let day = 1; day <= 31; day++) {
    const notes = []
    if (day <= dim && pairs[TIKTOK].cur.days.get(day)?.estimated) notes.push('TikTok estimasi')
    if (pairs[SHOPEE].excluded.includes(day)) notes.push('Shopee kosong, tidak dihitung')
    dailyRows.push({
      day,
      current: day <= dim ? curDay(day) : null,
      previous: day <= compareDim ? prevDay(day) : null,
      note: notes.join(', '),
    })
  }

  const filledDays = dailyRows.filter(r => r.current && (!input.lastDay || r.day <= input.lastDay)).map(r => r.day)
  const dailyThrough = filledDays.length ? filledDays[filledDays.length - 1] : 0

  return {
    brand, month, compareMonth, dim, target, goal, blocks, weekResults, dailyRows, dailyThrough,
    excludedShopeeDays: pairs[SHOPEE].excluded,
    estimated: dailyRows.some(r => r.note.includes('TikTok')),
  }
}

// ── Sheet ───────────────────────────────────────────────────────────────────

const HEADER = { bg: '#F3F4F6', b: true, h: 'center', bd: 'lrtb' }
const LABEL = { bd: 'lrtb' }
const INT = { fmt: '#,##0', bd: 'lrtb' }
const SHARE = { fmt: '0.0%', bd: 'lrtb' }
const POINT = { fmt: '+0.0;-0.0;0.0', bd: 'lrtb' }
const NOTE = {}
const COLUMNS = 'ABCDEFGHIJKLM'.split('')
const LAST_ROW = 68
const WIDTHS = [150, 100, 100, 100, 100, 110, 100, 100, 110, 180, 100, 110, 100]

function monthsTitle(m) { return `Voucher Retention ${m.brand}: ${monthLabel(m.month)} vs ${monthLabel(m.compareMonth)}` }

function throughText(block) {
  if (!block.cut) return 'Belum ada data.'
  const gmv = block.gmvCut === block.cut ? 'GMV juga sampai tanggal itu.' : (block.gmvCut ? `GMV sampai tanggal ${block.gmvCut}.` : 'GMV belum masuk.')
  return `Data sampai tanggal ${block.cut}. ${gmv}`
}

function buildVoucherCells(m) {
  const cells = new Map()
  const set = (ref, cell, style) => cells.set(ref, { ...cell, style })

  set('A1', { v: monthsTitle(m) }, { b: true })
  set('A2', { v: m.estimated
    ? 'Angka TikTok estimasi: baris sesudah jeda dibagi rata ke tanggal yang kosong. Total bulan sama dengan KPI.'
    : 'Tidak ada angka estimasi di periode ini.' }, NOTE)

  const metricBlock = (top, title, block, withTarget) => {
    const heads = [title, 'LM to date', 'Bulan ini', 'Gap', 'Gap %']
    if (withTarget) heads.push('Target to date', 'vs Target', '% Target')
    heads.forEach((h, i) => set(`${COLUMNS[i]}${top}`, { v: h }, HEADER))
    const row = (offset, label, key, style) => {
      const r = top + offset
      const cur = block.current[key]
      const prev = block.previous[key]
      set(`A${r}`, { v: label }, LABEL)
      set(`B${r}`, { v: prev }, style)
      set(`C${r}`, { v: cur }, style)
      return r
    }
    const gap = (r, cur, prev) => {
      set(`D${r}`, { f: `C${r}-B${r}`, v: cur - prev }, INT)
      set(`E${r}`, { f: `IFERROR(C${r}/B${r}-1,0)`, v: prev ? cur / prev - 1 : 0 }, SHARE)
    }
    const goal = (r, cur, value) => {
      if (!withTarget) return
      set(`F${r}`, { v: value }, INT)
      set(`G${r}`, { f: `C${r}-F${r}`, v: cur - value }, INT)
      set(`H${r}`, { f: `IFERROR(C${r}/F${r},0)`, v: value ? cur / value : 0 }, SHARE)
    }

    const claimed = row(1, 'Claimed', 'claimed', INT)
    gap(claimed, block.current.claimed, block.previous.claimed)
    goal(claimed, block.current.claimed, m.goal.claimed)

    const orders = row(2, 'Order', 'orders', INT)
    gap(orders, block.current.orders, block.previous.orders)

    const rateRow = top + 3
    set(`A${rateRow}`, { v: 'Redemption' }, LABEL)
    set(`B${rateRow}`, { f: `IFERROR(B${orders}/B${claimed},0)`, v: block.previous.rate }, SHARE)
    set(`C${rateRow}`, { f: `IFERROR(C${orders}/C${claimed},0)`, v: block.current.rate }, SHARE)
    set(`D${rateRow}`, { f: `(C${rateRow}-B${rateRow})*100`, v: (block.current.rate - block.previous.rate) * 100 }, POINT)
    set(`E${rateRow}`, { v: 'poin' }, LABEL)
    if (withTarget) {
      set(`F${rateRow}`, { v: m.goal.rate }, SHARE)
      set(`G${rateRow}`, { f: `(C${rateRow}-F${rateRow})*100`, v: (block.current.rate - m.goal.rate) * 100 }, POINT)
      set(`H${rateRow}`, { f: `IFERROR(C${rateRow}/F${rateRow},0)`, v: m.goal.rate ? block.current.rate / m.goal.rate : 0 }, SHARE)
    }

    const gmv = row(4, 'GMV', 'gmv', INT)
    gap(gmv, block.current.gmv, block.previous.gmv)
    goal(gmv, block.current.gmv, m.goal.gmv)

    const aov = row(5, 'AOV', 'aov', INT)
    gap(aov, block.current.aov, block.previous.aov)

    set(`A${top + 6}`, { v: throughText(block) }, NOTE)
  }

  metricBlock(4, 'Total', m.blocks.total, true)
  metricBlock(12, 'Shopee', m.blocks[SHOPEE], false)
  metricBlock(20, 'TikTok (estimasi)', m.blocks[TIKTOK], false)

  ;['Minggu', 'Claimed LM', 'Claimed', 'Order LM', 'Order', 'Redemption LM', 'Redemption', 'Gap poin', 'GMV LM', 'GMV', '% vs LM', 'Target GMV', '% Target']
    .forEach((h, i) => set(`${COLUMNS[i]}28`, { v: h }, HEADER))
  for (let i = 0; i < 5; i++) {
    const r = 29 + i
    const w = m.weekResults[i]
    set(`A${r}`, { v: w ? w.label : '' }, LABEL)
    if (!w || !w.hasData) {
      COLUMNS.slice(1).forEach(col => set(`${col}${r}`, { v: '' }, LABEL))
      continue
    }
    const c = w.current
    const p = w.previous
    const target = w.targetGmv
    set(`B${r}`, { v: p.claimed }, INT)
    set(`C${r}`, { v: c.claimed }, INT)
    set(`D${r}`, { v: p.orders }, INT)
    set(`E${r}`, { v: c.orders }, INT)
    set(`F${r}`, { f: `IFERROR(D${r}/B${r},0)`, v: p.rate }, SHARE)
    set(`G${r}`, { f: `IFERROR(E${r}/C${r},0)`, v: c.rate }, SHARE)
    set(`H${r}`, { f: `(G${r}-F${r})*100`, v: (c.rate - p.rate) * 100 }, POINT)
    set(`I${r}`, { v: p.gmv }, INT)
    set(`J${r}`, { v: c.gmv }, INT)
    set(`K${r}`, { f: `IFERROR(J${r}/I${r}-1,0)`, v: p.gmv ? c.gmv / p.gmv - 1 : 0 }, SHARE)
    set(`L${r}`, { v: target }, INT)
    set(`M${r}`, { f: `IFERROR(J${r}/L${r},0)`, v: target ? c.gmv / target : 0 }, SHARE)
  }

  ;['Tanggal', 'Claimed LM', 'Order LM', 'Redemption LM', 'GMV LM', 'Claimed', 'Order', 'Redemption', 'GMV', 'Keterangan']
    .forEach((h, i) => set(`${COLUMNS[i]}37`, { v: h }, HEADER))
  m.dailyRows.forEach((row, i) => {
    const r = 38 + i
    set(`A${r}`, { v: row.day }, LABEL)
    if (row.day > m.dailyThrough) {
      COLUMNS.slice(1, 10).forEach(col => set(`${col}${r}`, { v: '' }, LABEL))
      return
    }
    const c = row.current || emptyTally()
    const p = row.previous || emptyTally()
    set(`B${r}`, { v: p.claimed }, INT)
    set(`C${r}`, { v: p.orders }, INT)
    set(`D${r}`, { f: `IFERROR(C${r}/B${r},0)`, v: div(p.orders, p.claimed) }, SHARE)
    set(`E${r}`, { v: p.gmv }, INT)
    set(`F${r}`, { v: c.claimed }, INT)
    set(`G${r}`, { v: c.orders }, INT)
    set(`H${r}`, { f: `IFERROR(G${r}/F${r},0)`, v: div(c.orders, c.claimed) }, SHARE)
    set(`I${r}`, { v: c.gmv }, INT)
    set(`J${r}`, { v: row.note }, LABEL)
  })
  return cells
}

function buildVoucherPasteText(m) {
  const cells = buildVoucherCells(m)
  const lines = []
  for (let row = 1; row <= LAST_ROW; row++) {
    lines.push(COLUMNS.map(col => {
      const cell = cells.get(`${col}${row}`)
      if (!cell) return ''
      return cell.f != null ? `=${cell.f}` : String(cell.v ?? '')
    }).join('\t'))
  }
  return lines.join('\n')
}

function buildVoucherPasteHtml(m) {
  const cells = buildVoucherCells(m)
  const rows = []
  for (let row = 1; row <= LAST_ROW; row++) {
    const tds = COLUMNS.map((col, i) => {
      const cell = cells.get(`${col}${row}`)
      const style = cell?.style || {}
      if (!cell) return `<td style="${cellStyle(style)}"></td>`
      const value = typeof cell.v === 'number' ? { 1: 3, 3: cell.v } : { 1: 2, 2: String(cell.v ?? '') }
      let attrs = ` data-sheets-value="${escapeHtml(JSON.stringify(value))}"`
      if (cell.f != null) attrs += ` data-sheets-formula="=${escapeHtml(a1ToR1c1(cell.f, i + 1, row))}"`
      if (style.fmt) attrs += numberFormatAttr(style.fmt)
      return `<td style="${cellStyle(style)}"${attrs}>${escapeHtml(cell.v ?? '')}</td>`
    })
    rows.push(`<tr>${tds.join('')}</tr>`)
  }
  const cols = WIDTHS.map(w => `<col width="${w}"/>`).join('')
  return '<google-sheets-html-origin><table cellspacing="0" cellpadding="0" dir="ltr" border="1" data-sheets-root="1" '
    + `style="table-layout:fixed;border-collapse:collapse;border:none"><colgroup>${cols}</colgroup><tbody>${rows.join('')}</tbody></table></google-sheets-html-origin>`
}

// ── Rows to check ───────────────────────────────────────────────────────────

function dateLabel(date) {
  const [y, m, d] = date.split('-').map(Number)
  return `${d} ${monthLabel(`${y}-${pad(m)}`).split(' ')[0]} ${y}`
}

function findChecks(platform, rows) {
  const filled = rows.filter(isFilled)
  const { gmvDate } = filled.reduce((acc, r) => (r.gmv > 0 ? { gmvDate: r.date } : acc), { gmvDate: '' })
  const medAov = median(filled.filter(r => r.orders > 0 && r.gmv > 0).map(r => r.gmv / r.orders))
  const medRate = median(filled.filter(r => r.claimed > 0).map(r => r.orders / r.claimed))
  const medClaimed = median(filled.map(r => r.claimed))
  const medOrders = median(filled.map(r => r.orders))
  const singleDay = filled.filter((r, i) => {
    if (!i) return false
    return (new Date(r.date) - new Date(filled[i - 1].date)) === 86400000
  })
  const medDay = median(singleDay.map(r => r.claimed))

  const out = []
  filled.forEach((r, i) => {
    const reasons = []
    const prior = filled[i - 1]
    if (r.claimed === 0 && r.orders > 0) reasons.push(`Claimed 0, padahal ada ${count(r.orders)} order.`)
    else if (r.orders > r.claimed) reasons.push(`Order (${count(r.orders)}) lebih banyak dari claimed (${count(r.claimed)}).`)
    else if (r.claimed >= CHECK_RATE_MIN_CLAIMED && r.orders / r.claimed > CHECK_RATE_ABOVE) {
      reasons.push(`Redemption ${(r.orders / r.claimed * 100).toFixed(1).replace('.', ',')}%, biasanya sekitar ${(medRate * 100).toFixed(0)}%.`)
    }
    if (r.orders > 0 && r.gmv > 0 && r.gmv / r.orders < medAov * CHECK_AOV_BELOW) {
      reasons.push(`AOV ${rupiah(r.gmv / r.orders)}, biasanya sekitar ${rupiah(medAov)}. Cek jumlah order dan GMV.`)
    }
    if (r.gmv === 0 && r.orders > 0 && gmvDate && r.date < gmvDate) reasons.push(`GMV 0, padahal ada ${count(r.orders)} order.`)
    if (prior && r.gmv > 0 && r.gmv === prior.gmv) reasons.push(`GMV sama persis dengan ${dateLabel(prior.date)}.`)
    if (filled.length >= STRAY_MIN_ROWS && i < filled.length - 1
      && r.claimed < medClaimed * STRAY_RATIO && r.orders < medOrders * STRAY_RATIO) {
      reasons.push('Angkanya jauh lebih kecil dari baris lain. Cek apakah sudah lengkap.')
    }
    if (platform === TIKTOK && medDay && singleDay.includes(r) && r.claimed > medDay * CHECK_SPIKE_ABOVE) {
      reasons.push(`Claimed jauh di atas hari biasa (sekitar ${count(medDay)} per hari). Cek apakah ini angka satu hari atau rangkuman beberapa hari.`)
    }
    if (reasons.length) {
      out.push({
        key: `${platform}|${r.date}`,
        signature: `${r.claimed}|${r.orders}|${r.gmv}`,
        platform, date: r.date, dateLabel: dateLabel(r.date),
        claimed: r.claimed, orders: r.orders, gmv: r.gmv,
        person: r.updatedBy || 'Tim',
        reasons,
      })
    }
  })
  return out
}

function buildInstructions(checks) {
  const people = new Map()
  for (const c of checks) {
    if (!people.has(c.person)) people.set(c.person, [])
    people.get(c.person).push(c)
  }
  return [...people].map(([person, list]) => {
    const items = list.map((c, i) => [
      `${i + 1}. ${c.platform}, ${c.dateLabel}`,
      `Tercatat: claimed ${count(c.claimed)}, order ${count(c.orders)}, GMV ${rupiah(c.gmv)}`,
      ...c.reasons,
    ].join('\n'))
    const text = [
      `${person}, tolong cek data voucher Retention ini ke Seller Center:`,
      items.join('\n\n'),
      'Kalau ada yang salah, buka menu Voucher, pilih tanggalnya, betulkan angka di baris CRM Retention, lalu Simpan.',
      'Kalau angkanya sudah benar, atau satu baris ternyata rangkuman beberapa hari, kabari aku. Untuk rangkuman, sertakan rentang tanggalnya.',
      'Setelah semua dicek, export .mpx dari menu Kirim ke Manager dan kirim filenya ke aku.',
    ].join('\n\n')
    return { person, count: list.length, text }
  })
}

// ── Database ────────────────────────────────────────────────────────────────

async function readJson(key) {
  const row = await queryOne('SELECT value FROM app_settings WHERE key = $1', [key])
  if (!row) return null
  try { return JSON.parse(row.value) } catch { return null }
}

async function writeJson(key, value) {
  await query(`
    INSERT INTO app_settings (key, value) VALUES ($1, $2)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `, [key, JSON.stringify(value)])
}

async function loadWeekSettings(brand, ym) {
  const saved = await readJson(`retention_weeks:${brand}:${ym}`)
  if (saved && saved.mode === 'custom' && Array.isArray(saved.weeks)) return saved
  if (saved && saved.mode === 'calendar') return { ...saved, weeks: calendarWeeks(ym) }
  const meetingDay = saved?.meetingDay ?? FRIDAY
  return { mode: 'meeting', meetingDay, weeks: meetingWeeks(ym, meetingDay) }
}

async function queryVoucherRows(brand, ym) {
  const list = await queryRows(`
    SELECT date, marketplace, vouchers_claimed AS claimed, orders, gmv, updated_by AS "updatedBy"
    FROM voucher_entries
    WHERE brand = $1 AND section = 'crm' AND category = 'Retention' AND substr(date, 1, 7) = $2
    ORDER BY date
  `, [brand, ym])
  const byPlatform = {}
  for (const r of list) {
    (byPlatform[r.marketplace] ||= []).push({ ...r, day: Number(r.date.slice(8, 10)) })
  }
  return byPlatform
}

async function kpiDefault(brand, ym, metric) {
  const saved = await queryOne(`
    SELECT target_value AS value FROM kpi_targets
    WHERE metric = $1 AND brand = $2 AND period_start <= $3 AND period_end >= $4
    ORDER BY id DESC LIMIT 1
  `, [metric, brand, ym, ym])
  if (saved) return saved.value
  for (const t of TEMPLATES) {
    if (t.periodStart > ym || t.periodEnd < ym) continue
    const row = t.rows.find(r => r.metric === metric && r.brand === brand)
    if (row) return row.targetValue
  }
  return 0
}

async function voucherTargets(brand, ym) {
  const saved = await readJson(`voucher_target:${brand}:${ym}`)
  const claimed = saved?.claimed ?? await kpiDefault(brand, ym, 'voucher_floor')
  const ratePct = saved?.ratePct ?? await kpiDefault(brand, ym, 'redemption_rate')
  return {
    claimed,
    rate: ratePct / 100,
    gmv: saved?.gmv ?? 0,
    saved: !!saved,
  }
}

async function saveVoucherTarget({ brand, month, claimed, ratePct, gmv }) {
  await writeJson(`voucher_target:${brand}:${month}`, {
    claimed: Number(claimed) || 0, ratePct: Number(ratePct) || 0, gmv: Number(gmv) || 0,
  })
  return { ok: true }
}

async function checkedRows(brand) {
  return (await readJson(`voucher_checked:${brand}`)) || {}
}

async function markVoucherChecked({ brand, key, signature }) {
  const current = await checkedRows(brand)
  await writeJson(`voucher_checked:${brand}`, { ...current, [key]: signature })
  return { ok: true }
}

async function getVoucherReport({ brand, month, compareMonth, lastDay }) {
  const compare = compareMonth || previousMonth(month)
  const [rows, previousRows, target, weeksObj, done] = await Promise.all([
    queryVoucherRows(brand, month),
    queryVoucherRows(brand, compare),
    voucherTargets(brand, month),
    loadWeekSettings(brand, month),
    checkedRows(brand),
  ])

  const model = buildVoucherReport({
    brand, month, compareMonth: compare,
    lastDay: Number(lastDay) || 0,
    weeks: weeksObj.weeks,
    target, rows, previousRows,
  })

  const months = [compare, month].sort()
  const checks = PLATFORMS.flatMap(p => findChecks(p, months.flatMap(ym => (ym === month ? rows[p] : previousRows[p]) || [])))
    .filter(c => done[c.key] !== c.signature)
    .sort((a, b) => a.date.localeCompare(b.date))

  return {
    ...model,
    targetSaved: target.saved,
    checks,
    instructions: buildInstructions(checks),
    pasteText: buildVoucherPasteText(model),
    pasteHtml: buildVoucherPasteHtml(model),
  }
}

module.exports = {
  buildVoucherReport, buildVoucherCells, buildVoucherPasteText, buildVoucherPasteHtml, buildSeries,
  findChecks, buildInstructions, getVoucherReport, saveVoucherTarget, markVoucherChecked,
}
