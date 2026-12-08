const fs = require('fs')
const { execFile } = require('child_process')
const { promisify } = require('util')
const { query, queryRows, queryOne, withTransaction, getPool } = require('./pool')

const execFileAsync = promisify(execFile)

// The marketplace retention figures the A1 Retention report is built on, ported
// from the MP Retention app so both produce the same numbers during the parallel
// run. It sits beside `orders` on purpose: its history reaches orders the CRM
// never held, and feeding those to `orders` would move RFM, onboarding, CLTV and
// KPI figures. Definitions differ from Revenue Repeat too: identity is per brand
// and platform, and a cancelled order still counts as a customer's first order.

const LINE_COLUMNS = [
  'platform', 'brand', 'order_id', 'sku', 'order_status', 'is_cancelled', 'created_at',
  'qty', 'gmv_gross', 'total_payment', 'buyer_username', 'phone', 'recipient',
  'province', 'regency_city', 'source_updated_at',
]

// A re-export carries the order's current lifecycle, so those fields follow the
// newest source. Identity stays as first seen. The source time guard keeps an
// older export from moving an order back.
const LIFECYCLE_UPDATE = `
  ON CONFLICT (platform, order_id, sku) DO UPDATE SET
    order_status = EXCLUDED.order_status,
    is_cancelled = EXCLUDED.is_cancelled,
    qty = EXCLUDED.qty,
    gmv_gross = EXCLUDED.gmv_gross,
    total_payment = EXCLUDED.total_payment,
    source_updated_at = EXCLUDED.source_updated_at
  WHERE EXCLUDED.source_updated_at >= retention_lines.source_updated_at
`

const BATCH_SIZE = 500

const ORDER_ID_FORMAT = {
  Shopee: /^[0-9A-Z]{5,}$/,
  'TikTok Shop': /^\d{5,}$/,
}

function pad(n) { return String(n).padStart(2, '0') }

function stamp(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

async function readSetting(clientOrPool, key) {
  const db = clientOrPool || getPool()
  const { rows } = await db.query('SELECT value FROM app_settings WHERE key = $1', [key])
  return rows[0] ? rows[0].value : null
}

async function writeSetting(clientOrPool, key, value) {
  const db = clientOrPool || getPool()
  await db.query(`
    INSERT INTO app_settings (key, value) VALUES ($1, $2)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `, [key, value])
}

function nullable(value) {
  if (value === null || value === undefined) return null
  const s = String(value).trim()
  return s === '' ? null : s
}

function median(values) {
  if (values.length === 0) return NaN
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// Shopee writes 99.000 for Rp99.000. Read as a number that is 99, so a file whose
// typical value is under 1.000 is in thousands.
function isThousandsScale(rawValues) {
  const sample = rawValues.slice(0, 20).map(Number).filter(v => v > 0)
  return median(sample) < 1000
}

function parseMoney(value, thousands) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  if (Number.isFinite(n)) return thousands ? n * 1000 : n
  const s = String(value).trim()
  // 1.250.000 is not a number at all, and it is already whole Rupiah.
  return /^\d{1,3}(\.\d{3})+$/.test(s) ? Number(s.replace(/\./g, '')) : null
}

function parseQty(value) {
  const n = parseInt(String(value ?? '').replace(/\./g, ''), 10)
  return Number.isFinite(n) && n > 0 ? n : 1
}

function normalizeCreatedAt(value) {
  const s = String(value ?? '').trim()
  let m = s.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})(?::(\d{2}))?/)
  if (m) return `${m[1]} ${m[2]}:${m[3] || '00'}`
  m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2})(?::(\d{2}))?/)
  if (m) return `${m[3]}-${m[2]}-${m[1]} ${m[4]}:${m[5] || '00'}`
  return null
}

function isCancelled(platform, status) {
  if (platform === 'Shopee') return status.toLowerCase().includes('batal') ? 1 : 0
  return status === 'Dibatalkan' || status === 'Cancelled' ? 1 : 0
}

