const { query, queryRows, queryOne, withTransaction, getPool } = require('./pool')
const { REPORT_CELL_STYLES } = require('./retentionReportTemplateData')

// Report Weekly Marketplace: the figures of the A1 Retention sheet "New Marketplaces"
// and the cells they land in. Rows are calendar days of the order's creation time;
// unlike the WhatsApp sheet there is no 14:00 cutoff and no Sunday split.

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

const MAX_WEEKS = 5
// A first week this short joins the next one, so a month never needs a sixth column.
const MERGE_FIRST_WEEK_DAYS = 2
const FRIDAY = 5

// The only target the workbook states. Every other month starts empty and is filled
// on the screen, so no figure is made up.
const KNOWN_TARGETS = { 'Amura:2026-10': 1_150_000_000 }

function parts(ym) { return ym.split('-').map(Number) }
function pad(n) { return String(n).padStart(2, '0') }
function daysInMonth(ym) { const [y, m] = parts(ym); return new Date(y, m, 0).getDate() }
function weekday(ym, day) { const [y, m] = parts(ym); return new Date(y, m - 1, day).getDay() }
function monthLabel(ym) { const [y, m] = parts(ym); return `${MONTHS[m - 1]} ${y}` }
function previousMonth(ym) {
  const [y, m] = parts(ym)
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`
}
function div(a, b) { return b ? a / b : 0 }
function round2(n) { return Math.round(n * 100) / 100 }

/** Weeks ending the day before the meeting: Friday meetings report Friday through Thursday. */
function meetingWeeks(ym, meetingDay) {
  const dim = daysInMonth(ym)
  const lastWeekday = (meetingDay + 6) % 7
  const weeks = []
  let start = 1
  for (let d = 1; d <= dim; d++) {
    if (weekday(ym, d) === lastWeekday || d === dim) {
      weeks.push({ start, end: d })
      start = d + 1
    }
  }
  if (weeks.length > 1 && weeks[0].end - weeks[0].start + 1 <= MERGE_FIRST_WEEK_DAYS) {
    weeks.splice(0, 2, { start: 1, end: weeks[1].end })
  }
  return weeks
}

function calendarWeeks(ym) {
  const dim = daysInMonth(ym)
  const weeks = []
  for (let start = 1; start <= dim; start += 7) weeks.push({ start, end: Math.min(start + 6, dim) })
  return weeks.length > MAX_WEEKS
    ? [...weeks.slice(0, MAX_WEEKS - 1), { start: weeks[MAX_WEEKS - 1].start, end: dim }]
    : weeks
}

/** Splits the week holding `day` right after it, or joins it to the next week if a week ends there. */
function toggleWeekBoundary(weeks, day) {
  const i = weeks.findIndex(w => w.start <= day && day <= w.end)
  if (i < 0) return weeks
  const w = weeks[i]
  if (w.end === day) {
    const next = weeks[i + 1]
    if (!next) return weeks
    return [...weeks.slice(0, i), { start: w.start, end: next.end }, ...weeks.slice(i + 2)]
  }
  if (weeks.length >= MAX_WEEKS) return weeks
  return [...weeks.slice(0, i), { start: w.start, end: day }, { start: day + 1, end: w.end }, ...weeks.slice(i + 1)]
}

/**
 * The last date worth reporting. A closed month runs to its end. In the running month today is
 * still partial, and with a meeting day the report stops at the last date before a meeting.
 */
function defaultLastDay(ym, latestDataDay, now, meetingDay) {
  const nowYm = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`
  if (ym < nowYm) return Math.min(latestDataDay, daysInMonth(ym))
  if (ym > nowYm) return 0
  const latest = Math.min(latestDataDay, now.getDate() - 1)
  if (latest < 1) return 0
  if (meetingDay != null) {
    const stop = (meetingDay + 6) % 7
    for (let d = latest; d >= 1; d--) if (weekday(ym, d) === stop) return d
  }
  return latest
}

