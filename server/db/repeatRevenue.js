const { query, queryOne, queryRows, withTransaction } = require('./pool')

const REPEAT_COLUMNS = { ours: 'is_repeat_ours', marketplace: 'is_repeat_marketplace' }

const CLASSIFIED_CTE = `
  WITH base AS (
    SELECT
      o.id, o.customer_id, o.marketplace, o.order_date,
      ROW_NUMBER() OVER (
        PARTITION BY o.customer_id
        ORDER BY o.order_date, o.id
      ) AS seq_ours,
      LAG(o.order_date) OVER (
        PARTITION BY o.customer_id, o.marketplace
        ORDER BY o.order_date, o.id
      ) AS prev_mp_date
    FROM orders o
    WHERE o.status != 'Dibatalkan'
  ),
  classified AS (
    SELECT id,
      CASE WHEN seq_ours > 1 THEN 1 ELSE 0 END AS is_repeat_ours,
      CASE WHEN prev_mp_date IS NOT NULL
        AND LENGTH(order_date) >= 10 AND LENGTH(prev_mp_date) >= 10
        AND (LEFT(order_date, 10)::date - LEFT(prev_mp_date, 10)::date) <= 365
        THEN 1 ELSE 0 END AS is_repeat_marketplace
    FROM base
  )
`

async function flagsSignature(runner) {
  const { n } = (await runner.query('SELECT COUNT(*) AS n FROM orders')).rows[0]
  const { max_id } = (await runner.query('SELECT COALESCE(MAX(id), 0) AS max_id FROM orders')).rows[0]
  const { cancelled, cancelled_ids } = (await runner.query(
    `SELECT COUNT(*) AS cancelled, COALESCE(SUM(id), 0) AS cancelled_ids
     FROM orders WHERE status = 'Dibatalkan'`
  )).rows[0]
  return `${n}:${max_id}:${cancelled}:${cancelled_ids}`
}

async function readSetting(key) {
  const row = await queryOne('SELECT value FROM app_settings WHERE key = $1', [key])
  return row ? row.value : null
}

