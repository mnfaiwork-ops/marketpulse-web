#!/usr/bin/env node
// Adds the history of a MarketPulse desktop database (SQLite, v21 or v22) to a
// web database that is already in use. Unlike migrate-sqlite-to-pg.js it
// deletes nothing: a row the web already has (same order_id, voucher day,
// membership month, segment id...) keeps its web version. Users are never
// copied; desktop usernames are rewritten with --agent-map.
//
//   node scripts/import-desktop-history.js <file.db> [--agent-map aeni=cs_aeni,kiki=cs_kiki] [--apply]
//
// Without --apply everything runs in one transaction that is rolled back, so
// the report shows what would change and the database stays as it was.
require('dotenv').config()
const fs = require('fs')
const { getPool, closePool } = require('../server/db/pool')
const { sqliteQueryJson, streamSqliteToPg, NULL_SENTINEL } = require('./migrate-sqlite-to-pg')
const brandSplit = require('../server/db/brandSplit')

const CP_COLS = n => [`cp${n}_status`, `cp${n}_contacted_at`, `cp${n}_notes`, `cp${n}_updated_by`]
const JOURNEY_COLS = [
  'is_new', 'delivered_date', 'delivered_date_estimated', 'cp2_due_date', 'cp3_due_date',
  ...CP_COLS(1), ...CP_COLS(2), ...CP_COLS(3),
  'journey_status', 'graduated_at', 'graduated_reason', 'legacy_note', 'updated_at',
]

function parseArgs(argv) {
  const args = { apply: false, agentMap: {} }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--apply') args.apply = true
    else if (a === '--agent-map') {
      for (const pair of (argv[++i] || '').split(',').filter(Boolean)) {
        const [src, dst] = pair.split('=').map(s => s.trim())
        if (!src || !dst) throw new Error(`--agent-map: "${pair}" is not src=dst`)
        args.agentMap[src] = dst
      }
    } else if (!args.sqlitePath) args.sqlitePath = a
    else throw new Error(`Unknown argument: ${a}`)
  }
  if (!args.sqlitePath) throw new Error('Usage: import-desktop-history.js <file.db> [--agent-map a=b,...] [--apply]')
  return args
}

async function stage(client, sqlitePath, table, ddl, select) {
  await client.query(`CREATE TEMP TABLE ${table} (${ddl}) ON COMMIT DROP`)
  const cols = ddl.split(',').map(c => c.trim().split(/\s+/)[0]).join(', ')
  await streamSqliteToPg(client, sqlitePath, select,
    `COPY ${table} (${cols}) FROM STDIN WITH (FORMAT csv, HEADER true, NULL '${NULL_SENTINEL}')`)
  const { rows } = await client.query(`SELECT COUNT(*) AS c FROM ${table}`)
  return Number(rows[0].c)
}

async function count(client, sql) {
  const { rows } = await client.query(sql)
  return Number(rows[0].c)
}