function emptyDay() { return { productSold: 0, tx: 0, gmv: 0 } }

function dayRow(day, bucket) {
  return {
    day,
    productSold: bucket.productSold,
    tx: bucket.tx,
    gmv: round2(bucket.gmv),
    aov: bucket.tx ? round2(bucket.gmv / bucket.tx) : null,
    rpu: bucket.productSold ? round2(bucket.gmv / bucket.productSold) : null,
  }
}

function buildRows(byDayMap, lastDay) {
  const rows = []
  for (let day = 1; day <= lastDay; day++) rows.push(dayRow(day, byDayMap.get(day) || emptyDay()))
  return rows
}

function totals(rows) {
  const productSold = rows.reduce((s, r) => s + r.productSold, 0)
  const tx = rows.reduce((s, r) => s + r.tx, 0)
  const gmv = round2(rows.reduce((s, r) => s + r.gmv, 0))
  return { productSold, tx, gmv, aov: div(gmv, tx), rpu: div(gmv, productSold) }
}

/**
 * @param {object} input brand, month, compareMonth, gmvMode, current and previous (Map day to
 *   {productSold, tx, gmv}), lastDay, weeks ([{start, end}]), targetGmv, targetAov
 */
function buildReport(input) {
  const throughDay = Math.min(input.lastDay, daysInMonth(input.month))
  const currentRows = buildRows(input.current, throughDay)
  const previousRows = buildRows(input.previous, daysInMonth(input.compareMonth))
  const sumGmv = (rows, from, to) => rows.filter(r => r.day >= from && r.day <= to).reduce((s, r) => s + r.gmv, 0)
  const dim = daysInMonth(input.month)
  const weekResults = input.weeks.map((w, i) => {
    const end = Math.min(w.end, throughDay)
    const hasData = w.start <= throughDay
    return {
      label: `${i + 1} (${w.start}-${w.end})`,
      hasData,
      lm: hasData ? round2(sumGmv(previousRows, w.start, end)) : 0,
      target: hasData ? (input.targetGmv / dim) * (end - w.start + 1) : 0,
      running: hasData ? round2(sumGmv(currentRows, w.start, end)) : 0,
    }
  })
  return {
    ...input,
    throughDay,
    currentRows,
    previousRows,
    currentTotal: totals(currentRows),
    previousToDate: totals(previousRows.filter(r => r.day <= throughDay)),
    targetTx: div(input.targetGmv, input.targetAov),
    weekResults,
  }
}

const FIRST_ROW = 3
const WEEK_COLS = ['H', 'I', 'J', 'K', 'L']
function sheetRow(day) { return FIRST_ROW + day - 1 }

function writeTable(cells, rows, [dayCol, soldCol, txCol, gmvCol, aovCol, rpuCol]) {
  for (let day = 1; day <= 31; day++) cells.set(`${dayCol}${sheetRow(day)}`, { v: day })
  for (const r of rows) {
    const row = sheetRow(r.day)
    cells.set(`${soldCol}${row}`, { v: r.productSold })
    cells.set(`${txCol}${row}`, { v: r.tx })
    cells.set(`${gmvCol}${row}`, { v: r.gmv })
    if (r.aov != null) cells.set(`${aovCol}${row}`, { v: r.aov })
    if (r.rpu != null) cells.set(`${rpuCol}${row}`, { v: r.rpu })
  }
}

