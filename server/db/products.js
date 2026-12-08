const { queryOne, queryRows } = require('./pool')
const { forecastUnits, addDays } = require('./unitForecast')

function computeDates(period, startDate, endDate) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  let curStart, curEnd
  if (period === 'custom') {
    curStart = new Date(startDate + 'T00:00:00')
    curEnd = new Date(endDate + 'T00:00:00')
  } else {
    curEnd = new Date(today)
    curStart = new Date(today)
    const fixedDays = { '7d': 6, '30d': 29, '90d': 89 }
    if (fixedDays[period] !== undefined) {
      curStart.setDate(curStart.getDate() - fixedDays[period])
    } else if (period === '6m') {
      curStart.setMonth(curStart.getMonth() - 6)
    } else if (period === '1y') {
      curStart.setFullYear(curStart.getFullYear() - 1)
    }
  }

  const lenMs = curEnd.getTime() - curStart.getTime() + 86400000
  const prevEnd = new Date(curStart.getTime() - 86400000)
  const prevStart = new Date(prevEnd.getTime() - lenMs + 86400000)
  const fmt = d => d.toISOString().slice(0, 10)
  return { curStart: fmt(curStart), curEnd: fmt(curEnd), prevStart: fmt(prevStart), prevEnd: fmt(prevEnd) }
}

async function getRankings(filters = {}) {
  const { period = '30d', startDate, endDate, brand = 'All', marketplace = 'All' } = filters
  const { curStart, curEnd, prevStart, prevEnd } = computeDates(period, startDate, endDate)

  const params = []
  const add = v => { params.push(v); return `$${params.length}` }
  const conds = ["status = 'Selesai'"]
  if (brand !== 'All') conds.push(`brand = ${add(brand)}`)
  if (marketplace !== 'All') conds.push(`marketplace = ${add(marketplace)}`)
  const baseWhere = conds.join(' AND ')

  const pCurStart = add(curStart)
  const pCurEnd = add(curEnd)
  const pPrevStart = add(prevStart)
  const pPrevEnd = add(prevEnd)

  const rows = await queryRows(
    `WITH current_period AS (
       SELECT
         product_id,
         MAX(brand) AS brand,
         MAX(marketplace) AS marketplace,
         COUNT(*) AS order_count,
         COALESCE(SUM(amount), 0) AS total_revenue
       FROM orders
       WHERE ${baseWhere} AND order_day BETWEEN ${pCurStart} AND ${pCurEnd}
       GROUP BY product_id
     ),
     prev_period AS (
       SELECT product_id, COUNT(*) AS order_count
       FROM orders
       WHERE ${baseWhere} AND order_day BETWEEN ${pPrevStart} AND ${pPrevEnd}
       GROUP BY product_id
     )
     SELECT
       pd.name AS product_name,
       c.brand,
       c.marketplace,
       c.order_count,
       c.total_revenue,
       CASE
         WHEN p.order_count IS NULL OR c.order_count = p.order_count THEN 'stable'
         WHEN c.order_count > p.order_count THEN 'up'
         ELSE 'down'
       END AS trend
     FROM current_period c
     LEFT JOIN products_dim pd ON pd.id = c.product_id
     LEFT JOIN prev_period p ON p.product_id = c.product_id
     ORDER BY c.order_count DESC`,
    params
  )

  return rows.map((r, i) => ({ rank: i + 1, ...r }))
}

function baseFilter({ brand = 'All', marketplace = 'All' }, startIndex = 1) {
  const conds = ["o.status != 'Dibatalkan'"]
  const params = []
  if (brand !== 'All') { conds.push(`o.brand = $${startIndex + params.length}`); params.push(brand) }
  if (marketplace !== 'All') { conds.push(`o.marketplace = $${startIndex + params.length}`); params.push(marketplace) }
  return { where: conds.join(' AND '), params }
}

const SKU_KEY = "COALESCE(NULLIF(TRIM(i.sku), ''), p.name)"

function fromFirstSale(history) {
  const i = history.findIndex(d => d.units > 0)
  return i < 0 ? [] : history.slice(i)
}

