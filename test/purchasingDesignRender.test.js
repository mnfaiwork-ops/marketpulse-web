const path = require('path')
const fs = require('fs')
const { assert, assertEqual, run, summary } = require('./helpers')

// Builds the Purchasing chart module and calls each chart. Calling a chart
// evaluates its JSX children, so an undefined name (like the brandColor
// ReferenceError found in QA) throws here instead of blanking the app.
const root = path.join(__dirname, '..')
const TMP = path.join(__dirname, '.tmp')
fs.mkdirSync(TMP, { recursive: true })
const out = path.join(TMP, 'purchasingDesign.bundle.cjs')

const esbuild = require(path.join(root, 'node_modules', 'esbuild'))
esbuild.buildSync({
  entryPoints: [path.join(root, 'src', 'purchasing', 'PurchasingDesign.jsx')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  outfile: out,
  logLevel: 'silent',
  // Bundle everything except React and recharts, which resolve from the repo.
  external: ['react', 'react/jsx-runtime', 'recharts'],
})

const mod = require(out)

run('brandColor is defined and gives the Purchasing brand colours', () => {
  assertEqual(mod.brandColor('Amura'), '#15803D', 'Amura green')
  assertEqual(mod.brandColor('Reglow'), '#CA8A04', 'Reglow yellow')
})

run('BrandBarChart renders with brand colours without a ReferenceError', () => {
  const el = mod.BrandBarChart({
    data: [{ brand: 'Amura', orders: 3 }, { brand: 'Reglow', orders: 2 }],
    xKey: 'brand', colorKey: 'brand',
    series: [{ dataKey: 'orders', name: 'Order', color: '#000000' }],
  })
  assert(el && typeof el === 'object', 'returns a React element')
})

run('BrandLineChart renders without a ReferenceError', () => {
  const el = mod.BrandLineChart({
    data: [{ month: '2026-01', Amura: 5, Reglow: 3 }],
    xKey: 'month',
    series: [{ dataKey: 'Amura', name: 'Amura', color: '#15803D' }, { dataKey: 'Reglow', name: 'Reglow', color: '#CA8A04' }],
  })
  assert(el && typeof el === 'object', 'returns a React element')
})

run('SpikeBarChart renders without a ReferenceError', () => {
  const el = mod.SpikeBarChart({
    data: [{ sku: 'A', ratio: 2.5, direction: 'up', isNew: false }, { sku: 'B', ratio: 0.35, direction: 'down', isNew: false }],
  })
  assert(el && typeof el === 'object', 'returns a React element')
})

run('every icon in PURCHASING_ICONS is a React element', () => {
  for (const [id, icon] of Object.entries(mod.PURCHASING_ICONS)) {
    assert(icon && typeof icon === 'object', 'icon ' + id)
  }
})

summary()