/** Every cell the report fills, keyed by reference. Formulas carry their computed value too. */
function buildReportCells(m) {
  const cells = new Map()
  cells.set('A1', { v: `${monthLabel(m.compareMonth)} Performance` })
  cells.set('J1', { v: `${monthLabel(m.month)} Performance` })
  writeTable(cells, m.previousRows, ['A', 'B', 'C', 'D', 'E', 'F'])
  writeTable(cells, m.currentRows, ['J', 'K', 'L', 'M', 'N', 'O'])

  const t = m.currentTotal
  cells.set('K34', { f: 'SUM(K3:K33)', v: t.productSold })
  cells.set('L34', { f: 'SUM(L3:L33)', v: t.tx })
  cells.set('M34', { f: 'SUM(M3:M33)', v: t.gmv })
  cells.set('N34', { f: 'IFERROR(M34/L34,0)', v: t.aov })
  cells.set('O34', { f: 'IFERROR(M34/K34,0)', v: t.rpu })

  const p = m.previousToDate
  const lastRow = m.throughDay ? sheetRow(m.throughDay) : FIRST_ROW
  cells.set('B40', { f: `SUM(C${FIRST_ROW}:C${lastRow})`, v: p.tx })
  cells.set('C40', { f: `SUM(D${FIRST_ROW}:D${lastRow})`, v: p.gmv })
  cells.set('D40', { f: 'IFERROR(C40/B40,0)', v: p.aov })
  cells.set('B41', { f: 'L34', v: t.tx })
  cells.set('C41', { f: 'M34', v: t.gmv })
  cells.set('D41', { f: 'N34', v: t.aov })
  cells.set('B42', { f: 'B41-B40', v: t.tx - p.tx })
  cells.set('C42', { f: 'C41-C40', v: t.gmv - p.gmv })
  cells.set('D42', { f: 'D41-D40', v: t.aov - p.aov })
  cells.set('B43', { f: 'B41-B45', v: t.tx - m.targetTx })
  cells.set('C43', { f: 'C41-C45', v: t.gmv - m.targetGmv })
  cells.set('D43', { f: 'D41-D45', v: t.aov - m.targetAov })
  cells.set('A45', { v: 'Target' })
  cells.set('B45', { f: 'IFERROR(C45/D45,0)', v: m.targetTx })
  cells.set('C45', { v: m.targetGmv })
  cells.set('D45', { v: m.targetAov })

  const dim = daysInMonth(m.month)
  m.weekResults.forEach((w, i) => {
    const c = WEEK_COLS[i]
    cells.set(`${c}43`, { v: w.label })
    if (!w.hasData) return
    const range = m.weeks[i]
    const end = Math.min(range.end, m.throughDay)
    const from = sheetRow(range.start)
    const to = sheetRow(end)
    cells.set(`${c}44`, { f: `SUM(D${from}:D${to})`, v: w.lm })
    cells.set(`${c}45`, { f: `($C$45/${dim})*${end - range.start + 1}`, v: w.target })
    cells.set(`${c}46`, { f: `SUM(M${from}:M${to})`, v: w.running })
    cells.set(`${c}47`, { f: `${c}46-${c}44`, v: w.running - w.lm })
    cells.set(`${c}48`, { f: `${c}46-${c}45`, v: w.running - w.target })
    cells.set(`${c}49`, { f: `IFERROR((${c}46-${c}44)/${c}44,0)`, v: div(w.running - w.lm, w.lm) })
    cells.set(`${c}50`, { f: `IFERROR((${c}46-${c}45)/${c}45,0)`, v: div(w.running - w.target, w.target) })
  })
  const reached = m.weekResults.filter(w => w.hasData)
  const sum = (key) => reached.reduce((s, w) => s + w[key], 0)
  const lm = sum('lm')
  const target = sum('target')
  const running = sum('running')
  cells.set('M44', { f: 'SUM(H44:L44)', v: lm })
  cells.set('M45', { f: 'SUM(H45:L45)', v: target })
  cells.set('M46', { f: 'SUM(H46:L46)', v: running })
  cells.set('M47', { f: 'SUM(H47:L47)', v: running - lm })
  cells.set('M48', { f: 'SUM(H48:L48)', v: running - target })
  cells.set('M49', { f: 'IFERROR((M46-M44)/M44,0)', v: div(running - lm, lm) })
  cells.set('M50', { f: 'IFERROR((M46-M45)/M45,0)', v: div(running - target, target) })
  return cells
}

