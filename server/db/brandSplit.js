// server/db/brandSplit.js
//
// A customer is one buyer of one brand on one marketplace:
// UNIQUE (username, marketplace, brand). Until December 2026 the key was the
// username alone, and customers.brand / customers.marketplace kept the values
// of the first upload that created the row. A buyer of both Amura and Reglow
// was then one customer: the Follow Up, Onboarding, RFM, KPI and report
// screens filter on c.brand, so the buyer's Reglow orders showed under Amura
// (or the other way round), and an order of one brand superseded the active
// onboarding journey of the other.
//
// migrateCustomerIdentity() moves an existing database to the new key once:
//   1. relabels orders whose product belongs to the other brand (an upload
//      made with the wrong brand selected, 10-12 June 2026),
//   2. gives every (brand, marketplace) a customer's orders span a customer row
//      of its own and moves the orders, journeys and contact_log rows there,
//   3. reactivates a journey that only lost its Active status to an order of
//      the other brand,
//   4. recomputes the customer totals and drops the stale RFM and CLTV rows.
// It runs inside the caller's transaction. refreshDerived() then rebuilds RFM,
// repeat flags, onboarding enrolment and CLTV, which need their own
// transactions.

const OLD_KEY = 'customers_username_key'
const NEW_KEY = 'customers_identity_key'

const BRAND_TOKENS = { Amura: /\bamura\b/i, Reglow: /\breglow\b/i }

// Brand named in a product title, or null when it names none or both.
function brandFromProductName(name) {
  const hits = Object.keys(BRAND_TOKENS).filter(b => BRAND_TOKENS[b].test(name || ''))
  return hits.length === 1 ? hits[0] : null
}

// Counts the rows of an upload per brand named in their product titles.
// Rejects the upload when the rows that name a brand mostly name another
// brand than the one selected.
function checkUploadBrand(rows, brand) {
  const counts = {}
  for (const row of rows) {
    const b = brandFromProductName(row.product_name)
    if (b) counts[b] = (counts[b] || 0) + 1
  }
  const own = counts[brand] || 0
  const others = Object.entries(counts).filter(([b]) => b !== brand)
  const otherTotal = others.reduce((s, [, n]) => s + n, 0)
  const detected = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null
  if (otherTotal > 0 && otherTotal >= own) {
    const [otherBrand, otherCount] = others.sort((a, b) => b[1] - a[1])[0]
    return {
      ok: false,
      detected,
      counts,
      error: `File ini berisi produk ${otherBrand} (${otherCount} dari ${rows.length} baris), ` +
        `tapi brand yang dipilih ${brand}. Pilih brand ${otherBrand} lalu upload ulang.`,
    }
  }
  return { ok: true, detected, counts }
}

// The brand a product belongs to: the one its title names, else the brand of
// at least 95% of its orders (20 orders or more).
const PRODUCT_BRAND_SQL = `
  SELECT p.id AS product_id,
    CASE
      WHEN p.name ~* '\\mamura\\M' AND p.name !~* '\\mreglow\\M' THEN 'Amura'
      WHEN p.name ~* '\\mreglow\\M' AND p.name !~* '\\mamura\\M' THEN 'Reglow'
      WHEN s.n >= 20 AND s.amura >= 0.95 * s.n THEN 'Amura'
      WHEN s.n >= 20 AND s.reglow >= 0.95 * s.n THEN 'Reglow'
    END AS brand
  FROM products_dim p
  LEFT JOIN (
    SELECT product_id, COUNT(*) AS n,
      COUNT(*) FILTER (WHERE brand = 'Amura') AS amura,
      COUNT(*) FILTER (WHERE brand = 'Reglow') AS reglow
    FROM orders GROUP BY product_id
  ) s ON s.product_id = p.id
`

async function relabelMisbrandedOrders(client) {
  await client.query(`
    CREATE TEMP TABLE _relabel ON COMMIT DROP AS
    SELECT o.order_id, pb.brand
    FROM orders o
    JOIN (${PRODUCT_BRAND_SQL}) pb ON pb.product_id = o.product_id
    WHERE pb.brand IS NOT NULL AND o.brand IN ('Amura', 'Reglow') AND o.brand <> pb.brand
  `)
  const { rowCount } = await client.query(`
    UPDATE orders o SET brand = r.brand FROM _relabel r WHERE o.order_id = r.order_id
  `)
  await client.query(`
    UPDATE retention_lines l SET brand = r.brand FROM _relabel r
    WHERE l.order_id = r.order_id AND l.brand <> r.brand
  `)
  return rowCount
}

