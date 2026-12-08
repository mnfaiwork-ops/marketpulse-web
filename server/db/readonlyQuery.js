const { getRoPool } = require('./pool')

const BLOCKED_TABLES = [
  'users', 'remember_tokens', 'api_keys',
  'pg_shadow', 'pg_authid', 'pg_roles', 'pg_user', 'pg_settings', 'pg_hba_file_rules', 'pg_file_settings',
]
const BLOCKED_KEYWORDS = /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|do|execute|prepare|deallocate|vacuum|analyze|reindex|cluster|lock|set|reset|discard|listen|notify|load)\b/i
const BLOCKED_FUNCTIONS = /\b(pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|lo_import|lo_export|lo_get|lo_put|dblink|dblink_connect|pg_sleep|set_config|pg_terminate_backend|pg_cancel_backend|pg_reload_conf)\b/i
const BLOCKED_TABLE_RE = new RegExp(`\\b(${BLOCKED_TABLES.join('|')})\\b`, 'i')

const MAX_ROWS_CAP = 1000
const DEFAULT_ROWS = 200

function stripCommentsAndStrings(sql) {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:''|[^'])*'/g, "''")
}

function badRequest(msg) {
  const err = new Error(msg)
  err.statusCode = 400
  return err
}

function validateReadonlySql(rawSql) {
  const sql = String(rawSql || '').trim().replace(/;+\s*$/, '')
  if (!sql) throw badRequest('SQL query tidak boleh kosong.')

  const cleaned = stripCommentsAndStrings(sql).trim()
  if (cleaned.includes(';')) {
    throw badRequest('Hanya satu statement SELECT/WITH yang diizinkan.')
  }
  if (!/^(select|with)\b/i.test(cleaned)) {
    throw badRequest('Hanya query SELECT atau WITH (CTE) yang diizinkan.')
  }
  if (BLOCKED_KEYWORDS.test(cleaned)) {
    throw badRequest('Query mengandung keyword non-read-only yang dilarang.')
  }
  if (BLOCKED_FUNCTIONS.test(cleaned)) {
    throw badRequest('Fungsi sistem PostgreSQL tersebut tidak diizinkan pada query read-only.')
  }
  if (BLOCKED_TABLE_RE.test(cleaned)) {
    throw badRequest('Akses ke tabel autentikasi/sistem PostgreSQL dilarang.')
  }
  return sql
}

async function executeReadonlySql(rawSql, limit = DEFAULT_ROWS) {
  const sql = validateReadonlySql(rawSql)
  const cap = Math.max(1, Math.min(Number(limit) || DEFAULT_ROWS, MAX_ROWS_CAP))

  const client = await getRoPool().connect()
  try {
    await client.query('BEGIN TRANSACTION READ ONLY')
    await client.query(`SET LOCAL statement_timeout = '10000'`)
    const wrapped = `SELECT * FROM (${sql}) AS _mp_ro_sub LIMIT ${cap + 1}`
    const result = await client.query(wrapped)
    await client.query('COMMIT')

    const truncated = result.rows.length > cap
    const rows = truncated ? result.rows.slice(0, cap) : result.rows
    const columns = result.fields.map(f => f.name)
    return { columns, rowCount: rows.length, truncated, limit: cap, rows }
  } catch (err) {
    try { await client.query('ROLLBACK') } catch {}
    throw err
  } finally {
    client.release()
  }
}

async function getSchemaCatalog() {
  const client = await getRoPool().connect()
  try {
    await client.query('BEGIN TRANSACTION READ ONLY')
    const { rows } = await client.query(
      `SELECT table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name NOT IN ('users', 'remember_tokens', 'api_keys')
       ORDER BY table_name, ordinal_position`
    )
    await client.query('COMMIT')

    const tables = {}
    for (const r of rows) {
      if (!tables[r.table_name]) tables[r.table_name] = []
      tables[r.table_name].push({
        column: r.column_name,
        type: r.data_type,
        nullable: r.is_nullable === 'YES',
      })
    }
    return {
      database: 'PostgreSQL',
      timezone: 'Asia/Jakarta',
      excludedTables: BLOCKED_TABLES,
      tables,
    }
  } catch (err) {
    try { await client.query('ROLLBACK') } catch {}
    throw err
  } finally {
    client.release()
  }
}

module.exports = { validateReadonlySql, executeReadonlySql, getSchemaCatalog }