async function getDailyUnits(filters = {}) {
  const { startDate, endDate, brand = 'All', marketplace = 'All', product = '', sku = '', horizon = 14 } = filters
  if (!startDate || !endDate) return { error: 'Periode belum lengkap.' }

  const { where: baseWhere, params: baseParams } = baseFilter({ brand, marketplace })
  let where = baseWhere
  const params = [...baseParams]
  if (product) { params.push(product); where += ` AND p.name = $${params.length}` }
  if (sku) { params.push(sku); where += ` AND ${SKU_KEY} = $${params.length}` }
  const dimJoin = product || sku ? ' JOIN products_dim p ON p.id = i.product_id' : ''

  const lastRow = await queryOne(
    `SELECT MAX(o.order_date) AS t FROM orders o JOIN order_items i ON i.order_id = o.order_id${dimJoin}
     WHERE ${where} AND o.order_day <= $${params.length + 1}`,
    [...params, endDate]
  )
  const lastDay = lastRow && lastRow.t ? String(lastRow.t).slice(0, 10) : null
  if (!lastDay) return { days: [], forecast: null, products: [], lastDataDay: null, estimatedShare: 0 }

  const lastTime = String(lastRow.t).slice(11, 16)
  const lastDayPartial = lastTime !== '' && lastTime < '22:00'
  const histEnd = lastDayPartial ? addDays(lastDay, -1) : lastDay
  const histStart = addDays(histEnd, -55)
  const from = histStart < startDate ? histStart : startDate

  const rows = await queryRows(
    `SELECT o.order_day AS d,
            SUM(COALESCE(i.quantity, 1)) AS units,
            COUNT(DISTINCT o.order_id) AS orders,
            SUM(CASE WHEN i.estimated = 1 THEN COALESCE(i.quantity, 1) ELSE 0 END) AS estimated
     FROM orders o JOIN order_items i ON i.order_id = o.order_id${dimJoin}
     WHERE ${where} AND o.order_day BETWEEN $${params.length + 1} AND $${params.length + 2}
     GROUP BY o.order_day`,
    [...params, from, endDate]
  )
  const byDay = new Map(rows.map(r => [r.d, r]))

  const series = (a, b) => {
    const out = []
    for (let d = a; d <= b; d = addDays(d, 1)) {
      const r = byDay.get(d)
      out.push({ date: d, units: r ? r.units : 0, orders: r ? r.orders : 0, estimated: r ? r.estimated : 0 })
    }
    return out
  }

  const days = series(startDate, endDate).map(d => (d.date > lastDay ? { date: d.date, units: null, orders: null, estimated: 0 } : d))
  const forecast = forecastUnits(fromFirstSale(series(histStart, histEnd).map(d => ({ date: d.date, units: d.units }))), horizon + (lastDayPartial ? 1 : 0))
  if (forecast) forecast.days = forecast.days.filter(d => d.date > lastDay)

  const totalUnits = days.reduce((a, d) => a + (d.units || 0), 0)
  const estUnits = days.reduce((a, d) => a + d.estimated, 0)

  const products = await queryRows(
    `SELECT p.name AS product_name, SUM(COALESCE(i.quantity, 1)) AS units
     FROM orders o
     JOIN order_items i ON i.order_id = o.order_id
     JOIN products_dim p ON p.id = i.product_id
     WHERE ${baseWhere} AND o.order_day BETWEEN $${baseParams.length + 1} AND $${baseParams.length + 2} AND p.name != ''
     GROUP BY i.product_id, p.name ORDER BY units DESC LIMIT 50`,
    [...baseParams, startDate, endDate]
  )

  return {
    days,
    forecast,
    products,
    lastDataDay: lastDay,
    lastDataTime: lastDayPartial ? lastTime : null,
    totalUnits,
    estimatedShare: totalUnits ? estUnits / totalUnits : 0,
  }
}

