#!/usr/bin/env node
// One-shot bulk migrator: reads a MarketPulse SQLite database (v21 or v22,
// read-only) and streams all rows into PostgreSQL via COPY FROM STDIN.
require('dotenv').config()
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { from: copyFrom } = require('pg-copy-streams')
const { getPool, closePool } = require('../server/db/pool')
const brandSplit = require('../server/db/brandSplit')

const NULL_SENTINEL = '__MP_NULL__'
const DEFAULT_SQLITE = '/home/crm-sinergi/.config/marketpulse-desktop/marketpulse.db'

function sqliteQueryJson(dbPath, sql) {
  return new Promise((resolve, reject) => {
    const proc = spawn('sqlite3', ['-readonly', '-json', dbPath, sql], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    proc.stdout.on('data', d => { out += d })
    proc.stderr.on('data', d => { err += d })
    proc.on('close', code => {
      if (code !== 0) return reject(new Error(`sqlite3 failed (${code}): ${err.trim()}`))
      resolve(out.trim() ? JSON.parse(out) : [])
    })
  })
}

async function streamSqliteToPg(client, sqlitePath, sqliteSql, pgCopySql) {
  return new Promise((resolve, reject) => {
    const pgStream = client.query(copyFrom(pgCopySql))
    const proc = spawn('sqlite3', [
      '-readonly', '-csv', '-header', '-nullvalue', NULL_SENTINEL, sqlitePath, sqliteSql,
    ], { stdio: ['ignore', 'pipe', 'pipe'] })

    let stderr = ''
    proc.stderr.on('data', d => { stderr += d })
    proc.on('error', reject)
    pgStream.on('error', reject)
    pgStream.on('finish', resolve)

    proc.on('close', code => {
      if (code !== 0) {
        pgStream.destroy(new Error(`sqlite3 exited ${code}: ${stderr.trim()}`))
      }
    })
    proc.stdout.pipe(pgStream)
  })
}

async function copyDirect(client, sqlitePath, table, cols, sqliteSelect) {
  const colList = cols.join(', ')
  const sql = sqliteSelect || `SELECT ${colList} FROM ${table}`
  const copySql = `COPY ${table} (${colList}) FROM STDIN WITH (FORMAT csv, HEADER true, NULL '${NULL_SENTINEL}')`
  const t0 = performance.now()
  await streamSqliteToPg(client, sqlitePath, sql, copySql)
  const ms = ((performance.now() - t0) / 1000).toFixed(2)
  const { rows } = await client.query(`SELECT COUNT(*) AS c FROM ${table}`)
  console.log(`  ${table.padEnd(24)} ${String(rows[0].c).padStart(9)} rows  (${ms}s)`)
  return rows[0].c
}

async function migrate(sqlitePath) {
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite database not found: ${sqlitePath}`)
  }

  const pool = getPool()
  const ddl = fs.readFileSync(path.join(__dirname, '../server/db/schema.sql'), 'utf8')
  await pool.query(ddl)

  const tables = new Set(
    (await sqliteQueryJson(sqlitePath, "SELECT name FROM sqlite_master WHERE type='table'")).map(r => r.name)
  )
  const orderCols = new Set(
    (await sqliteQueryJson(sqlitePath, 'PRAGMA table_info(orders)')).map(r => r.name)
  )
  const hasProductsDim = tables.has('products_dim') && !orderCols.has('product_name')

  console.log(`Migrating ${sqlitePath} (source ${hasProductsDim ? 'v22 normalized' : 'v21 text'}) -> PostgreSQL...`)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`
      TRUNCATE TABLE
        voucher_entry_log, voucher_entries,
        membership_entry_log, membership_entries,
        kpi_targets, contact_log, onboarding_journey,
        order_items, orders, rfm_scores, customer_cltv,
        customers, products_dim, segments, upload_log,
        column_mappings, remember_tokens, users,
        app_settings, retention_lines, cs_import_log
      RESTART IDENTITY CASCADE
    `)

    // Parent tables are loaded before children so standard non-superuser roles work.

    if (hasProductsDim) {
      await copyDirect(client, sqlitePath, 'products_dim', ['id', 'name'])
    } else {
      await client.query("INSERT INTO products_dim (name) VALUES ('') ON CONFLICT DO NOTHING")
      await client.query('CREATE TEMP TABLE _pnames (name TEXT) ON COMMIT DROP')
      await streamSqliteToPg(
        client,
        sqlitePath,
        `SELECT DISTINCT product_name AS name FROM orders WHERE product_name IS NOT NULL
         UNION
         SELECT DISTINCT COALESCE(product_name, '') AS name FROM order_items`,
        `COPY _pnames (name) FROM STDIN WITH (FORMAT csv, HEADER true, NULL '${NULL_SENTINEL}')`
      )
      await client.query('INSERT INTO products_dim (name) SELECT DISTINCT name FROM _pnames WHERE name IS NOT NULL ON CONFLICT DO NOTHING')
      const { rows } = await client.query('SELECT COUNT(*) AS c FROM products_dim')
      console.log(`  ${'products_dim'.padEnd(24)} ${String(rows[0].c).padStart(9)} rows  (derived)`)
    }

    await copyDirect(client, sqlitePath, 'users', ['id', 'name', 'username', 'password_hash', 'role', 'created_at'])
    await copyDirect(client, sqlitePath, 'app_settings', ['key', 'value'])
    await copyDirect(client, sqlitePath, 'column_mappings', ['id', 'platform', 'field_name', 'column_header', 'updated_at'])
    await copyDirect(client, sqlitePath, 'upload_log', ['id', 'imported_at', 'brand', 'marketplace', 'rows_added', 'rows_skipped', 'imported_by', 'duration_ms', 'action'])
    await copyDirect(client, sqlitePath, 'segments', ['id', 'name', 'description', 'logic', 'conditions_json', 'created_by', 'created_at', 'updated_at', 'last_used_at', 'customer_count_cache', 'is_preset'])

    await copyDirect(client, sqlitePath, 'customers', [
      'id', 'username', 'recipient_name', 'phone', 'city', 'province',
      'marketplace', 'brand', 'total_orders', 'total_spend', 'last_order_date',
      'created_at', 'followup_status', 'followup_notes', 'followup_updated_by',
      'followup_updated_at', 'last_contacted', 'sales_initiative', 'last_contact_source',
    ])

    if (hasProductsDim) {
      await copyDirect(client, sqlitePath, 'orders', [
        'id', 'order_id', 'customer_id', 'order_date', 'delivered_date', 'amount', 'status',
        'product_id', 'sku', 'marketplace', 'brand', 'payment_method', 'warehouse',
        'is_repeat_ours', 'is_repeat_marketplace', 'seller_voucher',
      ])
      await copyDirect(client, sqlitePath, 'order_items', [
        'id', 'order_id', 'product_id', 'sku', 'quantity', 'estimated', 'seller_discount',
      ])
    } else {
      const t0 = performance.now()
      await client.query(`
        CREATE TEMP TABLE _orders_stage (
          id INTEGER, order_id TEXT, customer_id INTEGER, order_date TEXT, delivered_date TEXT,
          amount BIGINT, status TEXT, product_name TEXT, sku TEXT, marketplace TEXT, brand TEXT,
          payment_method TEXT, warehouse TEXT, is_repeat_ours INTEGER, is_repeat_marketplace INTEGER,
          seller_voucher BIGINT
        ) ON COMMIT DROP
      `)
      await streamSqliteToPg(
        client,
        sqlitePath,
        `SELECT id, order_id, customer_id, order_date, delivered_date, amount, status,
                product_name, sku, marketplace, brand, payment_method, warehouse,
                is_repeat_ours, is_repeat_marketplace, seller_voucher FROM orders`,
        `COPY _orders_stage FROM STDIN WITH (FORMAT csv, HEADER true, NULL '${NULL_SENTINEL}')`
      )
      await client.query(`
        INSERT INTO orders (
          id, order_id, customer_id, order_date, delivered_date, amount, status,
          product_id, sku, marketplace, brand, payment_method, warehouse,
          is_repeat_ours, is_repeat_marketplace, seller_voucher
        )
        SELECT s.id, s.order_id, s.customer_id, s.order_date, s.delivered_date, s.amount, s.status,
               p.id, s.sku, s.marketplace, s.brand, s.payment_method, s.warehouse,
               s.is_repeat_ours, s.is_repeat_marketplace, s.seller_voucher
        FROM _orders_stage s
        LEFT JOIN products_dim p ON p.name = s.product_name
      `)
      const oCount = (await client.query('SELECT COUNT(*) AS c FROM orders')).rows[0].c
      console.log(`  ${'orders'.padEnd(24)} ${String(oCount).padStart(9)} rows  (${((performance.now() - t0) / 1000).toFixed(2)}s)`)

      const t1 = performance.now()
      await client.query(`
        CREATE TEMP TABLE _items_stage (
          id INTEGER, order_id TEXT, product_name TEXT, sku TEXT,
          quantity INTEGER, estimated INTEGER, seller_discount BIGINT
        ) ON COMMIT DROP
      `)
      await streamSqliteToPg(
        client,
        sqlitePath,
        `SELECT id, order_id, COALESCE(product_name, '') AS product_name, COALESCE(sku, '') AS sku,
                quantity, estimated, seller_discount FROM order_items`,
        `COPY _items_stage FROM STDIN WITH (FORMAT csv, HEADER true, NULL '${NULL_SENTINEL}')`
      )
      await client.query(`
        INSERT INTO order_items (id, order_id, product_id, sku, quantity, estimated, seller_discount)
        SELECT s.id, s.order_id, p.id, s.sku, s.quantity, s.estimated, s.seller_discount
        FROM _items_stage s
        JOIN products_dim p ON p.name = COALESCE(s.product_name, '')
      `)
      const iCount = (await client.query('SELECT COUNT(*) AS c FROM order_items')).rows[0].c
      console.log(`  ${'order_items'.padEnd(24)} ${String(iCount).padStart(9)} rows  (${((performance.now() - t1) / 1000).toFixed(2)}s)`)
    }

    await copyDirect(client, sqlitePath, 'rfm_scores',
      ['customer_id', 'recency', 'frequency', 'monetary', 'segment', 'calculated_at'],
      `SELECT r.customer_id, r.recency, r.frequency, r.monetary, r.segment, r.calculated_at
       FROM rfm_scores r WHERE EXISTS (SELECT 1 FROM customers c WHERE c.id = r.customer_id)`
    )
    await copyDirect(client, sqlitePath, 'onboarding_journey', [
      'id', 'customer_id', 'order_id', 'is_new', 'delivered_date', 'delivered_date_estimated',
      'cp2_due_date', 'cp3_due_date',
      'cp1_status', 'cp1_contacted_at', 'cp1_notes', 'cp1_updated_by',
      'cp2_status', 'cp2_contacted_at', 'cp2_notes', 'cp2_updated_by',
      'cp3_status', 'cp3_contacted_at', 'cp3_notes', 'cp3_updated_by',
      'journey_status', 'graduated_at', 'graduated_reason', 'legacy_note', 'updated_at',
    ], `SELECT j.id,
        CASE WHEN EXISTS (SELECT 1 FROM customers c WHERE c.id = j.customer_id) THEN j.customer_id ELSE NULL END,
        CASE WHEN EXISTS (SELECT 1 FROM orders o WHERE o.order_id = j.order_id) THEN j.order_id ELSE NULL END,
        j.is_new, j.delivered_date, j.delivered_date_estimated,
        j.cp2_due_date, j.cp3_due_date,
        j.cp1_status, j.cp1_contacted_at, j.cp1_notes, j.cp1_updated_by,
        j.cp2_status, j.cp2_contacted_at, j.cp2_notes, j.cp2_updated_by,
        j.cp3_status, j.cp3_contacted_at, j.cp3_notes, j.cp3_updated_by,
        j.journey_status, j.graduated_at, j.graduated_reason, j.legacy_note, j.updated_at
        FROM onboarding_journey j`)
    await copyDirect(client, sqlitePath, 'contact_log', [
      'id', 'customer_id', 'source', 'checkpoint', 'status', 'notes', 'agent',
      'contacted_at', 'journey_id', 'is_new', 'derived', 'created_at',
    ])
    await copyDirect(client, sqlitePath, 'voucher_entries', [
      'id', 'date', 'brand', 'marketplace', 'section', 'category',
      'vouchers_claimed', 'orders', 'gmv', 'created_by', 'updated_by', 'updated_at',
    ])
    await copyDirect(client, sqlitePath, 'voucher_entry_log', [
      'id', 'entry_id', 'date', 'brand', 'marketplace', 'section', 'category',
      'vouchers_claimed', 'orders', 'gmv', 'agent', 'written_at',
    ])
    await copyDirect(client, sqlitePath, 'membership_entries', [
      'id', 'month', 'brand', 'member_base', 'buying_members', 'orders', 'gmv',
      'created_by', 'updated_by', 'updated_at',
    ])
    await copyDirect(client, sqlitePath, 'membership_entry_log', [
      'id', 'entry_id', 'month', 'brand', 'member_base', 'buying_members', 'orders', 'gmv',
      'agent', 'written_at',
    ])
    await copyDirect(client, sqlitePath, 'kpi_targets', [
      'id', 'username', 'metric', 'brand', 'marketplace', 'period_start', 'period_end',
      'target_value', 'unit', 'created_by', 'created_at',
    ])
    await copyDirect(client, sqlitePath, 'retention_lines', [
      'id', 'platform', 'brand', 'order_id', 'sku', 'order_status', 'is_cancelled',
      'created_at', 'qty', 'gmv_gross', 'total_payment', 'buyer_username', 'phone',
      'recipient', 'province', 'regency_city', 'customer_key', 'match_tier',
      'is_retention', 'source_updated_at',
    ])

    if (tables.has('customer_cltv')) {
      const cltvCols = new Set(
        (await sqliteQueryJson(sqlitePath, 'PRAGMA table_info(customer_cltv)')).map(r => r.name)
      )
      const baseCols = [
        'customer_id', 'first_order_at', 'last_order_at', 'order_count', 'purchase_count',
        'purchases_3m', 'purchases_6m', 'purchases_12m', 'cltv_3m', 'cltv_6m', 'cltv_12m',
        'cltv_to_date', 'aov', 'median_gap_days', 'expected_gap_days', 'lifespan_days',
        'days_since_last', 'status', 'as_of', 'first_order_id', 'first_order_value',
        'first_payment', 'first_province', 'first_city', 'value_rank_pct',
        'peer_median_cltv_12m', 'peer_gap', 'peer_gap_pct',
      ]
      if (cltvCols.has('first_product_id')) {
        await copyDirect(client, sqlitePath, 'customer_cltv', [...baseCols, 'first_product_id'])
      } else {
        await copyDirect(client, sqlitePath, 'customer_cltv', baseCols)
        await client.query(`
          UPDATE customer_cltv c
          SET first_product_id = o.product_id
          FROM orders o
          JOIN products_dim p ON p.id = o.product_id
          WHERE o.id = c.first_order_id AND TRIM(p.name) <> ''
        `)
        await client.query(`
          INSERT INTO app_settings (key, value) VALUES ('cltv_version', '2')
          ON CONFLICT (key) DO UPDATE SET value = '2'
        `)
      }
    }

    // Sync all SERIAL sequences to MAX(id) before inserting default Purchasing account.
    const seqTables = [
      'products_dim', 'customers', 'orders', 'order_items', 'users', 'upload_log',
      'column_mappings', 'onboarding_journey', 'voucher_entries', 'voucher_entry_log',
      'membership_entries', 'membership_entry_log', 'kpi_targets', 'contact_log',
      'retention_lines', 'cs_import_log',
    ]
    for (const t of seqTables) {
      await client.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 1), true)`)
    }

    // The desktop database keys customers by username alone. Split them per
    // (username, marketplace, brand); see server/db/brandSplit.js.
    const split = await brandSplit.migrateCustomerIdentity(client, { force: true })
    console.log('  customers split per brand:', split)

    // Ensure a default Purchasing account exists so the role can log in immediately.
    const bcrypt = require('bcryptjs')
    await client.query(
      `INSERT INTO users (name, username, password_hash, role)
       VALUES ('Purchasing', 'purchasing', $1, 'Purchasing')
       ON CONFLICT (username) DO NOTHING`,
      [bcrypt.hashSync('Purchasing1', 12)]
    )

    await client.query('COMMIT')
    console.log('Migration complete. Running ANALYZE...')
    await client.query('ANALYZE')
    console.log('Rebuilding RFM, repeat flags, retention, onboarding and CLTV...')
    await brandSplit.refreshDerived()
    console.log('Done.')
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
    await closePool()
  }
}

if (require.main === module) {
  const sqlitePath = process.argv[2] || DEFAULT_SQLITE
  migrate(sqlitePath).catch(err => {
    console.error('Migration failed:', err)
    process.exit(1)
  })
}

module.exports = { migrate, sqliteQueryJson, streamSqliteToPg, NULL_SENTINEL }
