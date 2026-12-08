const fs = require('fs')
const path = require('path')

let passed = 0
let failed = 0

function assert(cond, msg) {
  if (cond) { passed++; return }
  failed++
  console.error('  FAIL: ' + msg)
}

function assertEqual(actual, expected, msg) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  assert(a === e, `${msg} — expected ${e}, got ${a}`)
}

function run(name, fn) {
  console.log('\n• ' + name)
  try {
    fn()
  } catch (e) {
    failed++
    console.error('  THREW: ' + e.message + '\n' + e.stack)
  }
}

// Each test gets its own database file and its own module registry, because
// db/schema.js memoises the connection in a module-level `_db`.
function makeDb(dbPath) {
  if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath)
  process.env.MP_DB_PATH = dbPath
  for (const key of Object.keys(require.cache)) {
    if (key.includes('/db/') || key.includes('/src/utils/')) delete require.cache[key]
  }
  const { getDb } = require(path.join(__dirname, '..', 'db', 'schema'))
  return getDb()
}

function summary() {
  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed > 0 ? 1 : 0)
}

module.exports = { assert, assertEqual, run, makeDb, summary }
