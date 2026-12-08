const { getPool } = require('./pool')

const cache = new Map()

async function getOrCreateProductId(clientOrPool, name) {
  const runner = clientOrPool && typeof clientOrPool.query === 'function' ? clientOrPool : getPool()
  const key = name == null ? '' : String(name)
  const cached = cache.get(key)
  if (cached !== undefined) return cached

  let res = await runner.query('SELECT id FROM products_dim WHERE name = $1', [key])
  if (!res.rows[0]) {
    await runner.query('INSERT INTO products_dim (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [key])
    res = await runner.query('SELECT id FROM products_dim WHERE name = $1', [key])
  }
  cache.set(key, res.rows[0].id)
  return res.rows[0].id
}

async function ensureProductIds(clientOrPool, names) {
  const runner = clientOrPool && typeof clientOrPool.query === 'function' ? clientOrPool : getPool()
  const missing = []
  const seen = new Set()
  for (const raw of names) {
    const key = raw == null ? '' : String(raw)
    if (cache.has(key) || seen.has(key)) continue
    seen.add(key)
    missing.push(key)
  }
  if (missing.length > 0) {
    await runner.query(
      'INSERT INTO products_dim (name) SELECT DISTINCT unnest($1::text[]) ON CONFLICT (name) DO NOTHING',
      [missing]
    )
    const { rows } = await runner.query(
      'SELECT id, name FROM products_dim WHERE name = ANY($1::text[])',
      [missing]
    )
    for (const r of rows) cache.set(r.name, r.id)
  }
  return cache
}

function clearCache() {
  cache.clear()
}

module.exports = { getOrCreateProductId, ensureProductIds, clearCache }
