// Marketplace exports sometimes leave the buyer username blank (about 2-4% of
// TikTok Shop rows in 2025), and every phone number in them is masked. The
// upload used to upsert all of those rows onto one customer with
// username = '', so thousands of different buyers became a single customer
// on every machine, and the CS import could not map that customer at all.
//
// Such an order gets a customer of its own, keyed '~anon:<order_id>'. The
// order_id is the one identifier that is the same on every machine, so the
// key survives the CS export and import; customers.id would not.
const ANON_PREFIX = '~anon:'

function anonUsername(orderId) {
  return ANON_PREFIX + String(orderId).trim().toLowerCase()
}

// Moves every order that sits on a blank-username customer, or on no customer
// at all, onto its own '~anon:' customer, and carries the journeys and
// contact_log rows along through the order_id. The blank customer row stays:
// its follow-up history cannot be pinned to any one of the orders. Running it
// again finds nothing to move.
function splitBlankCustomers(db) {
  const run = db.transaction(() => {
    db.exec(`
      DROP TABLE IF EXISTS temp.anon_blank;
      CREATE TEMP TABLE anon_blank AS
        SELECT id FROM customers WHERE TRIM(COALESCE(username, '')) = '';

      DROP TABLE IF EXISTS temp.anon_split;
      CREATE TEMP TABLE anon_split AS
        SELECT o.order_id, o.brand, o.marketplace
        FROM orders o
        WHERE o.order_id IS NOT NULL AND o.order_id != ''
          AND (o.customer_id IS NULL
               OR o.customer_id IN (SELECT id FROM anon_blank)
               OR NOT EXISTS (SELECT 1 FROM customers c WHERE c.id = o.customer_id));
    `)
    const moved = db.prepare('SELECT COUNT(*) c FROM anon_split').get().c
    if (moved === 0) return { orders_moved: 0, customers_new: 0 }

    const before = db.prepare('SELECT COUNT(*) c FROM customers').get().c
    db.exec(`
      INSERT INTO customers (username, marketplace, brand)
        SELECT '${ANON_PREFIX}' || lower(trim(order_id)), marketplace, brand FROM anon_split WHERE 1
        ON CONFLICT(username) DO NOTHING;

      -- The repeat flags were computed with all these orders on one customer.
      -- NULL marks them stale, and repeatRevenue recomputes on the next read.
      UPDATE orders
         SET customer_id = (SELECT c.id FROM customers c
                             WHERE c.username = '${ANON_PREFIX}' || lower(trim(orders.order_id))),
             is_repeat_ours = NULL, is_repeat_marketplace = NULL
       WHERE order_id IN (SELECT order_id FROM anon_split);

      UPDATE onboarding_journey
         SET customer_id = (SELECT o.customer_id FROM orders o WHERE o.order_id = onboarding_journey.order_id)
       WHERE (customer_id IS NULL OR customer_id IN (SELECT id FROM anon_blank))
         AND order_id IN (SELECT order_id FROM anon_split);

      UPDATE contact_log
         SET customer_id = (SELECT j.customer_id FROM onboarding_journey j WHERE j.id = contact_log.journey_id)
       WHERE customer_id IN (SELECT id FROM anon_blank)
         AND journey_id IN (SELECT j.id FROM onboarding_journey j
                             WHERE j.order_id IN (SELECT order_id FROM anon_split));

      UPDATE customers SET
        total_orders    = (SELECT COUNT(*) FROM orders WHERE customer_id = customers.id AND status = 'Selesai'),
        total_spend     = (SELECT COALESCE(SUM(amount), 0) FROM orders WHERE customer_id = customers.id AND status = 'Selesai'),
        last_order_date = (SELECT MAX(delivered_date) FROM orders WHERE customer_id = customers.id AND status = 'Selesai')
       WHERE id IN (SELECT id FROM anon_blank)
          OR username IN (SELECT '${ANON_PREFIX}' || lower(trim(order_id)) FROM anon_split);
    `)
    const customersNew = db.prepare('SELECT COUNT(*) c FROM customers').get().c - before
    return { orders_moved: moved, customers_new: customersNew }
  })
  return run()
}

module.exports = { ANON_PREFIX, anonUsername, splitBlankCustomers }
