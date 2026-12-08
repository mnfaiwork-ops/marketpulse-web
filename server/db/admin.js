const { query, queryOne, withTransaction } = require('./pool')
const rfm = require('./rfm')

const MARKETPLACE_MAP = {
  Shopee:     'Shopee',
  TikTokShop: 'TikTok Shop',
}

async function deleteAllData(platform, confirmedBy) {
  const actor = await queryOne('SELECT role FROM users WHERE username = $1', [confirmedBy])
  if (!actor || actor.role !== 'Admin') {
    return { error: 'Akses ditolak. Hanya Admin yang dapat menghapus data.' }
  }

  const marketplace = MARKETPLACE_MAP[platform]
  if (!marketplace) return { error: 'Platform tidak valid.' }

  const deleted = await withTransaction(async (client) => {
    const ordersDel = await client.query('DELETE FROM orders WHERE marketplace = $1', [marketplace])
    await client.query('DELETE FROM retention_lines WHERE platform = $1', [marketplace])

    const orphanFilter = `
      SELECT id FROM customers WHERE marketplace = $1
        AND id NOT IN (SELECT DISTINCT customer_id FROM orders WHERE customer_id IS NOT NULL)
    `
    const rfmDel = await client.query(`DELETE FROM rfm_scores WHERE customer_id IN (${orphanFilter})`, [marketplace])
    const ojDel = await client.query(`DELETE FROM onboarding_journey WHERE customer_id IN (${orphanFilter})`, [marketplace])
    const custDel = await client.query(`DELETE FROM customers WHERE id IN (${orphanFilter})`, [marketplace])

    const totals = {
      orders:             ordersDel.rowCount,
      customers:          custDel.rowCount,
      rfm_scores:         rfmDel.rowCount,
      follow_up_status:   0,
      onboarding_journey: ojDel.rowCount,
    }
    const totalRows = totals.orders + totals.customers + totals.rfm_scores + totals.onboarding_journey

    await client.query(
      `INSERT INTO upload_log (imported_at, action, marketplace, rows_added, rows_skipped, imported_by, duration_ms)
       VALUES (to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'), 'DELETE_ALL', $1, $2, 0, $3, 0)`,
      [marketplace, totalRows, confirmedBy]
    )

    return totals
  })

  await query(`
    UPDATE customers SET
      total_orders    = COALESCE(s.cnt, 0),
      total_spend     = COALESCE(s.spend, 0),
      last_order_date = s.last_d
    FROM (
      SELECT customer_id, COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS spend, MAX(delivered_date) AS last_d
      FROM orders WHERE status = 'Selesai' AND customer_id IS NOT NULL
      GROUP BY customer_id
    ) s
    WHERE customers.id = s.customer_id
  `)

  try { await rfm.recalculateAll() } catch (e) { console.error('RFM recalc after delete:', e.message) }
  try { await require('./repeatRevenue').recalculateRepeatFlags() } catch (e) { console.error('Repeat-flag recalc after delete:', e.message) }
  try { await require('./retentionLedger').recalculate() } catch (e) { console.error('Retention recalc after delete:', e.message) }

  return { deleted }
}

module.exports = { deleteAllData }
