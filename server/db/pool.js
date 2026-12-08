require('dotenv').config()
const { Pool, types } = require('pg')

// Parse BIGINT (OID 20) and NUMERIC (OID 1700) as JS numbers to match SQLite semantics.
types.setTypeParser(20, val => (val === null ? null : Number(val)))
types.setTypeParser(1700, val => (val === null ? null : Number(val)))

let _pool = null
let _roPool = null

function getPool() {
  if (!_pool) {
    const connectionString = process.env.DATABASE_URL
    if (!connectionString) throw new Error('DATABASE_URL not set')
    _pool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX || 12),
      idleTimeoutMillis: 30000,
    })
  }
  return _pool
}

function getRoPool() {
  if (!process.env.DATABASE_RO_URL) return getPool()
  if (!_roPool) {
    _roPool = new Pool({
      connectionString: process.env.DATABASE_RO_URL,
      max: Number(process.env.PG_RO_POOL_MAX || 6),
      idleTimeoutMillis: 30000,
    })
  }
  return _roPool
}

async function query(sql, params = []) {
  return getPool().query(sql, params)
}

async function queryRows(sql, params = []) {
  const { rows } = await getPool().query(sql, params)
  return rows
}

async function queryOne(sql, params = []) {
  const { rows } = await getPool().query(sql, params)
  return rows[0] || null
}

async function withTransaction(fn) {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
  }
}

async function closePool() {
  if (_roPool) {
    await _roPool.end()
    _roPool = null
  }
  if (_pool) {
    await _pool.end()
    _pool = null
  }
}

module.exports = { getPool, getRoPool, query, queryRows, queryOne, withTransaction, closePool }
