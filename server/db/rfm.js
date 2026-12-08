const { queryRows, withTransaction } = require('./pool')
const { computeRfmScores } = require('../../src/utils/rfm')

async function recalculateAll() {
  const raw = await queryRows(`
    SELECT
      c.id AS customer_id,
      CASE WHEN c.last_order_date IS NOT NULL AND LENGTH(c.last_order_date) >= 10
           THEN (CURRENT_DATE - LEFT(c.last_order_date, 10)::date)
           ELSE 9999 END AS recency_days,
      COUNT(o.id) AS frequency,
      COALESCE(SUM(o.amount), 0) AS monetary
    FROM customers c
    JOIN orders o ON o.customer_id = c.id AND o.status = 'Selesai'
    GROUP BY c.id
  `)

  if (raw.length === 0) return { updated: 0 }

  const scores = computeRfmScores(raw)
  const BATCH = 5000

  await withTransaction(async (client) => {
    for (let i = 0; i < scores.length; i += BATCH) {
      const slice = scores.slice(i, i + BATCH)
      await client.query(
        `INSERT INTO rfm_scores (customer_id, recency, frequency, monetary, segment, calculated_at)
         SELECT x.customer_id, x.recency, x.frequency, x.monetary, x.segment,
                to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')
         FROM UNNEST($1::int[], $2::int[], $3::int[], $4::bigint[], $5::text[])
           AS x(customer_id, recency, frequency, monetary, segment)
         ON CONFLICT (customer_id) DO UPDATE SET
           recency       = EXCLUDED.recency,
           frequency     = EXCLUDED.frequency,
           monetary      = EXCLUDED.monetary,
           segment       = EXCLUDED.segment,
           calculated_at = EXCLUDED.calculated_at`,
        [
          slice.map(r => r.customer_id),
          slice.map(r => r.recency),
          slice.map(r => r.frequency),
          slice.map(r => r.monetary),
          slice.map(r => r.segment),
        ]
      )
    }
  })

  return { updated: scores.length }
}

async function getSegmentSummary(filters = {}) {
  const { brand, marketplace } = filters
  const conditions = []
  const params = []
  if (brand) { params.push(brand); conditions.push(`c.brand = $${params.length}`) }
  if (marketplace) { params.push(marketplace); conditions.push(`c.marketplace = $${params.length}`) }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''

  return queryRows(
    `SELECT
       COALESCE(r.segment, 'At-risk') AS segment,
       COUNT(*) AS count,
       COALESCE(SUM(c.total_spend), 0) AS "totalSpend"
     FROM customers c
     LEFT JOIN rfm_scores r ON r.customer_id = c.id
     ${where}
     GROUP BY COALESCE(r.segment, 'At-risk')
     ORDER BY count DESC`,
    params
  )
}

module.exports = { recalculateAll, getSegmentSummary }
