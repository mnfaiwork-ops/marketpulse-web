const path = require('path')
const { assert, assertEqual, run, summary } = require('./helpers')

// Purchasing chart shaping: pure data, no UI. Loaded as ESM because the
// helper is written as .mjs and shared with the React screens.
;(async () => {
  const mod = await import(path.join(__dirname, '..', 'src', 'purchasing', 'chartData.mjs'))
  const { pivotMonthly, brandOrderBars, forecastBars, spikeBars } = mod

  run('pivotMonthly sorts months and brands and fills gaps with 0', () => {
    const pv = pivotMonthly([
      { month: '2026-02', brand: 'Reglow', units: 7 },
      { month: '2026-01', brand: 'Amura', units: 5 },
      { month: '2026-01', brand: 'Reglow', units: 3 },
    ])
    assertEqual(pv.brands, ['Amura', 'Reglow'], 'brands sorted')
    assertEqual(pv.months, ['2026-01', '2026-02'], 'months sorted')
    assertEqual(pv.data, [
      { month: '2026-01', Amura: 5, Reglow: 3 },
      { month: '2026-02', Amura: 0, Reglow: 7 },
    ], 'missing brand-month is 0')
  })

  run('pivotMonthly handles empty input', () => {
    const pv = pivotMonthly([])
    assertEqual(pv, { brands: [], months: [], data: [] }, 'empty')
    assertEqual(pivotMonthly(null).data, [], 'null input')
  })

  run('brandOrderBars sorts by orders, biggest first, and coerces numbers', () => {
    const bars = brandOrderBars([
      { brand: 'Amura', orders: 10, amount: 500000 },
      { brand: 'Reglow', orders: '25', amount: null },
    ])
    assertEqual(bars.map(b => b.brand), ['Reglow', 'Amura'], 'order')
    assertEqual(bars[0], { brand: 'Reglow', orders: 25, amount: 0 }, 'coerced')
  })

  run('forecastBars keeps brand order and maps 7 and 14 day values', () => {
    const bars = forecastBars([
      { brand: 'Reglow', forecast7: 40, forecast14: 80, level: 5 },
      { brand: 'Amura', forecast7: null, forecast14: 12 },
    ])
    assertEqual(bars, [
      { brand: 'Reglow', forecast7: 40, forecast14: 80 },
      { brand: 'Amura', forecast7: 0, forecast14: 12 },
    ], 'forecast bars')
  })

  run("spikeBars orders by distance from 1, caps infinite ratio, keeps direction", () => {
    const bars = spikeBars([
      { sku: "A", spike: { direction: "up", ratio: 2.5, recentUnits: 40 } },
      { sku: "B", spike: { direction: "down", ratio: 0.4, recentUnits: 12 } },
      { sku: "C", spike: { direction: "up", ratio: Infinity, recentUnits: 30 } },
      { sku: "D", spike: null },
    ])
    assertEqual(bars.map(b => b.sku), ["C", "A", "B"], "C is capped to the top, then A, then B")
    assert(Number.isFinite(bars[0].ratio) && bars[0].ratio > 2.5, "infinite ratio is drawn finite above the largest")
    assertEqual(bars[0].isNew, true, "C marked new")
    assertEqual(bars[2].direction, "down", "direction kept")
  })

  run("spikeBars limit and empty input", () => {
    assertEqual(spikeBars([]), [], "empty")
    const many = Array.from({ length: 20 }, (_, i) => ({ sku: "S" + i, spike: { direction: "up", ratio: 2 + i, recentUnits: 10 } }))
    assertEqual(spikeBars(many, 12).length, 12, "limited to 12")
  })

  run("spikeBars keeps falling SKUs when 12 or more rise", () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ sku: "U" + i, spike: { direction: "up", ratio: 2 + i, recentUnits: 40 } }))
    rows.push({ sku: "D1", spike: { direction: "down", ratio: 0.35, recentUnits: 12 } })
    const bars = spikeBars(rows)
    assertEqual(bars.length, 12, "still capped at 12")
    assert(bars.some(b => b.sku === "D1" && b.direction === "down"), "falling SKU D1 is in the chart")
    assert(bars.filter(b => b.direction === "up").length === 11, "rising SKUs take the remaining slots")
  })

  run("spikeBars treats 2x and 0.5x as equally far from normal", () => {
    const bars = spikeBars([
      { sku: "UP", spike: { direction: "up", ratio: 2, recentUnits: 20 } },
      { sku: "DOWN", spike: { direction: "down", ratio: 0.5, recentUnits: 20 } },
      { sku: "FAR", spike: { direction: "up", ratio: 5, recentUnits: 20 } },
    ])
    assertEqual(bars.map(b => b.sku), ["FAR", "UP", "DOWN"], "5x first, then the 2x and 0.5x pair")
  })

  summary()
})()
