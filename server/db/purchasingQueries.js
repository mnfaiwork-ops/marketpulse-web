// server/db/purchasingQueries.js
//
// Reports for the Purchasing module, read directly from the live PostgreSQL
// pur_orders, pur_order_items, and pur_meta views (zero customer PII).
//
// Cancelled orders ('Dibatalkan') are left out of every unit count, the same
// rule products.js uses for the app's own product analysis.
const { queryRows, queryOne } = require('./pool')
const { addDays, forecastUnits } = require('./unitForecast')
const { analyse } = require('./purchasingAnalytics')

const CANCELLED = 'Dibatalkan'
const DAY = 'substr(o.order_date, 1, 10)'

// A bundle line carries its component SKUs in one field, space separated and
// in no fixed order ('RG-PG-20 RG-IW-20' and 'RG-IW-20 RG-PG-20' are the same
// pair). Stock is held per component, so every report reads component lines
// instead of pur_order_items: one row per component SKU, each with the line's
// quantity. A line with no SKU keeps a single row keyed by its product name.
// `single` marks rows that were not part of a bundle (see skuNames).
const PARTS_SQL = `
  SELECT
    order_id,
    quantity,
    CASE WHEN TRIM(sku) !~ '\\s' THEN 1 ELSE 0 END AS single,
    regexp_split_to_table(TRIM(sku), '\\s+') AS sku,
    product_name
  FROM pur_order_items
  WHERE TRIM(COALESCE(sku, '')) != ''
  UNION ALL
  SELECT
    order_id,
    quantity,
    1 AS single,
    product_name AS sku,
    product_name
  FROM pur_order_items
  WHERE TRIM(COALESCE(sku, '')) = ''
`

// One display name per SKU, the same in every report: the name its own
// non-bundle lines carry most often. A bundle line names the bundle, so it
// only counts for a SKU that is never sold alone. Listings get renamed for
// campaigns ('[FLASH SALE] ...'), which is why the most common name is used
// rather than any single one.
const NAMES_TTL_MS = 60 * 1000
let namesCache = null
let namesCachedAt = 0

async function skuNames() {
  const now = Date.now()
  if (namesCache && (now - namesCachedAt) < NAMES_TTL_MS) {
    return namesCache
  }
  const rows = await queryRows(`
    SELECT DISTINCT ON (sku) sku, product_name AS name
    FROM (
      SELECT sku, product_name, single, COUNT(*) AS n
      FROM (${PARTS_SQL}) AS p
      GROUP BY sku, product_name, single
    ) AS ranked
    ORDER BY sku, single DESC, n DESC
  `)
  namesCache = new Map(rows.map(r => [r.sku, r.name]))
  namesCachedAt = now
  return namesCache
}

// In PostgreSQL, purchasing reads live views directly so no staging tables are
// needed. Calling prepareForReports() invalidates the in-memory SKU name cache.
async function prepareForReports(_db) {
  namesCache = null
  namesCachedAt = 0
}

async function meta(_db) {
  return queryOne('SELECT * FROM pur_meta')
}

async function summary(_db) {
  const m = await meta()
  const byStatus = await queryRows(`
    SELECT COALESCE(status, '(kosong)') AS status, COUNT(*) AS orders
    FROM pur_orders
    GROUP BY 1
    ORDER BY 2 DESC
  `)
  const byBrand = await queryRows(`
    SELECT COALESCE(NULLIF(brand, ''), '(kosong)') AS brand, COUNT(*) AS orders, COALESCE(SUM(amount), 0) AS amount
    FROM pur_orders
    WHERE status IS NULL OR status != $1
    GROUP BY 1
    ORDER BY 1
  `, [CANCELLED])
  const lastRow = await queryOne(`SELECT MAX(${DAY}) AS d FROM pur_orders o`)
  // Order files before app 1.0.27 had no product lines, so those orders carry
  // one estimated line of quantity 1. Up to this day, units mean orders.
  const estRow = await queryOne(`
    SELECT MAX(${DAY}) AS d
    FROM pur_order_items i
    JOIN pur_orders o ON o.order_id = i.order_id
    WHERE i.estimated = 1
  `)
  return {
    meta: m,
    byStatus,
    byBrand,
    lastDay: lastRow?.d ?? null,
    estimatedUntil: estRow?.d ?? null,
  }
}

// Units per SKU per day, not cancelled, over [from, to]. Days with no sales
// are zero, so every series has the same length.
async function skuDaily(from, to) {
  if (!from || !to) return { dates: [], skus: [] }
  const rows = await queryRows(`
    SELECT i.sku AS sku, o.brand AS brand, ${DAY} AS d, SUM(COALESCE(i.quantity, 1)) AS units
    FROM (${PARTS_SQL}) AS i
    JOIN pur_orders o ON o.order_id = i.order_id
    WHERE (o.status IS NULL OR o.status != $1) AND ${DAY} BETWEEN $2 AND $3
    GROUP BY i.sku, o.brand, d
  `, [CANCELLED, from, to])

  const dates = []
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d)
  const idx = new Map(dates.map((d, i) => [d, i]))
  const names = await skuNames()
  const skus = new Map()
  for (const r of rows) {
    if (!r.sku) continue
    if (!skus.has(r.sku)) {
      skus.set(r.sku, {
        sku: r.sku,
        productName: names.get(r.sku) || r.sku,
        brand: r.brand,
        days: Array(dates.length).fill(0),
      })
    }
    const s = skus.get(r.sku)
    if (idx.has(r.d)) s.days[idx.get(r.d)] += r.units
  }
  return { dates, skus: [...skus.values()] }
}