async function recalculateRepeatFlags() {
  await withTransaction(async (client) => {
    await client.query(`
      UPDATE orders SET is_repeat_ours = 0, is_repeat_marketplace = 0
      WHERE status = 'Dibatalkan' AND (is_repeat_ours IS DISTINCT FROM 0 OR is_repeat_marketplace IS DISTINCT FROM 0)
    `)
    await client.query(`
      ${CLASSIFIED_CTE}
      UPDATE orders o
      SET is_repeat_ours = c.is_repeat_ours,
          is_repeat_marketplace = c.is_repeat_marketplace
      FROM classified c
      WHERE c.id = o.id
        AND (o.is_repeat_ours IS DISTINCT FROM c.is_repeat_ours
          OR o.is_repeat_marketplace IS DISTINCT FROM c.is_repeat_marketplace)
    `)
    const sig = await flagsSignature(client)
    await client.query(
      `INSERT INTO app_settings (key, value) VALUES ('repeat_flags_sig', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [sig]
    )
  })
}

async function ensureRepeatFlags() {
  const unflagged = (await queryOne('SELECT EXISTS(SELECT 1 FROM orders WHERE is_repeat_ours IS NULL) AS x')).x
  const { getPool } = require('./pool')
  const sig = await flagsSignature(getPool())
  if (!unflagged && (await readSetting('repeat_flags_sig')) === sig) return
  await recalculateRepeatFlags()
}

function normalizeFilter(v) {
  return (!v || v === 'All') ? 'All' : v
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate()
}

function monthBounds(year, month) {
  const y = Number(year), m = Number(month)
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error('Invalid year: ' + year)
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new Error('Invalid month: ' + month)
  const totalDays = daysInMonth(y, m)
  return {
    y, m, totalDays,
    monthStart: `${y}-${pad2(m)}-01`,
    monthEnd: `${y}-${pad2(m)}-${pad2(totalDays)}`,
  }
}

async function getDailyRepeatRevenueBoth({ year, month, brand, marketplace }) {
  await ensureRepeatFlags()

  const { y, m, totalDays, monthStart, monthEnd } = monthBounds(year, month)
  const params = [monthStart, monthEnd, normalizeFilter(brand), normalizeFilter(marketplace)]

  const WHERE = `
    WHERE order_day BETWEEN $1 AND $2
      AND status != 'Dibatalkan'
      AND ($3 = 'All' OR brand = $3)
      AND ($4 = 'All' OR marketplace = $4)
  `

  const agg = (col) => `
      SUM(CASE WHEN marketplace = 'Shopee'      AND ${col} = 1 THEN amount ELSE 0 END) AS "${col}_shopeeRevenue",
      SUM(CASE WHEN marketplace = 'TikTok Shop' AND ${col} = 1 THEN amount ELSE 0 END) AS "${col}_tiktokRevenue",
      SUM(CASE WHEN ${col} = 1 THEN amount ELSE 0 END)                                 AS "${col}_totalRevenue",
      SUM(CASE WHEN marketplace = 'Shopee'      AND ${col} = 1 THEN 1 ELSE 0 END)      AS "${col}_shopeeOrders",
      SUM(CASE WHEN marketplace = 'TikTok Shop' AND ${col} = 1 THEN 1 ELSE 0 END)      AS "${col}_tiktokOrders"`

  const dbRows = await queryRows(
    `SELECT order_day AS date,
     ${agg('is_repeat_ours')},
     ${agg('is_repeat_marketplace')}
     FROM orders
     ${WHERE}
     GROUP BY order_day`,
    params
  )

  const customerRow = await queryOne(
    `SELECT COUNT(DISTINCT CASE WHEN is_repeat_ours = 1        THEN customer_id END) AS ours,
            COUNT(DISTINCT CASE WHEN is_repeat_marketplace = 1 THEN customer_id END) AS marketplace
     FROM orders
     ${WHERE}`,
    params
  )

  const byDate = {}
  for (const r of dbRows) byDate[r.date] = r

  const build = (rule) => {
    const col = REPEAT_COLUMNS[rule]
    const rows = []
    for (let d = 1; d <= totalDays; d++) {
      const date = `${y}-${pad2(m)}-${pad2(d)}`
      const r = byDate[date]
      rows.push({
        day: d,
        date,
        shopeeRevenue: r?.[`${col}_shopeeRevenue`] || 0,
        tiktokRevenue: r?.[`${col}_tiktokRevenue`] || 0,
        totalRevenue:  r?.[`${col}_totalRevenue`]  || 0,
        shopeeOrders:  r?.[`${col}_shopeeOrders`]  || 0,
        tiktokOrders:  r?.[`${col}_tiktokOrders`]  || 0,
      })
    }
    return { rows, totalRepeatCustomers: customerRow?.[rule] || 0 }
  }

  return { ours: build('ours'), marketplace: build('marketplace') }
}

async function getDailyRepeatRevenue({ year, month, brand, marketplace, rule }) {
  if (!REPEAT_COLUMNS[rule]) throw new Error('Invalid rule: ' + rule)
  const both = await getDailyRepeatRevenueBoth({ year, month, brand, marketplace })
  return both[rule]
}

const MONTH_LABELS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']

function monthLabel(year, month) {
  return `${MONTH_LABELS[month - 1]} ${year}`
}

async function getRepeatRevenueMoM({ monthA, monthB, brand, marketplace, rule }) {
  const build = async ({ year, month }) => {
    const { rows } = await getDailyRepeatRevenue({ year, month, brand, marketplace, rule })
    let cumulative = 0
    const days = rows.map(r => {
      cumulative += r.totalRevenue
      return { day: r.day, revenue: r.totalRevenue, cumulative }
    })
    return { year, month, label: monthLabel(year, month), days, total: cumulative }
  }

  const [a, b] = await Promise.all([build(monthA), build(monthB)])
  return { monthA: a, monthB: b }
}

async function getAvailableMonths({ brand, marketplace }) {
  const rows = await queryRows(
    `SELECT DISTINCT LEFT(order_day, 7) AS ym
     FROM orders o
     WHERE o.status != 'Dibatalkan'
       AND o.order_day IS NOT NULL
       AND ($1 = 'All' OR o.brand = $1)
       AND ($2 = 'All' OR o.marketplace = $2)
     ORDER BY ym DESC`,
    [normalizeFilter(brand), normalizeFilter(marketplace)]
  )

  return rows.map(r => {
    const [year, month] = r.ym.split('-').map(Number)
    return { year, month, label: monthLabel(year, month) }
  })
}

module.exports = {
  getDailyRepeatRevenue,
  getDailyRepeatRevenueBoth,
  getRepeatRevenueMoM,
  getAvailableMonths,
  recalculateRepeatFlags,
}