async function splitCustomers(client) {
  await client.query(`
    CREATE TEMP TABLE _combo ON COMMIT DROP AS
    SELECT customer_id, brand, marketplace, MIN(id) AS first_id
    FROM orders WHERE customer_id IS NOT NULL
    GROUP BY customer_id, brand, marketplace
  `)
  await client.query('ANALYZE _combo')

  // A customer none of whose orders matches its own brand and marketplace
  // takes those of its first order.
  const rehomed = await client.query(`
    UPDATE customers c SET brand = h.brand, marketplace = h.marketplace
    FROM (
      SELECT DISTINCT ON (customer_id) customer_id, brand, marketplace
      FROM _combo ORDER BY customer_id, first_id
    ) h
    WHERE c.id = h.customer_id
      AND NOT EXISTS (
        SELECT 1 FROM _combo x WHERE x.customer_id = c.id
          AND x.brand IS NOT DISTINCT FROM c.brand
          AND x.marketplace IS NOT DISTINCT FROM c.marketplace)
  `)

  await client.query(`
    CREATE TEMP TABLE _split ON COMMIT DROP AS
    SELECT x.customer_id AS old_id, x.brand, x.marketplace, NULL::int AS new_id
    FROM _combo x JOIN customers c ON c.id = x.customer_id
    WHERE NOT (x.brand IS NOT DISTINCT FROM c.brand AND x.marketplace IS NOT DISTINCT FROM c.marketplace)
  `)
  await client.query(`
    INSERT INTO customers (username, recipient_name, phone, city, province, marketplace, brand, created_at)
    SELECT c.username, c.recipient_name, c.phone, c.city, c.province, s.marketplace, s.brand, c.created_at
    FROM _split s JOIN customers c ON c.id = s.old_id
  `)
  await client.query(`
    UPDATE _split s SET new_id = n.id
    FROM customers c, customers n
    WHERE c.id = s.old_id AND n.username = c.username
      AND n.brand IS NOT DISTINCT FROM s.brand AND n.marketplace IS NOT DISTINCT FROM s.marketplace
  `)
  await client.query(`
    CREATE TEMP TABLE _affected ON COMMIT DROP AS
    SELECT old_id AS id FROM _split UNION SELECT new_id FROM _split
  `)
  await client.query('ANALYZE _split; ANALYZE _affected')

  const movedOrders = await client.query(`
    UPDATE orders o SET customer_id = s.new_id
    FROM _split s
    WHERE o.customer_id = s.old_id
      AND o.brand IS NOT DISTINCT FROM s.brand AND o.marketplace IS NOT DISTINCT FROM s.marketplace
  `)
  // Repeat flags were computed with both brands on one customer.
  await client.query(`
    UPDATE orders SET is_repeat_ours = NULL, is_repeat_marketplace = NULL
    WHERE customer_id IN (SELECT id FROM _affected)
  `)

  const movedJourneys = await client.query(`
    UPDATE onboarding_journey j SET customer_id = o.customer_id
    FROM orders o
    WHERE o.order_id = j.order_id
      AND j.customer_id IN (SELECT old_id FROM _split)
      AND j.customer_id IS DISTINCT FROM o.customer_id
  `)
  const movedContacts = await client.query(`
    UPDATE contact_log l SET customer_id = j.customer_id
    FROM onboarding_journey j
    WHERE j.id = l.journey_id AND l.customer_id <> j.customer_id
      AND l.customer_id IN (SELECT old_id FROM _split)
  `)

  // The customer's latest journey lost Active only to an order now on another
  // customer: had the brands been apart, it would still be Active.
  const reactivated = await client.query(`
    UPDATE onboarding_journey j
       SET journey_status = 'Active', graduated_at = NULL, graduated_reason = NULL
      FROM (
        SELECT MAX(j2.id) AS id FROM onboarding_journey j2
        JOIN _affected a ON a.id = j2.customer_id
        GROUP BY j2.customer_id
      ) latest
     WHERE j.id = latest.id
       AND j.journey_status = 'Graduated'
       AND j.graduated_reason = 'superseded_by_new_order'
  `)

  await client.query(`
    UPDATE customers c SET
      total_orders    = COALESCE(s.total_orders, 0),
      total_spend     = COALESCE(s.total_spend, 0),
      last_order_date = s.last_order_date
    FROM (
      SELECT a.id,
        COUNT(o.id) FILTER (WHERE o.status = 'Selesai') AS total_orders,
        COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'Selesai'), 0) AS total_spend,
        MAX(o.delivered_date) FILTER (WHERE o.status = 'Selesai') AS last_order_date
      FROM _affected a LEFT JOIN orders o ON o.customer_id = a.id
      GROUP BY a.id
    ) s
    WHERE c.id = s.id
  `)
  await client.query('DELETE FROM rfm_scores WHERE customer_id IN (SELECT id FROM _affected)')
  await client.query('DELETE FROM customer_cltv WHERE customer_id IN (SELECT id FROM _affected)')

  const { rows } = await client.query('SELECT COUNT(DISTINCT old_id) AS customers, COUNT(*) AS rows FROM _split')
  return {
    customersRehomed: rehomed.rowCount,
    customersSplit: Number(rows[0].customers),
    customersCreated: Number(rows[0].rows),
    ordersMoved: movedOrders.rowCount,
    journeysMoved: movedJourneys.rowCount,
    contactsMoved: movedContacts.rowCount,
    journeysReactivated: reactivated.rowCount,
  }
}

