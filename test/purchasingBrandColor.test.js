const path = require('path')
const { assertEqual, assert, run, summary } = require('./helpers')

// Purchasing brand colours (Fai): Amura green, Reglow yellow.
;(async () => {
  const { PURCHASING_BRAND_COLORS, purchasingBrandColor } = await import(path.join(__dirname, '..', 'src', 'purchasing', 'chartData.mjs'))

  run('Amura is green and Reglow is yellow', () => {
    assertEqual(purchasingBrandColor('Amura'), '#15803D', 'Amura green')
    assertEqual(purchasingBrandColor('Reglow'), '#CA8A04', 'Reglow yellow')
    assertEqual(PURCHASING_BRAND_COLORS.Amura, '#15803D', 'palette has Amura')
  })

  run('other brands never take the Amura or Reglow colour', () => {
    const taken = new Set([PURCHASING_BRAND_COLORS.Amura, PURCHASING_BRAND_COLORS.Reglow])
    for (let i = 0; i < 12; i++) {
      assert(!taken.has(purchasingBrandColor('Lainnya' + i, i)), 'brand ' + i + ' has its own colour')
    }
  })

  run('an unknown brand colour is stable for the same index', () => {
    assertEqual(purchasingBrandColor('X', 2), purchasingBrandColor('Y', 2), 'same index, same colour')
  })

  summary()
})()