/** Labels the template already holds. The paste covers the whole block, so it must carry them. */
const HEADERS = ['created_at_date', 'product_sold', 'total_tx', 'gmv', 'aov', 'rpu']
const STATIC_LABELS = {
  J34: 'Total', A39: 'Monthly', B39: 'Closing', C39: 'GMV', D39: 'AOV', A40: 'Previous', A41: 'Current',
  A42: 'Monthly Gap', A43: 'Target Gap', G43: 'Week', M43: 'Total', G44: 'LM Achievement',
  G45: 'Weekly Breakdown Target', G46: 'Running Rate', G47: 'vs LM Achievement', G48: 'vs Breakdown',
  G49: '% Last month', G50: '% Target',
}
HEADERS.forEach((h, i) => {
  STATIC_LABELS[`${'ABCDEF'[i]}2`] = h
  STATIC_LABELS[`${'JKLMNO'[i]}2`] = h
})

const PASTE_COLUMNS = 'ABCDEFGHIJKLMNO'.split('')
const PASTE_LAST_ROW = 50

/**
 * Tab-separated A1:O50, pasted at A1 of the team's live sheet. Pasting into the existing sheet
 * keeps its charts, which Slides links to. Empty cells are included so leftovers are cleared.
 */
function buildSheetPasteText(m) {
  const cells = buildReportCells(m)
  const lines = []
  for (let row = 1; row <= PASTE_LAST_ROW; row++) {
    lines.push(PASTE_COLUMNS.map(col => {
      const ref = `${col}${row}`
      const cell = cells.get(ref)
      if (cell) return cell.f != null ? `=${cell.f}` : String(cell.v ?? '')
      return STATIC_LABELS[ref] ?? ''
    }).join('\t'))
  }
  return lines.join('\n')
}

// Google Sheets reads its own attributes on a pasted HTML table: formulas in R1C1, the value and
// the number format per cell. Unlike plain text this keeps the title merges and brings the look
// along, so a sheet whose cells were formatted by hand row by row still comes out even.
function a1ToR1c1(formula, col, row) {
  return formula.replace(/(\$?)([A-Z]{1,2})(\$?)(\d+)/g, (_, absCol, c, absRow, r) => {
    const target = c.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0)
    const rowPart = absRow ? `R${r}` : Number(r) === row ? 'R' : `R[${Number(r) - row}]`
    const colPart = absCol ? `C${target}` : target === col ? 'C' : `C[${target - col}]`
    return rowPart + colPart
  })
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function numberFormatAttr(fmt) {
  const type = fmt.includes('%') ? 3 : 2
  return ` data-sheets-numberformat="${escapeHtml(JSON.stringify({ 1: type, 2: fmt, 3: 1 }))}"`
}

const BORDER_SIDES = { l: 'left', r: 'right', t: 'top', b: 'bottom' }
const COLUMN_WIDTHS = [110, 95, 95, 125, 95, 95, 195, 120, 120, 120, 120, 120, 120, 100, 100]

function cellStyle(s) {
  const parts = ['font-family:Arial', 'font-size:10pt', 'vertical-align:bottom']
  if (s.bg) parts.push(`background-color:${s.bg}`)
  if (s.b) parts.push('font-weight:bold')
  if (s.h) parts.push(`text-align:${s.h}`)
  for (const side of s.bd || '') parts.push(`border-${BORDER_SIDES[side]}:1px solid #000000`)
  return parts.join(';')
}