async function constraintExists(client, name) {
  const { rows } = await client.query(
    "SELECT 1 FROM pg_constraint WHERE conrelid = 'customers'::regclass AND conname = $1", [name]
  )
  return rows.length > 0
}

// Returns the migration report, or null when the database already uses the
// new key. A new database only gets the constraint. force runs the split even
// then: scripts/migrate-sqlite-to-pg.js loads customers keyed by username into
// tables that may already carry the new key.
async function migrateCustomerIdentity(client, { force = false } = {}) {
  const hasOld = await constraintExists(client, OLD_KEY)
  let hasNew = await constraintExists(client, NEW_KEY)
  if (!hasOld && hasNew && !force) return null

  let report = null
  if (hasOld || force) {
    if (hasOld) await client.query(`ALTER TABLE customers DROP CONSTRAINT ${OLD_KEY}`)
    if (hasNew) {
      await client.query(`ALTER TABLE customers DROP CONSTRAINT ${NEW_KEY}`)
      hasNew = false
    }
    const ordersRelabeled = await relabelMisbrandedOrders(client)
    report = { ordersRelabeled, ...(await splitCustomers(client)) }
  }
  if (!hasNew) {
    await client.query(`
      ALTER TABLE customers ADD CONSTRAINT ${NEW_KEY}
        UNIQUE NULLS NOT DISTINCT (username, marketplace, brand)
    `)
  }
  return report
}

// Rebuilds the data derived from customer ids. Each step logs and carries on,
// as after an upload.
async function refreshDerived() {
  const rfm = require('./rfm')
  const repeatRevenue = require('./repeatRevenue')
  const retentionLedger = require('./retentionLedger')
  const onboarding = require('./onboarding')
  const cltvEngine = require('./cltvEngine')
  const steps = [
    ['RFM', () => rfm.recalculateAll()],
    ['repeat flags', () => repeatRevenue.recalculateRepeatFlags()],
    ['retention ledger', () => retentionLedger.recalculate()],
    ['onboarding enrolment', () => onboarding.enrollCustomers()],
    ['CLTV', () => cltvEngine.refreshCltvSafely()],
  ]
  for (const [label, fn] of steps) {
    try { await fn() } catch (e) { console.error(`${label} after customer split:`, e.message) }
  }
}

module.exports = {
  PRODUCT_BRAND_SQL,
  brandFromProductName,
  checkUploadBrand,
  migrateCustomerIdentity,
  refreshDerived,
}