/**
 * Turns parsed export rows into ledger lines. Rows carry the raw_* values read by
 * server/db/importParser.js, which normalises its own copies for `orders`.
 *
 * @returns {{lines: object[], skipped: number, hasGross: boolean}}
 */
function buildLedgerLines(rows, { platform, brand, now = new Date() }) {
  const latest = `${stamp(now).slice(0, 10)} 23:59:59`
  const updatedAt = stamp(now)
  const hasGross = rows.some(r => r.raw_gross !== undefined)
  if (!hasGross) return { lines: [], skipped: 0, hasGross }

  const thousands = isThousandsScale(rows.map(r => r.raw_gross))
  const lines = []
  let skipped = 0
  for (const r of rows) {
    const orderId = String(r.order_id ?? '').trim()
    const createdAt = normalizeCreatedAt(r.raw_created_at)
    if (!ORDER_ID_FORMAT[platform].test(orderId) || !createdAt || createdAt > latest) {
      skipped++
      continue
    }
    const status = String(r.raw_status ?? '')
    const isTikTok = platform === 'TikTok Shop'
    lines.push({
      platform,
      brand,
      order_id: orderId,
      sku: String(r.raw_sku ?? ''),
      order_status: status,
      is_cancelled: isCancelled(platform, status),
      created_at: createdAt,
      qty: parseQty(r.raw_qty),
      gmv_gross: parseMoney(r.raw_gross, thousands) ?? 0,
      total_payment: parseMoney(r.raw_amount, thousands),
      buyer_username: nullable(r.raw_username),
      phone: isTikTok ? nullable(r.phone) : null,
      recipient: isTikTok ? nullable(r.recipient_name) : null,
      province: isTikTok ? nullable(r.province) : null,
      regency_city: isTikTok ? nullable(r.city) : null,
      source_updated_at: updatedAt,
    })
  }
  return { lines, skipped, hasGross }
}

// PostgreSQL rejects multi-row INSERT ... ON CONFLICT DO UPDATE when the same
// conflict key appears twice in one statement. Fold duplicates in-memory using
// the same lifecycle-update rule as LIFECYCLE_UPDATE before batching.
function dedupeLines(lines) {
  const map = new Map()
  for (const line of lines) {
    const sku = String(line.sku ?? '')
    const key = `${line.platform}\u0000${line.order_id}\u0000${sku}`
    const prev = map.get(key)
    if (!prev) {
      map.set(key, { ...line, sku })
    } else if (line.source_updated_at >= prev.source_updated_at) {
      prev.order_status = line.order_status
      prev.is_cancelled = line.is_cancelled
      prev.qty = line.qty
      prev.gmv_gross = line.gmv_gross
      prev.total_payment = line.total_payment
      prev.source_updated_at = line.source_updated_at
    }
  }
  return Array.from(map.values())
}

async function upsertLines(clientOrPool, lines) {
  if (!lines || lines.length === 0) return 0
  const db = clientOrPool || getPool()
  const unique = dedupeLines(lines)
  const colList = LINE_COLUMNS.join(', ')
  const numCols = LINE_COLUMNS.length

  for (let i = 0; i < unique.length; i += BATCH_SIZE) {
    const batch = unique.slice(i, i + BATCH_SIZE)
    const values = []
    const placeholders = []
    for (let r = 0; r < batch.length; r++) {
      const line = batch[r]
      const base = r * numCols
      const rowPh = []
      for (let c = 0; c < numCols; c++) {
        rowPh.push(`$${base + c + 1}`)
        values.push(line[LINE_COLUMNS[c]] ?? null)
      }
      placeholders.push(`(${rowPh.join(', ')})`)
    }
    await db.query(
      `INSERT INTO retention_lines (${colList}) VALUES ${placeholders.join(', ')} ${LIFECYCLE_UPDATE}`,
      values
    )
  }
  return lines.length
}