function buildSheetPasteHtml(m) {
  const cells = buildReportCells(m)
  const rows = []
  for (let row = 1; row <= PASTE_LAST_ROW; row++) {
    const tds = []
    PASTE_COLUMNS.forEach((col, i) => {
      // The two titles span their tables. Their other cells do not exist in the table.
      if (row === 1 && 'BCDEFKLMNO'.includes(col)) return
      const ref = `${col}${row}`
      const cell = cells.get(ref) ?? (STATIC_LABELS[ref] != null ? { v: STATIC_LABELS[ref] } : null)
      const style = REPORT_CELL_STYLES[ref] || {}
      const span = row === 1 && (col === 'A' || col === 'J') ? ' colspan="6"' : ''
      let attrs = ''
      let text = ''
      if (cell) {
        text = cell.v ?? ''
        const value = typeof cell.v === 'number' ? { 1: 3, 3: cell.v } : { 1: 2, 2: String(text) }
        attrs += ` data-sheets-value="${escapeHtml(JSON.stringify(value))}"`
        if (cell.f != null) attrs += ` data-sheets-formula="=${escapeHtml(a1ToR1c1(cell.f, i + 1, row))}"`
      }
      if (cell && style.fmt) attrs += numberFormatAttr(style.fmt)
      tds.push(`<td${span} style="${cellStyle(style)}"${attrs}>${escapeHtml(text)}</td>`)
    })
    rows.push(`<tr>${tds.join('')}</tr>`)
  }
  const cols = COLUMN_WIDTHS.map(w => `<col width="${w}"/>`).join('')
  return '<google-sheets-html-origin><table cellspacing="0" cellpadding="0" dir="ltr" border="1" data-sheets-root="1" '
    + `style="table-layout:fixed;border-collapse:collapse;border:none"><colgroup>${cols}</colgroup><tbody>${rows.join('')}</tbody></table></google-sheets-html-origin>`
}

/** Chart legend names per chart file, so the legend says which series is which month. */
function chartSeriesNames(m) {
  const label = (ym) => { const [y, mo] = parts(ym); return `${SHORT_MONTHS[mo - 1]} ${y}` }
  const prev = label(m.compareMonth)
  const cur = label(m.month)
  return {
    'xl/charts/chart4.xml': [`TX ${prev}`, `TX ${cur}`],
    'xl/charts/chart5.xml': [`GMV ${prev}`, `GMV ${cur}`],
    'xl/charts/chart6.xml': [`AOV ${prev}`, `AOV ${cur}`],
  }
}

function reportFileName(m) {
  return `A1 Retention Data - ${m.brand} - ${monthLabel(m.month)} - Marketplace.xlsx`
}

function reportSubtitle(m, meetingDay) {
  if (m.throughDay < 1) return `Belum ada data untuk ${monthLabel(m.month)}.`
  const [y, mo] = parts(m.month)
  const through = new Date(y, mo - 1, m.throughDay)
  const date = (d) => `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${SHORT_MONTHS[d.getMonth()]}`
  let line = `Data sampai ${date(through)} ${y}`
  if (meetingDay != null && (through.getDay() + 1) % 7 === meetingDay) {
    line += `, untuk meeting ${date(new Date(y, mo - 1, m.throughDay + 1))}`
  }
  return `${line}. Banding ${monthLabel(m.compareMonth)} tanggal 1-${m.throughDay}.`
}

// ── Database ────────────────────────────────────────────────────────────────

