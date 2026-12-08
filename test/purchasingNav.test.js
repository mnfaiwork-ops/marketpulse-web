const path = require('path')
const { assert, assertEqual, run, summary } = require('./helpers')

// Purchasing sidebar: categories and the saved collapsed state. Pure data and
// functions, loaded as ESM because navState.mjs is shared with the React shell.
;(async () => {
  const nav = await import(path.join(__dirname, '..', 'src', 'purchasing', 'navState.mjs'))
  const { FEATURES, NAV_GROUPS, readCollapsed, writeCollapsed, SIDEBAR_STORAGE_KEY } = nav

  run('every page appears in exactly one sidebar category', () => {
    const inGroups = NAV_GROUPS.flatMap(g => g.ids)
    const featureIds = FEATURES.map(f => f.id)
    assertEqual([...inGroups].sort(), [...featureIds].sort(), 'same ids in groups and in pages')
    assertEqual(new Set(inGroups).size, inGroups.length, 'no page listed twice')
  })

  run('categories are non-empty and have unique names, in the planned order', () => {
    assert(NAV_GROUPS.every(g => g.ids.length > 0), 'no empty category')
    assertEqual(new Set(NAV_GROUPS.map(g => g.group)).size, NAV_GROUPS.length, 'unique category names')
    assertEqual(NAV_GROUPS.map(g => g.group), ['Utama', 'Analisis Penjualan', 'Perencanaan & Stok', 'Data'], 'order')
  })

  run('readCollapsed reads the saved flag and defaults to expanded', () => {
    const on = { getItem: k => (k === SIDEBAR_STORAGE_KEY ? '1' : null) }
    const off = { getItem: () => '0' }
    assertEqual(readCollapsed(on), true, 'saved 1 is collapsed')
    assertEqual(readCollapsed(off), false, 'saved 0 is expanded')
    assertEqual(readCollapsed({ getItem: () => null }), false, 'nothing saved is expanded')
    assertEqual(readCollapsed(null), false, 'no storage is expanded')
    assertEqual(readCollapsed(undefined), false, 'undefined storage is expanded')
    const broken = { getItem: () => { throw new Error('blocked') } }
    assertEqual(readCollapsed(broken), false, 'blocked storage is expanded, no throw')
  })

  run('writeCollapsed saves 1 or 0 and never throws', () => {
    const saved = {}
    const store = { setItem: (k, v) => { saved[k] = v } }
    writeCollapsed(store, true)
    assertEqual(saved[SIDEBAR_STORAGE_KEY], '1', 'collapsed saved as 1')
    writeCollapsed(store, false)
    assertEqual(saved[SIDEBAR_STORAGE_KEY], '0', 'expanded saved as 0')
    writeCollapsed(null, true)
    writeCollapsed({ setItem: () => { throw new Error('quota') } }, true)
    assert(true, 'no throw with missing or failing storage')
  })

  summary()
})()
