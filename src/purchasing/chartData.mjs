// Pure data shaping for the Purchasing charts. No React, no colours: the
// screens pick the colours. Kept separate so the shape can be unit-tested.

const num = x => (x == null || Number.isNaN(Number(x)) ? 0 : Number(x))

// Monthly units per brand, as one row per month with one column per brand.
// Months and brands are sorted so the x-axis reads left to right.
export function pivotMonthly(rows) {
  const list = rows || []
  const brands = [...new Set(list.map(r => r.brand))].sort()
  const months = [...new Set(list.map(r => r.month))].sort()
  const lookup = new Map(list.map(r => [r.month + '\u0000' + r.brand, r.units]))
  const data = months.map(m => {
    const row = { month: m }
    for (const b of brands) row[b] = num(lookup.get(m + '\u0000' + b))
    return row
  })
  return { brands, months, data }
}

// Orders per brand for the bar chart, biggest first.
export function brandOrderBars(byBrand) {
  return (byBrand || [])
    .map(r => ({ brand: r.brand, orders: num(r.orders), amount: num(r.amount) }))
    .sort((a, b) => b.orders - a.orders)
}

// Forecast 7 and 14 days per brand, in the order the report gives.
export function forecastBars(rows) {
  return (rows || []).map(r => ({
    brand: r.brand,
    forecast7: num(r.forecast7),
    forecast14: num(r.forecast14),
  }))
}

// Spike bars: the flagged SKUs, ordered by how far they moved from normal
// (ratio 1). A SKU with no baseline sales has an infinite ratio ("Baru"): it
// is drawn at the top of the scale and marked, so the axis stays finite.
export function spikeBars(rows, limit = 12) {
  const flagged = (rows || []).filter(r => r.spike)
  const finite = flagged.map(r => r.spike.ratio).filter(x => Number.isFinite(x))
  const cap = finite.length ? Math.max(2, ...finite) * 1.15 : 2
  const bars = flagged.map(r => {
    const isNew = r.spike.ratio === Infinity
    const ratio = isNew ? cap : num(r.spike.ratio)
    // Symmetric distance from normal: 2x and 0.5x score the same. A new SKU
    // (no baseline) always scores highest.
    const score = isNew ? Infinity : Math.abs(Math.log(Math.max(ratio, 1e-6)))
    return { sku: r.sku, ratio, isNew, score, direction: r.spike.direction, recentUnits: num(r.spike.recentUnits) }
  })
  const byScore = (a, b) => b.score - a.score
  const ups = bars.filter(b => b.direction === 'up').sort(byScore)
  const downs = bars.filter(b => b.direction === 'down').sort(byScore)
  // Each direction gets half the slots. Unused slots go to the other side, so
  // a few falling SKUs are never pushed out by many rising ones.
  let upQuota = Math.ceil(limit / 2)
  let downQuota = limit - upQuota
  if (ups.length < upQuota) { downQuota += upQuota - ups.length; upQuota = ups.length }
  if (downs.length < downQuota) { upQuota = Math.min(ups.length, upQuota + (downQuota - downs.length)); downQuota = downs.length }
  return [...ups.slice(0, upQuota), ...downs.slice(0, downQuota)]
    .sort(byScore)
    .map(({ score, ...rest }) => rest)
}

// Purchasing brand colours, set by Fai. Kept here (not in the CRM palette in
// components/ui/index.jsx) so the CRM charts keep their own brand colours.
// Amura: green. Reglow: yellow, a darker shade for legibility on white.
export const PURCHASING_BRAND_COLORS = { Amura: '#15803D', Reglow: '#CA8A04' }

// Colours for any other brand, chosen to stay clear of green and yellow.
const OTHER_BRAND_COLORS = ['#1D4ED8', '#7C3AED', '#DB2777', '#EA580C', '#0F172A', '#0EA5E9']

export function purchasingBrandColor(name, index = 0) {
  return PURCHASING_BRAND_COLORS[name] || OTHER_BRAND_COLORS[index % OTHER_BRAND_COLORS.length]
}