async function importHistory({ sqlitePath, apply, agentMap }) {
  if (!fs.existsSync(sqlitePath)) throw new Error(`SQLite database not found: ${sqlitePath}`)
  const tables = new Set(
    (await sqliteQueryJson(sqlitePath, "SELECT name FROM sqlite_master WHERE type='table'")).map(r => r.name)
  )
  const orderCols = new Set((await sqliteQueryJson(sqlitePath, 'PRAGMA table_info(orders)')).map(r => r.name))
  const v22 = !orderCols.has('product_name')
  const productName = alias => v22
    ? `(SELECT name FROM products_dim p WHERE p.id = ${alias}.product_id)`
    : `${alias}.product_name`

  const pool = getPool()
  const client = await pool.connect()
  const report = { mode: apply ? 'APPLY' : 'DRY RUN (rolled back)' }
  const t0 = performance.now()
  try {
    await client.query('BEGIN')
    const { rows: key } = await client.query(
      "SELECT 1 FROM pg_constraint WHERE conrelid = 'customers'::regclass AND conname = 'customers_identity_key'"
    )
    if (!key.length) throw new Error('customers_identity_key missing: run npm run db:init first (brand split).')

    report.webBefore = {
      orders: await count(client, 'SELECT COUNT(*) AS c FROM orders'),
      customers: await count(client, 'SELECT COUNT(*) AS c FROM customers'),
      contact_log: await count(client, 'SELECT COUNT(*) AS c FROM contact_log'),
      onboarding_journey: await count(client, 'SELECT COUNT(*) AS c FROM onboarding_journey'),
    }

    // 1. Desktop rows into temp tables.
    const desk = {}
    desk.customers = await stage(client, sqlitePath, '_d_customers',
      `id int, username text, recipient_name text, phone text, city text, province text,
       marketplace text, brand text, created_at text, followup_status text, followup_notes text,
       followup_updated_by text, followup_updated_at text, last_contacted text,
       sales_initiative text, last_contact_source text`,
      `SELECT id, username, recipient_name, phone, city, province, marketplace, brand, created_at,
              followup_status, followup_notes, followup_updated_by, followup_updated_at,
              last_contacted, sales_initiative, last_contact_source FROM customers`)
    desk.orders = await stage(client, sqlitePath, '_d_orders',
      `order_id text, customer_id int, order_date text, delivered_date text, amount numeric,
       status text, product_name text, sku text, marketplace text, brand text,
       payment_method text, warehouse text, seller_voucher numeric`,
      `SELECT o.order_id, o.customer_id, o.order_date, o.delivered_date, o.amount, o.status,
              ${productName('o')} AS product_name, o.sku, o.marketplace, o.brand,
              o.payment_method, o.warehouse, o.seller_voucher FROM orders o`)
    desk.order_items = await stage(client, sqlitePath, '_d_items',
      'order_id text, product_name text, sku text, quantity int, estimated int, seller_discount numeric',
      `SELECT i.order_id, COALESCE(${productName('i')}, '') AS product_name, COALESCE(i.sku, '') AS sku,
              i.quantity, i.estimated, i.seller_discount FROM order_items i`)
    desk.onboarding_journey = await stage(client, sqlitePath, '_d_journeys',
      `id int, order_id text, is_new int, delivered_date text, delivered_date_estimated int,
       cp2_due_date text, cp3_due_date text,
       cp1_status text, cp1_contacted_at text, cp1_notes text, cp1_updated_by text,
       cp2_status text, cp2_contacted_at text, cp2_notes text, cp2_updated_by text,
       cp3_status text, cp3_contacted_at text, cp3_notes text, cp3_updated_by text,
       journey_status text, graduated_at text, graduated_reason text, legacy_note text, updated_at text`,
      `SELECT id, order_id, ${JOURNEY_COLS.join(', ')} FROM onboarding_journey`)
    desk.contact_log = await stage(client, sqlitePath, '_d_contacts',
      `customer_id int, source text, checkpoint int, status text, notes text, agent text,
       contacted_at text, journey_id int, is_new int, derived int, created_at text`,
      `SELECT customer_id, source, checkpoint, status, notes, agent, contacted_at, journey_id,
              is_new, derived, created_at FROM contact_log`)
    desk.voucher_entries = await stage(client, sqlitePath, '_d_vouchers',
      `id int, date text, brand text, marketplace text, section text, category text,
       vouchers_claimed int, orders int, gmv numeric, created_by text, updated_by text, updated_at text`,
      `SELECT id, date, brand, marketplace, section, category, vouchers_claimed, orders, gmv,
              created_by, updated_by, updated_at FROM voucher_entries`)
    desk.voucher_entry_log = await stage(client, sqlitePath, '_d_voucher_log',
      `entry_id int, date text, brand text, marketplace text, section text, category text,
       vouchers_claimed int, orders int, gmv numeric, agent text, written_at text`,
      `SELECT entry_id, date, brand, marketplace, section, category, vouchers_claimed, orders, gmv,
              agent, written_at FROM voucher_entry_log`)
    desk.membership_entries = await stage(client, sqlitePath, '_d_members',
      `id int, month text, brand text, member_base int, buying_members int, orders int, gmv numeric,
       created_by text, updated_by text, updated_at text`,
      `SELECT id, month, brand, member_base, buying_members, orders, gmv, created_by, updated_by,
              updated_at FROM membership_entries`)
    desk.membership_entry_log = await stage(client, sqlitePath, '_d_member_log',
      `entry_id int, month text, brand text, member_base int, buying_members int, orders int,
       gmv numeric, agent text, written_at text`,
      `SELECT entry_id, month, brand, member_base, buying_members, orders, gmv, agent, written_at
       FROM membership_entry_log`)
    desk.kpi_targets = await stage(client, sqlitePath, '_d_kpi',
      `username text, metric text, brand text, marketplace text, period_start text, period_end text,
       target_value double precision, unit text, created_by text, created_at text`,
      `SELECT username, metric, brand, marketplace, period_start, period_end, target_value, unit,
              created_by, created_at FROM kpi_targets`)
    desk.segments = await stage(client, sqlitePath, '_d_segments',
      `id text, name text, description text, logic text, conditions_json text, created_by text,
       created_at text, updated_at text, last_used_at text, is_preset int`,
      `SELECT id, name, description, logic, conditions_json, created_by, created_at, updated_at,
              last_used_at, is_preset FROM segments`)
    desk.upload_log = await stage(client, sqlitePath, '_d_uploads',
      `imported_at text, brand text, marketplace text, rows_added int, rows_skipped int,
       imported_by text, duration_ms int, action text`,
      `SELECT imported_at, brand, marketplace, rows_added, rows_skipped, imported_by, duration_ms,
              action FROM upload_log`)
    desk.retention_lines = tables.has('retention_lines') ? await stage(client, sqlitePath, '_d_retention',
      `platform text, brand text, order_id text, sku text, order_status text, is_cancelled int,
       created_at text, qty int, gmv_gross numeric, total_payment numeric, buyer_username text,
       phone text, recipient text, province text, regency_city text, customer_key text,
       match_tier int, is_retention int, source_updated_at text`,
      `SELECT platform, brand, order_id, sku, order_status, is_cancelled, created_at, qty, gmv_gross,
              total_payment, buyer_username, phone, recipient, province, regency_city, customer_key,
              match_tier, is_retention, source_updated_at FROM retention_lines`) : 0
    desk.users = await stage(client, sqlitePath, '_d_users', 'username text', 'SELECT username FROM users')
    report.desktop = desk

    // 2. Desktop usernames to web usernames.
    await client.query('CREATE TEMP TABLE _agent (src text PRIMARY KEY, dst text) ON COMMIT DROP')
    for (const [src, dst] of Object.entries(agentMap)) {
      await client.query('INSERT INTO _agent VALUES ($1, $2)', [src, dst])
    }
    const remap = async (table, cols) => {
      for (const col of cols) {
        await client.query(`UPDATE ${table} t SET ${col} = a.dst FROM _agent a WHERE t.${col} = a.src`)
      }
    }
    await remap('_d_customers', ['followup_updated_by'])
    await remap('_d_journeys', ['cp1_updated_by', 'cp2_updated_by', 'cp3_updated_by'])
    await remap('_d_contacts', ['agent'])
    await remap('_d_vouchers', ['created_by', 'updated_by'])
    await remap('_d_voucher_log', ['agent'])
    await remap('_d_members', ['created_by', 'updated_by'])
    await remap('_d_member_log', ['agent'])
    await remap('_d_kpi', ['username', 'created_by'])
    await remap('_d_segments', ['created_by'])
    await remap('_d_uploads', ['imported_by'])
    const { rows: unknownAgents } = await client.query(`
      SELECT DISTINCT name FROM (
        SELECT agent AS name FROM _d_contacts
        UNION SELECT cp1_updated_by FROM _d_journeys
        UNION SELECT cp2_updated_by FROM _d_journeys
        UNION SELECT cp3_updated_by FROM _d_journeys
        UNION SELECT username FROM _d_kpi
      ) n
      WHERE name IS NOT NULL AND name <> '' AND NOT EXISTS (SELECT 1 FROM users u WHERE u.username = n.name)
      ORDER BY name
    `)
    report.desktopUsersNotInWeb = (await client.query(
      'SELECT username FROM _d_users d WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.username = d.username) ORDER BY 1'
    )).rows.map(r => r.username)
    report.agentNamesNotInWebUsers = unknownAgents.map(r => r.name)

    // 3. Products and the orders the web does not have yet.
    await client.query(`
      INSERT INTO products_dim (name)
      SELECT product_name FROM _d_orders WHERE product_name IS NOT NULL
      UNION SELECT product_name FROM _d_items
      ON CONFLICT DO NOTHING
    `)
    await client.query(`
      CREATE TEMP TABLE _new ON COMMIT DROP AS
      SELECT d.*, p.id AS product_id, dc.username
      FROM _d_orders d
      LEFT JOIN products_dim p ON p.name = d.product_name
      LEFT JOIN _d_customers dc ON dc.id = d.customer_id
      WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.order_id = d.order_id)
    `)
    await client.query('CREATE INDEX ON _new (order_id); ANALYZE _new')
    // Same brand correction as the split: an order of an upload made with the
    // wrong brand selected takes the brand its product belongs to.
    const relabeled = await client.query(`
      UPDATE _new n SET brand = pb.brand
      FROM (${brandSplit.PRODUCT_BRAND_SQL}) pb
      WHERE pb.product_id = n.product_id AND pb.brand IS NOT NULL
        AND n.brand IN ('Amura', 'Reglow') AND n.brand <> pb.brand
    `)

    // 4. One customer per (username, marketplace, brand). A desktop customer's
    // follow-up fields go only to the row of its own brand and marketplace.
    const newCustomers = await client.query(`
      INSERT INTO customers (
        username, recipient_name, phone, city, province, marketplace, brand, created_at,
        followup_status, followup_notes, followup_updated_by, followup_updated_at,
        last_contacted, sales_initiative, last_contact_source)
      SELECT DISTINCT ON (n.username, n.marketplace, n.brand)
        n.username, dc.recipient_name, dc.phone, dc.city, dc.province, n.marketplace, n.brand,
        COALESCE(dc.created_at, n.order_date),
        CASE WHEN own THEN COALESCE(dc.followup_status, 'Belum Di Follow Up') ELSE 'Belum Di Follow Up' END,
        CASE WHEN own THEN COALESCE(dc.followup_notes, '') ELSE '' END,
        CASE WHEN own THEN dc.followup_updated_by END,
        CASE WHEN own THEN dc.followup_updated_at END,
        CASE WHEN own THEN dc.last_contacted END,
        COALESCE(dc.sales_initiative, 'Hard Selling'),
        CASE WHEN own THEN dc.last_contact_source END
      FROM _new n
      JOIN _d_customers dc ON dc.id = n.customer_id,
      LATERAL (SELECT dc.brand IS NOT DISTINCT FROM n.brand
                  AND dc.marketplace IS NOT DISTINCT FROM n.marketplace AS own) x
      WHERE n.username IS NOT NULL
      ORDER BY n.username, n.marketplace, n.brand, own DESC
      ON CONFLICT ON CONSTRAINT customers_identity_key DO NOTHING
    `)

    // 4b. A customer the web already had keeps its web follow-up once CS has
    // touched it there. Untouched (default status, no notes, never updated),
    // it takes the desktop follow-up of the same username, marketplace, brand.
    const followupFilled = await client.query(`
      UPDATE customers c SET
        followup_status     = COALESCE(d.followup_status, 'Belum Di Follow Up'),
        followup_notes      = COALESCE(d.followup_notes, ''),
        followup_updated_by = d.followup_updated_by,
        followup_updated_at = d.followup_updated_at,
        last_contacted      = COALESCE(c.last_contacted, d.last_contacted),
        last_contact_source = COALESCE(c.last_contact_source, d.last_contact_source)
      FROM (
        SELECT DISTINCT ON (username, marketplace, brand) *
        FROM _d_customers
        WHERE username IS NOT NULL
          AND (COALESCE(followup_status, 'Belum Di Follow Up') <> 'Belum Di Follow Up'
               OR COALESCE(followup_notes, '') <> '')
        ORDER BY username, marketplace, brand, followup_updated_at DESC NULLS LAST
      ) d
      WHERE c.username = d.username
        AND c.marketplace IS NOT DISTINCT FROM d.marketplace
        AND c.brand IS NOT DISTINCT FROM d.brand
        AND COALESCE(c.followup_status, 'Belum Di Follow Up') = 'Belum Di Follow Up'
        AND COALESCE(c.followup_notes, '') = ''
        AND c.followup_updated_at IS NULL
    `)

    // 5. Orders and their items.
    const newOrders = await client.query(`
      INSERT INTO orders (order_id, customer_id, order_date, delivered_date, amount, status,
        product_id, sku, marketplace, brand, payment_method, warehouse, seller_voucher)
      SELECT n.order_id, c.id, n.order_date, n.delivered_date, n.amount, n.status, n.product_id,
             n.sku, n.marketplace, n.brand, n.payment_method, n.warehouse, n.seller_voucher
      FROM _new n
      LEFT JOIN customers c ON c.username = n.username
        AND c.marketplace IS NOT DISTINCT FROM n.marketplace AND c.brand IS NOT DISTINCT FROM n.brand
    `)
    const newItems = await client.query(`
      INSERT INTO order_items (order_id, product_id, sku, quantity, estimated, seller_discount)
      SELECT i.order_id, p.id, i.sku, i.quantity, i.estimated, i.seller_discount
      FROM _d_items i
      JOIN _new n ON n.order_id = i.order_id
      JOIN products_dim p ON p.name = i.product_name
      ON CONFLICT DO NOTHING
    `)

    // 6. Onboarding. A journey the web already has for the same order keeps
    // its web values; a checkpoint still Pending there takes the desktop one.
    let cpMerged = 0
    for (const n of [1, 2, 3]) {
      const [st, at, notes, by] = CP_COLS(n)
      const r = await client.query(`
        UPDATE onboarding_journey w
           SET ${st} = d.${st}, ${at} = d.${at}, ${notes} = d.${notes}, ${by} = d.${by}
          FROM _d_journeys d
         WHERE w.order_id = d.order_id
           AND COALESCE(w.${st}, 'Pending') = 'Pending'
           AND COALESCE(d.${st}, 'Pending') <> 'Pending'
      `)
      cpMerged += r.rowCount
    }
    const newJourneys = await client.query(`
      INSERT INTO onboarding_journey (customer_id, order_id, ${JOURNEY_COLS.join(', ')})
      SELECT o.customer_id, d.order_id, ${JOURNEY_COLS.map(c => `d.${c}`).join(', ')}
      FROM _d_journeys d
      JOIN orders o ON o.order_id = d.order_id
      WHERE NOT EXISTS (SELECT 1 FROM onboarding_journey w WHERE w.order_id = d.order_id)
    `)
    // A customer keeps one Active journey: the one of the latest order.
    const superseded = await client.query(`
      UPDATE onboarding_journey j
         SET journey_status = 'Graduated',
             graduated_at = to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
             graduated_reason = 'superseded_by_new_order'
        FROM (
          SELECT j2.id, ROW_NUMBER() OVER (
            PARTITION BY j2.customer_id
            ORDER BY COALESCE(o.delivered_date, o.order_date) DESC NULLS LAST, j2.id DESC) AS rn
          FROM onboarding_journey j2
          JOIN orders o ON o.order_id = j2.order_id
          WHERE j2.journey_status = 'Active' AND j2.customer_id IS NOT NULL
            AND j2.customer_id IN (
              SELECT customer_id FROM onboarding_journey
              WHERE journey_status = 'Active' AND customer_id IS NOT NULL
              GROUP BY customer_id HAVING COUNT(*) > 1)
        ) r
       WHERE j.id = r.id AND r.rn > 1
    `)

    // 7. Contact log. The customer is the one of the journey when there is
    // one, else the desktop customer's own brand and marketplace.
    await client.query(`
      CREATE TEMP TABLE _contacts ON COMMIT DROP AS
      SELECT COALESCE(w.customer_id, c.id) AS customer_id, w.id AS journey_id, d.*
      FROM (SELECT d.source, d.checkpoint, d.status, d.notes, d.agent, d.contacted_at,
                   d.is_new, d.derived, d.created_at, d.customer_id AS d_customer, d.journey_id AS d_journey
            FROM _d_contacts d) d
      LEFT JOIN _d_journeys dj ON dj.id = d.d_journey
      LEFT JOIN onboarding_journey w ON w.order_id = dj.order_id
      LEFT JOIN _d_customers dc ON dc.id = d.d_customer
      LEFT JOIN customers c ON c.username = dc.username
        AND c.marketplace IS NOT DISTINCT FROM dc.marketplace AND c.brand IS NOT DISTINCT FROM dc.brand
    `)
    const contactsNoCustomer = await count(client, 'SELECT COUNT(*) AS c FROM _contacts WHERE customer_id IS NULL')
    const newContacts = await client.query(`
      INSERT INTO contact_log (customer_id, source, checkpoint, status, notes, agent, contacted_at,
        journey_id, is_new, derived, created_at)
      SELECT x.customer_id, x.source, x.checkpoint, x.status, x.notes, x.agent, x.contacted_at,
             x.journey_id, x.is_new, COALESCE(x.derived, 0), COALESCE(x.created_at, x.contacted_at)
      FROM _contacts x
      WHERE x.customer_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM contact_log l
          WHERE l.customer_id = x.customer_id AND l.contacted_at = x.contacted_at
            AND l.source = x.source AND l.checkpoint IS NOT DISTINCT FROM x.checkpoint
            AND l.agent IS NOT DISTINCT FROM x.agent)
    `)
    await client.query(`
      UPDATE customers c SET last_contacted = m.contacted_at, last_contact_source = m.source
      FROM (
        SELECT DISTINCT ON (customer_id) customer_id, contacted_at, source
        FROM _contacts WHERE customer_id IS NOT NULL
        ORDER BY customer_id, contacted_at DESC
      ) m
      WHERE c.id = m.customer_id AND m.contacted_at > COALESCE(c.last_contacted, '')
    `)

    // 8. Daily entries, targets, segments, upload history.
    await client.query(`
      CREATE TEMP TABLE _vnew ON COMMIT DROP AS
      SELECT * FROM _d_vouchers d WHERE NOT EXISTS (
        SELECT 1 FROM voucher_entries v WHERE v.date = d.date AND v.brand = d.brand
          AND v.marketplace = d.marketplace AND v.section = d.section AND v.category = d.category)
    `)
    const newVouchers = await client.query(`
      INSERT INTO voucher_entries (date, brand, marketplace, section, category, vouchers_claimed,
        orders, gmv, created_by, updated_by, updated_at)
      SELECT date, brand, marketplace, section, category, vouchers_claimed, orders, gmv,
             created_by, updated_by, updated_at FROM _vnew
      ON CONFLICT DO NOTHING
    `)
    await client.query(`
      INSERT INTO voucher_entry_log (entry_id, date, brand, marketplace, section, category,
        vouchers_claimed, orders, gmv, agent, written_at)
      SELECT v.id, l.date, l.brand, l.marketplace, l.section, l.category, l.vouchers_claimed,
             l.orders, l.gmv, l.agent, l.written_at
      FROM _d_voucher_log l
      JOIN _vnew n ON n.id = l.entry_id
      JOIN voucher_entries v ON v.date = n.date AND v.brand = n.brand AND v.marketplace = n.marketplace
        AND v.section = n.section AND v.category = n.category
    `)
    await client.query(`
      CREATE TEMP TABLE _mnew ON COMMIT DROP AS
      SELECT * FROM _d_members d WHERE NOT EXISTS (
        SELECT 1 FROM membership_entries m WHERE m.month = d.month AND m.brand = d.brand)
    `)
    const newMembers = await client.query(`
      INSERT INTO membership_entries (month, brand, member_base, buying_members, orders, gmv,
        created_by, updated_by, updated_at)
      SELECT month, brand, member_base, buying_members, orders, gmv, created_by, updated_by, updated_at
      FROM _mnew ON CONFLICT DO NOTHING
    `)
    await client.query(`
      INSERT INTO membership_entry_log (entry_id, month, brand, member_base, buying_members, orders,
        gmv, agent, written_at)
      SELECT m.id, l.month, l.brand, l.member_base, l.buying_members, l.orders, l.gmv, l.agent, l.written_at
      FROM _d_member_log l
      JOIN _mnew n ON n.id = l.entry_id
      JOIN membership_entries m ON m.month = n.month AND m.brand = n.brand
    `)
    const newKpi = await client.query(`
      INSERT INTO kpi_targets (username, metric, brand, marketplace, period_start, period_end,
        target_value, unit, created_by, created_at)
      SELECT d.username, d.metric, d.brand, d.marketplace, d.period_start, d.period_end,
             d.target_value, d.unit, d.created_by, d.created_at
      FROM _d_kpi d
      WHERE NOT EXISTS (
        SELECT 1 FROM kpi_targets k WHERE k.username = d.username AND k.metric = d.metric
          AND k.brand IS NOT DISTINCT FROM d.brand AND k.marketplace IS NOT DISTINCT FROM d.marketplace
          AND k.period_start = d.period_start AND k.period_end = d.period_end)
    `)
    const newSegments = await client.query(`
      INSERT INTO segments (id, name, description, logic, conditions_json, created_by, created_at,
        updated_at, last_used_at, is_preset)
      SELECT id, name, description, logic, conditions_json, created_by, created_at, updated_at,
             last_used_at, is_preset FROM _d_segments
      ON CONFLICT (id) DO NOTHING
    `)
    const newUploads = await client.query(`
      INSERT INTO upload_log (imported_at, brand, marketplace, rows_added, rows_skipped, imported_by,
        duration_ms, action)
      SELECT d.imported_at, d.brand, d.marketplace, d.rows_added, d.rows_skipped, d.imported_by,
             d.duration_ms, d.action
      FROM _d_uploads d
      WHERE NOT EXISTS (
        SELECT 1 FROM upload_log u WHERE u.imported_at IS NOT DISTINCT FROM d.imported_at
          AND u.brand IS NOT DISTINCT FROM d.brand AND u.marketplace IS NOT DISTINCT FROM d.marketplace
          AND u.imported_by IS NOT DISTINCT FROM d.imported_by AND u.action IS NOT DISTINCT FROM d.action)
    `)
    let newRetention = { rowCount: 0 }
    if (desk.retention_lines) {
      newRetention = await client.query(`
        INSERT INTO retention_lines (platform, brand, order_id, sku, order_status, is_cancelled,
          created_at, qty, gmv_gross, total_payment, buyer_username, phone, recipient, province,
          regency_city, customer_key, match_tier, is_retention, source_updated_at)
        SELECT platform, brand, order_id, sku, order_status, is_cancelled, created_at, qty, gmv_gross,
               total_payment, buyer_username, phone, recipient, province, regency_city, customer_key,
               match_tier, is_retention, source_updated_at FROM _d_retention
        ON CONFLICT DO NOTHING
      `)
    }

    // 9. Totals of every customer that received orders.
    await client.query(`
      UPDATE customers c SET
        total_orders    = s.total_orders,
        total_spend     = s.total_spend,
        last_order_date = s.last_order_date
      FROM (
        SELECT o.customer_id AS id,
          COUNT(*) FILTER (WHERE o.status = 'Selesai') AS total_orders,
          COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'Selesai'), 0) AS total_spend,
          MAX(o.delivered_date) FILTER (WHERE o.status = 'Selesai') AS last_order_date
        FROM orders o
        WHERE o.customer_id IN (
          SELECT DISTINCT o2.customer_id FROM orders o2 JOIN _new n ON n.order_id = o2.order_id)
        GROUP BY o.customer_id
      ) s
      WHERE c.id = s.id
    `)

    report.added = {
      ordersAlreadyInWeb: desk.orders - newOrders.rowCount,
      ordersRelabeled: relabeled.rowCount,
      customers: newCustomers.rowCount,
      followupFilledOnWebCustomers: followupFilled.rowCount,
      orders: newOrders.rowCount,
      order_items: newItems.rowCount,
      journeys: newJourneys.rowCount,
      journeysWithoutOrderSkipped: await count(client,
        'SELECT COUNT(*) AS c FROM _d_journeys d WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.order_id = d.order_id)'),
      checkpointsMergedIntoWebJourneys: cpMerged,
      journeysSuperseded: superseded.rowCount,
      contact_log: newContacts.rowCount,
      contactsAlreadyInWeb: desk.contact_log - newContacts.rowCount - contactsNoCustomer,
      contactsWithoutCustomerSkipped: contactsNoCustomer,
      voucher_entries: newVouchers.rowCount,
      membership_entries: newMembers.rowCount,
      kpi_targets: newKpi.rowCount,
      segments: newSegments.rowCount,
      upload_log: newUploads.rowCount,
      retention_lines: newRetention.rowCount,
    }
    report.webAfter = {
      orders: await count(client, 'SELECT COUNT(*) AS c FROM orders'),
      customers: await count(client, 'SELECT COUNT(*) AS c FROM customers'),
      contact_log: await count(client, 'SELECT COUNT(*) AS c FROM contact_log'),
      onboarding_journey: await count(client, 'SELECT COUNT(*) AS c FROM onboarding_journey'),
      multiActiveCustomers: await count(client, `SELECT COUNT(*) AS c FROM (
        SELECT customer_id FROM onboarding_journey WHERE journey_status = 'Active' AND customer_id IS NOT NULL
        GROUP BY customer_id HAVING COUNT(*) > 1) x`),
      orderCustomerMismatch: await count(client, `SELECT COUNT(*) AS c FROM orders o JOIN customers c ON c.id = o.customer_id
        WHERE c.brand IS DISTINCT FROM o.brand OR c.marketplace IS DISTINCT FROM o.marketplace`),
    }

    await client.query(apply ? 'COMMIT' : 'ROLLBACK')
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }

  report.seconds = Number(((performance.now() - t0) / 1000).toFixed(1))
  console.log(JSON.stringify(report, null, 2))
  if (apply) {
    console.log('Committed. Running ANALYZE and rebuilding RFM, repeat flags, retention, onboarding, CLTV...')
    await pool.query('ANALYZE')
    await brandSplit.refreshDerived()
    console.log('Done.')
  } else {
    console.log('Dry run: nothing was written. Add --apply to import.')
  }
  return report
}

if (require.main === module) {
  let args
  try { args = parseArgs(process.argv.slice(2)) } catch (e) { console.error(e.message); process.exit(2) }
  importHistory(args)
    .then(() => closePool())
    .catch(async err => {
      console.error('Import failed:', err.message)
      await closePool().catch(() => {})
      process.exit(1)
    })
}

module.exports = { importHistory }
