// Mesin CLTV: pembuatan skema, refresh tabel turunan, dan status (PostgreSQL async).
// Port dari marketpulse/db/cltvEngine.js.
const { query, queryOne, withTransaction } = require('./pool')
const {
  CLTV_VERSION, cltvSchemaPlan, CLTV_REFRESH_PLAN, asOfNow,
} = require('./cltvSql')

const VERSION_KEY = 'cltv_version'
const REFRESHED_AT_KEY = 'cltv_refreshed_at'
const AS_OF_KEY = 'cltv_as_of'
// Two refreshes at once (two imports, or an import plus the startup refresh)
// rewrite customer_cltv and app_settings in opposite order and deadlock.
const REFRESH_LOCK_KEY = 72580101

async function readSetting(key, client = null) {
  if (client) {
    const { rows } = await client.query('SELECT value FROM app_settings WHERE key = $1', [key])
    return rows[0] ? rows[0].value : null
  }
  const row = await queryOne('SELECT value FROM app_settings WHERE key = $1', [key])
  return row ? row.value : null
}

async function writeSetting(key, value, client = null) {
  const sql = `
    INSERT INTO app_settings (key, value) VALUES ($1, $2)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `
  if (client) {
    await client.query(sql, [key, value])
  } else {
    await query(sql, [key, value])
  }
}

// Dipanggil dari migrasi DB / startup. Murah dan idempoten: hanya menyiapkan
// tabel customer_cltv (drop bila versinya beda) dan kolom-kolomnya.
async function ensureCltvSchema() {
  const stored = await readSetting(VERSION_KEY)
  for (const sql of cltvSchemaPlan(stored)) {
    await query(sql)
  }
}

// Menjalankan refresh penuh dalam satu transaksi PostgreSQL. Menulis versi
// dan as_of supaya ensureCltvFresh tahu tabel sudah mutakhir.
async function runRefresh(asOf) {
  const plan = CLTV_REFRESH_PLAN(asOf)
  await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [REFRESH_LOCK_KEY])
    for (const step of plan) {
      if (step.params) await client.query(step.sql, step.params)
      else await client.query(step.sql)
    }
    await writeSetting(VERSION_KEY, CLTV_VERSION, client)
    await writeSetting(AS_OF_KEY, asOf, client)
    await writeSetting(REFRESHED_AT_KEY, new Date().toISOString(), client)
  })
}

// Refresh penuh sekali. Dipanggil manual (tombol) maupun otomatis.
async function refreshCltv() {
  const asOf = asOfNow()
  await runRefresh(asOf)
  return { as_of: asOf, version: CLTV_VERSION }
}

// Untuk pemanggil di mana CLTV adalah data turunan (impor, hapus massal):
// kegagalan dicatat dan TIDAK boleh menggagalkan operasi; ensureCltvFresh()
// menghitung ulang di peluncuran berikutnya.
async function refreshCltvSafely() {
  try {
    return await refreshCltv()
  } catch (e) {
    console.error('CLTV refresh failed:', e.message)
    return { error: e.message }
  }
}

// Status dan kematangan window bergantung tanggal hari ini, jadi tabel yang
// dihitung di hari sebelumnya sudah basi walau tak ada order berubah. Dipanggil
// dari startup; kegagalan hanya dicatat.
async function ensureCltvFresh() {
  try {
    await ensureCltvSchema()
    const version = await readSetting(VERSION_KEY)
    const asOf = await readSetting(AS_OF_KEY)
    if (version === CLTV_VERSION && asOf === asOfNow()) return { fresh: true }
    return await refreshCltv()
  } catch (e) {
    console.error('CLTV ensureFresh failed:', e.message)
    return { error: e.message }
  }
}

async function getCltvRefreshedAt() {
  return readSetting(REFRESHED_AT_KEY)
}

async function getCltvAsOf() {
  return readSetting(AS_OF_KEY)
}

module.exports = {
  ensureCltvSchema, refreshCltv, refreshCltvSafely, ensureCltvFresh,
  getCltvRefreshedAt, getCltvAsOf, CLTV_VERSION,
}