async function runRecalculate(client) {
  await client.query('DROP TABLE IF EXISTS pg_temp.retention_flags')
  await client.query(`
    CREATE TEMP TABLE retention_flags AS
    WITH first_lines AS (
      SELECT platform, brand, order_id, created_at, id,
        CASE
          WHEN COALESCE(buyer_username, '') != '' THEN buyer_username
          WHEN platform != 'TikTok Shop' THEN NULL
          WHEN COALESCE(phone, '') != '' THEN phone
          WHEN COALESCE(recipient, '') != '' AND COALESCE(province, '') != '' AND COALESCE(regency_city, '') != ''
            THEN recipient || '|' || province || '|' || regency_city
        END AS customer_key,
        CASE
          WHEN COALESCE(buyer_username, '') != '' THEN 1
          WHEN platform != 'TikTok Shop' THEN NULL
          WHEN COALESCE(phone, '') != '' THEN 2
          WHEN COALESCE(recipient, '') != '' AND COALESCE(province, '') != '' AND COALESCE(regency_city, '') != '' THEN 3
        END AS match_tier,
        ROW_NUMBER() OVER (PARTITION BY platform, order_id ORDER BY created_at, id) AS line_no
      FROM retention_lines
    ),
    ranked AS (
      SELECT platform, order_id, customer_key, match_tier,
        ROW_NUMBER() OVER (PARTITION BY platform, brand, customer_key ORDER BY created_at, id) AS seq
      FROM first_lines
      WHERE line_no = 1
    )
    SELECT platform, order_id, customer_key, match_tier,
      CASE WHEN customer_key IS NOT NULL AND seq > 1 THEN 1 ELSE 0 END AS is_retention
    FROM ranked
  `)
  await client.query('CREATE INDEX idx_retention_flags ON retention_flags (platform, order_id)')
  await client.query(`
    UPDATE retention_lines
       SET customer_key = f.customer_key, match_tier = f.match_tier, is_retention = f.is_retention
      FROM retention_flags f
     WHERE f.platform = retention_lines.platform AND f.order_id = retention_lines.order_id
       AND (retention_lines.is_retention IS DISTINCT FROM f.is_retention
         OR retention_lines.customer_key IS DISTINCT FROM f.customer_key
         OR retention_lines.match_tier IS DISTINCT FROM f.match_tier)
  `)
  await client.query('DROP TABLE IF EXISTS pg_temp.retention_flags')
  await writeSetting(client, 'retention_recalc_at', stamp(new Date()))
  await writeSetting(client, 'retention_recalc_error', '')
}

// Rebuilt whole rather than per import. MP Retention's incremental flags go stale
// when an older order arrives late or a batch is removed, which is the only reason
// it needed a Re-run button.
async function recalculate(client) {
  try {
    if (client) {
      await runRecalculate(client)
    } else {
      await withTransaction(runRecalculate)
    }
    return { ok: true }
  } catch (e) {
    // Bulk callers swallow errors, so the failure is stored for the screen to show.
    try { await writeSetting(getPool(), 'retention_recalc_error', e.message) } catch {}
    return { error: e.message }
  }
}

async function getStatus(clientOrPool) {
  const db = clientOrPool || getPool()
  const totalsRes = await db.query(`
    SELECT COUNT(*) AS lines, MIN(created_at) AS min_date, MAX(created_at) AS max_date
    FROM retention_lines
  `)
  const totals = totalsRes.rows[0] || { lines: 0, min_date: null, max_date: null }
  const tiersRes = await db.query(`
    SELECT COALESCE(match_tier, 0) AS tier, COUNT(DISTINCT platform || order_id) AS orders
    FROM retention_lines GROUP BY 1
  `)
  const byTier = Object.fromEntries(tiersRes.rows.map(t => [t.tier, t.orders]))
  return {
    lines: totals.lines,
    minDate: totals.min_date,
    maxDate: totals.max_date,
    recalcAt: await readSetting(db, 'retention_recalc_at'),
    recalcError: (await readSetting(db, 'retention_recalc_error')) || null,
    mpRetentionImportedAt: await readSetting(db, 'retention_mpr_imported_at'),
    tiers: { tier1: byTier[1] || 0, tier2: byTier[2] || 0, tier3: byTier[3] || 0, unresolved: byTier[0] || 0 },
  }
}