async function getSkuUnits(filters = {}) {
  const { startDate, endDate, brand = 'All', marketplace = 'All', horizon = 14 } = filters
  if (!startDate || !endDate || startDate > endDate) return { error: 'Periode belum lengkap.' }
  const { where, params } = baseFilter({ brand, marketplace })

  const lastRow = await queryOne(
    `SELECT MAX(o.order_date) AS t FROM orders o JOIN order_items i ON i.order_id = o.order_id
     WHERE ${where} AND o.order_day <= $${params.length + 1}`,
    [...params, endDate]
  )
  const lastDay = lastRow && lastRow.t ? String(lastRow.t).slice(0, 10) : null
  const empty = { dates: [], forecastDates: [], skus: [], lastDataDay: null, lastDataTime: null }
  if (!lastDay) return empty

  const lastTime = String(lastRow.t).slice(11, 16)
  const lastDayPartial = lastTime !== '' && lastTime < '22:00'
  const histEnd = lastDayPartial ? addDays(lastDay, -1) : lastDay
  const histStart = addDays(histEnd, -55)
  const from = histStart < startDate ? histStart : startDate
  const to = endDate > histEnd ? endDate : histEnd

  const rows = await queryRows(
    `SELECT ${SKU_KEY} AS k, o.order_day AS d,
            SUM(COALESCE(i.quantity, 1)) AS units,
            SUM(CASE WHEN i.estimated = 1 THEN COALESCE(i.quantity, 1) ELSE 0 END) AS estimated,
            MAX(p.name) AS name
     FROM orders o
     JOIN order_items i ON i.order_id = o.order_id
     JOIN products_dim p ON p.id = i.product_id
     WHERE ${where} AND o.order_day BETWEEN $${params.length + 1} AND $${params.length + 2}
     GROUP BY ${SKU_KEY}, o.order_day`,
    [...params, from, to]
  )

  const bySku = new Map()
  for (const r of rows) {
    if (!r.k) continue
    if (!bySku.has(r.k)) bySku.set(r.k, { name: r.name, days: new Map() })
    bySku.get(r.k).days.set(r.d, r)
  }

  const dates = []
  for (let d = startDate; d <= endDate; d = addDays(d, 1)) dates.push(d)
  const histDates = []
  for (let d = histStart; d <= histEnd; d = addDays(d, 1)) histDates.push(d)

  const sum = (xs, k) => xs.reduce((a, x) => a + x[k], 0)
  const skus = []
  for (const [sku, v] of bySku) {
    const days = dates.map(d => (d > lastDay ? null : (v.days.get(d)?.units || 0)))
    const units = days.reduce((a, n) => a + (n || 0), 0)
    if (units === 0) continue
    const estimated = dates.reduce((a, d) => a + (v.days.get(d)?.estimated || 0), 0)
    const f = forecastUnits(fromFirstSale(histDates.map(d => ({ date: d, units: v.days.get(d)?.units || 0 }))), horizon + (lastDayPartial ? 1 : 0))
    const fDays = f ? f.days.filter(d => d.date > lastDay).slice(0, horizon) : []
    const first7 = fDays.slice(0, 7)
    skus.push({
      sku,
      productName: v.name || sku,
      units,
      days,
      lastDayUnits: v.days.get(lastDay)?.units || 0,
      level: f ? f.level : null,
      forecast7: f ? sum(first7, 'units') : null,
      low7: f ? sum(first7, 'low') : null,
      high7: f ? sum(first7, 'high') : null,
      forecast14: f ? sum(fDays, 'units') : null,
      low14: f ? sum(fDays, 'low') : null,
      high14: f ? sum(fDays, 'high') : null,
      forecastDays: fDays.map(d => d.units),
      estimatedShare: units ? estimated / units : 0,
    })
  }
  skus.sort((a, b) => b.units - a.units || a.sku.localeCompare(b.sku))

  const forecastDates = []
  for (let i = 1; i <= horizon; i++) forecastDates.push(addDays(lastDay, i))

  return {
    dates,
    forecastDates,
    skus,
    lastDataDay: lastDay,
    lastDataTime: lastDayPartial ? lastTime : null,
  }
}

module.exports = { getRankings, getDailyUnits, getSkuUnits }
