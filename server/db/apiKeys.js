const crypto = require('crypto')
const { query, queryOne, queryRows } = require('./pool')

const VALID_SCOPES = new Set(['read', 'admin', 'purchasing'])

function hashKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey)).digest('hex')
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''))
  const bufB = Buffer.from(String(b || ''))
  if (bufA.length !== bufB.length || bufA.length === 0) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

function generateRawKey(scope) {
  const tag = scope === 'admin' ? 'adm' : scope === 'purchasing' ? 'pur' : 'ro'
  return `mp_${tag}_${crypto.randomBytes(24).toString('hex')}`
}

async function createKey({ name, scope = 'read', createdBy = '' }) {
  const cleanName = String(name || '').trim()
  if (!cleanName) throw new Error('Nama API key wajib diisi.')
  if (!VALID_SCOPES.has(scope)) throw new Error(`Scope tidak valid: ${scope}. Gunakan read, admin, atau purchasing.`)

  const rawKey = generateRawKey(scope)
  const keyPrefix = rawKey.slice(0, 14)
  const keyHash = hashKey(rawKey)

  const row = await queryOne(
    `INSERT INTO api_keys (name, key_prefix, key_hash, scope, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, name, key_prefix, scope, created_by, is_active, created_at`,
    [cleanName, keyPrefix, keyHash, scope, String(createdBy || '')]
  )
  return { ...row, key: rawKey }
}

async function listKeys() {
  return queryRows(
    `SELECT id, name, key_prefix, scope, created_by, is_active, last_used_at, created_at
     FROM api_keys
     ORDER BY id DESC`
  )
}

async function revokeKey(id) {
  const row = await queryOne(
    `UPDATE api_keys SET is_active = 0 WHERE id = $1
     RETURNING id, name, key_prefix, scope, is_active`,
    [Number(id)]
  )
  if (!row) throw new Error(`API key #${id} tidak ditemukan.`)
  return row
}

async function verifyKey(rawKey) {
  if (!rawKey || typeof rawKey !== 'string') return null
  const trimmed = rawKey.trim()
  if (!trimmed) return null

  const envMap = [
    ['MP_API_KEY_ADMIN', 'admin', 'env-admin'],
    ['MP_API_KEY_READ', 'read', 'env-read'],
    ['MP_API_KEY_PURCHASING', 'purchasing', 'env-purchasing'],
  ]
  for (const [envName, scope, label] of envMap) {
    if (process.env[envName] && safeEqual(trimmed, process.env[envName])) {
      return { id: 0, name: label, scope, source: 'env' }
    }
  }

  const keyHash = hashKey(trimmed)
  const row = await queryOne(
    `SELECT id, name, key_prefix, scope, is_active
     FROM api_keys
     WHERE key_hash = $1 AND is_active = 1`,
    [keyHash]
  )
  if (!row) return null

  // Best-effort last_used_at update without blocking the request.
  query(
    `UPDATE api_keys
     SET last_used_at = to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
     WHERE id = $1`,
    [row.id]
  ).catch(() => {})

  return { id: row.id, name: row.name, scope: row.scope, source: 'db' }
}

module.exports = { VALID_SCOPES, createKey, listKeys, revokeKey, verifyKey }