const MP_RETENTION_PLATFORM = { Shopee: 'Shopee', TikTokShop: 'TikTok Shop' }

async function sqliteQueryJson(filePath, sql) {
  const { stdout } = await execFileAsync('sqlite3', ['-readonly', '-json', filePath, sql], {
    maxBuffer: 256 * 1024 * 1024,
  })
  const trimmed = stdout.trim()
  return trimmed ? JSON.parse(trimmed) : []
}

// One-off history copy. The source SQLite file is read via the `sqlite3` CLI
// in read-only mode so we do not need better-sqlite3 as a dependency.
async function importFromMpRetention(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { error: 'File tidak bisa dibuka: file tidak ditemukan' }
  }
  let tables
  try {
    tables = await sqliteQueryJson(
      filePath,
      "SELECT name FROM sqlite_master WHERE type='table' AND name='transactions'"
    )
  } catch (e) {
    return { error: 'File tidak bisa dibuka: ' + e.message }
  }

  try {
    const colRows = tables.length > 0
      ? await sqliteQueryJson(filePath, 'PRAGMA table_info(transactions)')
      : []
    const columns = colRows.map(c => c.name)
    if (!['gmv_gross', 'is_retention', 'buyer_username'].every(c => columns.includes(c))) {
      return { error: 'File ini bukan database MP Retention.' }
    }

    const sourceTime = stamp(fs.statSync(filePath).mtime)
    const rows = await sqliteQueryJson(filePath, `
      SELECT platform, brand, order_id, sku, order_status, is_cancelled, created_at, qty, gmv_gross,
             total_payment, buyer_username, phone, recipient, province, regency_city
      FROM transactions ORDER BY created_at, id
    `)

    const validLines = []
    const rejected = []
    for (const r of rows) {
      const platform = MP_RETENTION_PLATFORM[r.platform]
      // MP Retention holds a few rows dated 1970, from an unreadable date cell.
      if (!platform || !r.created_at || r.created_at < '2000') {
        rejected.push(r.order_id)
        continue
      }
      validLines.push({
        ...r,
        sku: String(r.sku ?? ''),
        platform,
        source_updated_at: sourceTime,
      })
    }

    await withTransaction(async (client) => {
      await upsertLines(client, validLines)
      await writeSetting(client, 'retention_mpr_imported_at', stamp(new Date()))
    })

    const recalc = await recalculate()
    return {
      imported: validLines.length,
      rejected: rejected.length,
      rejectedSample: rejected.slice(0, 5),
      recalcError: recalc.error || null,
    }
  } catch (e) {
    return { error: 'Impor gagal, tidak ada perubahan: ' + e.message }
  }
}

// PostgreSQL has no SQLite ATTACH; if an array of lines is supplied, upsert them,
// otherwise return the legacy missing shape.
async function mergeFromAttached(clientOrPool, lines) {
  if (!Array.isArray(lines)) {
    return { retention_lines_new: 0, retention_missing: true }
  }
  const db = clientOrPool || getPool()
  const before = (await db.query('SELECT COUNT(*) AS c FROM retention_lines')).rows[0].c
  await upsertLines(db, lines)
  const after = (await db.query('SELECT COUNT(*) AS c FROM retention_lines')).rows[0].c
  return { retention_lines_new: after - before, retention_missing: false }
}

module.exports = {
  buildLedgerLines,
  upsertLines,
  recalculate,
  getStatus,
  importFromMpRetention,
  mergeFromAttached,
  normalizeCreatedAt,
  parseMoney,
  isThousandsScale,
}