async function analysisRange() {
  const m = await meta()
  const date_from = m?.date_from ?? null
  const date_to = m?.date_to ?? null
  const lastRow = await queryOne(`SELECT MAX(${DAY}) AS d FROM pur_orders o`)
  const last = lastRow?.d ?? null
  const to = last && date_to && last < date_to ? last : (date_to || last)
  return { from: date_from, to }
}

async function movementReport(_db) {
  const { from, to } = await analysisRange()
  const { skus } = await skuDaily(from, to)
  const out = analyse(skus.map(s => ({ sku: s.sku, productName: s.productName, days: s.days })))
  const byKey = new Map(skus.map(s => [s.sku, s]))
  const rows = out.rows.map(r => ({
    ...r,
    brand: byKey.get(r.sku).brand,
    units: byKey.get(r.sku).days.reduce((a, b) => a + b, 0),
  }))
  rows.sort((a, b) => b.units - a.units)
  return { from, to, rows, spikes: out.spikes, batchAlerts: out.batchAlerts }
}

async function skuForecast(dbOrHorizon, horizon = 14) {
  const h = typeof dbOrHorizon === 'number' ? dbOrHorizon : horizon
  const { from, to } = await analysisRange()
  const { dates, skus } = await skuDaily(from, to)
  const rows = []
  for (const s of skus) {
    const history = dates.map((d, i) => ({ date: d, units: s.days[i] }))
    const f = forecastUnits(fromFirstSale(history), h)
    if (!f) continue
    rows.push({
      sku: s.sku, productName: s.productName, brand: s.brand,
      level: f.level,
      forecast7: sumOf(f.days.slice(0, 7)), forecast14: sumOf(f.days),
      low14: sumOf(f.days, 'low'), high14: sumOf(f.days, 'high'),
      basedOnDays: f.basedOnDays,
    })
  }
  rows.sort((a, b) => b.forecast14 - a.forecast14)
  return rows
}

async function brandForecast(dbOrHorizon, horizon = 14) {
  const h = typeof dbOrHorizon === 'number' ? dbOrHorizon : horizon
  const { from, to } = await analysisRange()
  const { dates, skus } = await skuDaily(from, to)
  const byBrand = new Map()
  for (const s of skus) {
    const b = s.brand || '(kosong)'
    if (!byBrand.has(b)) byBrand.set(b, Array(dates.length).fill(0))
    const acc = byBrand.get(b)
    s.days.forEach((u, i) => { acc[i] += u })
  }
  const rows = []
  for (const [brand, days] of byBrand) {
    const history = dates.map((d, i) => ({ date: d, units: days[i] }))
    const f = forecastUnits(fromFirstSale(history), h)
    if (!f) continue
    rows.push({
      brand, level: f.level,
      forecast7: sumOf(f.days.slice(0, 7)), forecast14: sumOf(f.days),
      low14: sumOf(f.days, 'low'), high14: sumOf(f.days, 'high'),
    })
  }
  return rows
}

// Month by month per brand, from the first month on. Cancelled orders
// are excluded from units.
async function monthly(_db) {
  return queryRows(`
    SELECT substr(o.order_date, 1, 7) AS month,
           COALESCE(NULLIF(o.brand, ''), '(kosong)') AS brand,
           COUNT(DISTINCT o.order_id) AS orders,
           SUM(COALESCE(i.quantity, 1)) AS units
    FROM pur_orders o
    JOIN (${PARTS_SQL}) AS i ON i.order_id = o.order_id
    WHERE (o.status IS NULL OR o.status != $1)
    GROUP BY 1, 2
    ORDER BY 1, 2
  `, [CANCELLED])
}

// Per SKU: units, orders touched, cancel rate and marketplace mix. Revenue per
// SKU is not in the file: amount is recorded per order, and an order can carry
// several SKUs, so it cannot be split fairly.
async function skuPerformance(_db) {
  const names = await skuNames()
  const rows = await queryRows(`
    SELECT i.sku AS sku, o.brand AS brand,
           SUM(CASE WHEN o.status IS NULL OR o.status != $1 THEN COALESCE(i.quantity, 1) ELSE 0 END) AS units,
           COUNT(DISTINCT o.order_id) AS orders,
           COUNT(DISTINCT CASE WHEN o.status = $1 THEN o.order_id END) AS cancelled,
           SUM(CASE WHEN o.marketplace = 'Shopee' AND (o.status IS NULL OR o.status != $1) THEN COALESCE(i.quantity, 1) ELSE 0 END) AS "shopeeUnits",
           SUM(CASE WHEN o.marketplace = 'TikTok Shop' AND (o.status IS NULL OR o.status != $1) THEN COALESCE(i.quantity, 1) ELSE 0 END) AS "tiktokUnits"
    FROM (${PARTS_SQL}) AS i
    JOIN pur_orders o ON o.order_id = i.order_id
    WHERE i.sku != ''
    GROUP BY i.sku, o.brand
    ORDER BY units DESC
  `, [CANCELLED])
  return rows.map(r => ({
    ...r,
    productName: names.get(r.sku) || r.sku,
    cancelRate: r.orders ? r.cancelled / r.orders : 0,
  }))
}

function fromFirstSale(history) {
  const i = history.findIndex(d => d.units > 0)
  return i < 0 ? [] : history.slice(i)
}

function sumOf(days, key = 'units') {
  return days.reduce((a, d) => a + (d[key] || 0), 0)
}

const REPORTS = {
  summary: summary,
  movement: movementReport,
  skuForecast: db => skuForecast(db),
  brandForecast: db => brandForecast(db),
  monthly: monthly,
  skuPerformance: skuPerformance,
}

module.exports = { REPORTS, prepareForReports, summary, movementReport, skuForecast, brandForecast, monthly, skuPerformance }