function monthBounds(ym) {
  const [y, m] = parts(ym)
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`
  return [`${ym}-01`, next]
}

// One row per order first, as MP Retention's view does: an order's lines share its
// flag, Total Pembayaran repeats on every line of an order, and GMV gross is per line.
async function queryDaily(clientOrPool, brand, ym) {
  const db = clientOrPool || getPool()
  const [from, to] = monthBounds(ym)
  const { rows } = await db.query(`
    SELECT CAST(SUBSTR(t, 9, 2) AS INTEGER) AS day, platform,
           SUM(q) AS product_sold, COUNT(*) AS tx, SUM(g) AS gross, SUM(p) AS net
    FROM (
      SELECT platform, order_id, MIN(created_at) AS t, SUM(qty) AS q, SUM(gmv_gross) AS g,
             MAX(total_payment) AS p, MAX(is_retention) AS r
      FROM retention_lines
      WHERE brand = $1 AND created_at >= $2 AND created_at < $3 AND is_cancelled = 0
      GROUP BY platform, order_id
    ) sub
    WHERE r = 1
    GROUP BY day, platform
  `, [brand, from, to])
  return rows
}

function byDay(rows, mode) {
  const map = new Map()
  for (const r of rows) {
    const b = map.get(r.day) || emptyDay()
    b.productSold += r.product_sold
    b.tx += r.tx
    b.gmv += (mode === 'net' ? r.net : r.gross) || 0
    map.set(r.day, b)
  }
  return map
}

async function latestDataDay(clientOrPool, brand, ym) {
  const db = clientOrPool || getPool()
  const [from, to] = monthBounds(ym)
  const { rows } = await db.query(`
    SELECT MAX(created_at) AS t FROM retention_lines WHERE brand = $1 AND created_at >= $2 AND created_at < $3
  `, [brand, from, to])
  const row = rows[0]
  return row && row.t ? Number(row.t.slice(8, 10)) : 0
}

// Orders the CRM holds with no ledger line, typically from a machine still on an older build.
async function missingFromLedger(clientOrPool, brand, ym, throughDay) {
  if (throughDay < 1) return { orders: 0, days: [] }
  const db = clientOrPool || getPool()
  const { rows } = await db.query(`
    SELECT CAST(SUBSTR(o.order_date, 9, 2) AS INTEGER) AS day, COUNT(*) AS n
    FROM orders o
    WHERE o.brand = $1 AND o.order_date >= $2 AND o.order_date < $3
      AND NOT EXISTS (SELECT 1 FROM retention_lines r WHERE r.order_id = o.order_id)
    GROUP BY day ORDER BY day
  `, [brand, `${ym}-01`, `${ym}-${pad(throughDay)} 99`])
  return { orders: rows.reduce((s, r) => s + r.n, 0), days: rows.map(r => r.day) }
}

async function readJson(clientOrPool, key) {
  const db = clientOrPool || getPool()
  const { rows } = await db.query('SELECT value FROM app_settings WHERE key = $1', [key])
  if (!rows[0]) return null
  try { return JSON.parse(rows[0].value) } catch { return null }
}

async function writeJson(clientOrPool, key, value) {
  const db = clientOrPool || getPool()
  await db.query(`
    INSERT INTO app_settings (key, value) VALUES ($1, $2)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `, [key, JSON.stringify(value)])
}

async function weekSettings(clientOrPool, brand, ym) {
  const saved = await readJson(clientOrPool, `retention_weeks:${brand}:${ym}`)
  if (saved && saved.mode === 'custom' && Array.isArray(saved.weeks)) return saved
  if (saved && saved.mode === 'calendar') return { ...saved, weeks: calendarWeeks(ym) }
  const meetingDay = saved?.meetingDay ?? FRIDAY
  return { mode: 'meeting', meetingDay, weeks: meetingWeeks(ym, meetingDay) }
}

async function saveWeekSettings({ brand, month, mode, meetingDay }, clientOrPool = getPool()) {
  await writeJson(clientOrPool, `retention_weeks:${brand}:${month}`, { mode, meetingDay: meetingDay ?? FRIDAY })
  return { ok: true }
}

async function toggleWeek({ brand, month, day }, clientOrPool = getPool()) {
  const current = await weekSettings(clientOrPool, brand, month)
  const weeks = toggleWeekBoundary(current.weeks, day)
  if (weeks === current.weeks) return { ok: false, limit: current.weeks.length >= MAX_WEEKS }
  await writeJson(clientOrPool, `retention_weeks:${brand}:${month}`, {
    mode: 'custom',
    meetingDay: current.meetingDay ?? FRIDAY,
    weeks,
  })
  return { ok: true }
}

async function targets(clientOrPool, brand, ym, previousAov) {
  const saved = await readJson(clientOrPool, `retention_target:${brand}:${ym}`)
  return {
    gmv: saved?.gmv ?? KNOWN_TARGETS[`${brand}:${ym}`] ?? 0,
    // No target AOV is stated anywhere, so it starts from the comparison month's AOV.
    aov: saved?.aov ?? Math.round(previousAov / 1000) * 1000,
    saved: !!saved,
  }
}

async function saveTarget({ brand, month, gmv, aov }, clientOrPool = getPool()) {
  await writeJson(clientOrPool, `retention_target:${brand}:${month}`, { gmv: Number(gmv) || 0, aov: Number(aov) || 0 })
  return { ok: true }
}

async function loadReport({ brand, month, compareMonth, lastDay, gmvMode = 'gross', now = new Date() }, clientOrPool = getPool()) {
  const compare = compareMonth || previousMonth(month)
  const [settings, latest, currentRaw, previousRaw] = await Promise.all([
    weekSettings(clientOrPool, brand, month),
    latestDataDay(clientOrPool, brand, month),
    queryDaily(clientOrPool, brand, month),
    queryDaily(clientOrPool, brand, compare),
  ])
  const meetingDay = settings.mode === 'meeting' ? settings.meetingDay : null
  const suggestedLastDay = defaultLastDay(month, latest, now, meetingDay ?? FRIDAY)
  const effectiveLastDay = lastDay == null || lastDay === '' ? suggestedLastDay : Number(lastDay)

  const previous = byDay(previousRaw, gmvMode)
  const prevAov = totals(buildRows(previous, Math.min(effectiveLastDay, daysInMonth(compare)))).aov
  const target = await targets(clientOrPool, brand, month, prevAov)

  const model = buildReport({
    brand, month, compareMonth: compare, gmvMode,
    current: byDay(currentRaw, gmvMode), previous,
    lastDay: effectiveLastDay, weeks: settings.weeks,
    targetGmv: target.gmv, targetAov: target.aov,
  })

  return { model, settings, meetingDay, latest, suggestedLastDay, target, currentRaw, gmvMode }
}

/** The model as buildReport makes it, for the file export. */
async function getExportModel(params, clientOrPool = getPool()) {
  return (await loadReport(params, clientOrPool)).model
}

async function getReportModel(params, clientOrPool = getPool()) {
  const { model, settings, meetingDay, latest, suggestedLastDay, target, currentRaw, gmvMode } = await loadReport(params, clientOrPool)
  const { brand, month } = model
  const platforms = {}
  for (const r of currentRaw) {
    if (r.day > model.throughDay) continue
    const p = platforms[r.platform] || (platforms[r.platform] = { tx: 0, gmv: 0, productSold: 0 })
    p.tx += r.tx
    p.productSold += r.product_sold
    p.gmv += (gmvMode === 'net' ? r.net : r.gross) || 0
  }

  const missing = await missingFromLedger(clientOrPool, brand, month, model.throughDay)

  // Maps do not cross JSON serialization as-is and the screen has no use for them.
  const { current: _current, previous: _previous, ...plain } = model
  return {
    ...plain,
    settings,
    suggestedLastDay,
    latestDataDay: latest,
    targetSaved: target.saved,
    platforms,
    missing,
    subtitle: reportSubtitle(model, meetingDay),
    pasteText: buildSheetPasteText(model),
    pasteHtml: buildSheetPasteHtml(model),
    fileName: reportFileName(model),
  }
}

module.exports = {
  buildReport, buildReportCells, buildSheetPasteText, buildSheetPasteHtml, a1ToR1c1, chartSeriesNames, reportFileName,
  meetingWeeks, calendarWeeks, toggleWeekBoundary, defaultLastDay, previousMonth, daysInMonth,
  getReportModel, getExportModel, saveTarget, saveWeekSettings, toggleWeek,
  escapeHtml, numberFormatAttr, cellStyle, weekSettings, monthLabel, readJson, writeJson,
}
