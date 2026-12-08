// Query CLTV yang membaca tabel turunan customer_cltv (PostgreSQL async).
// Port dari marketpulse/db/cltvQueries.js.
const { queryRows, queryOne } = require('./pool')
const { VALID_ORDER_SCOPE, MIN_REPEAT_GAP_DAYS } = require('./cltvSql')
const { getCltvAsOf } = require('./cltvEngine')

// Bulan cohort dapat nilai window hanya bila SETIAP customer di dalamnya matang
// untuk window itu (COUNT(col) = COUNT(*)): bulan setengah matang akan menunjukkan
// rata-rata yang keliru rendah.
const COHORT_TREND_SQL = `
  SELECT substr(first_order_at, 1, 7) AS month, COUNT(*) AS customers,
    CASE WHEN COUNT(cltv_3m) = COUNT(*) THEN AVG(cltv_3m) END AS cltv_3m,
    CASE WHEN COUNT(cltv_6m) = COUNT(*) THEN AVG(cltv_6m) END AS cltv_6m,
    CASE WHEN COUNT(cltv_12m) = COUNT(*) THEN AVG(cltv_12m) END AS cltv_12m,
    CASE WHEN COUNT(cltv_12m) = COUNT(*) THEN SUM(purchases_12m) * 1.0 / COUNT(*) END AS freq_12m,
    CASE WHEN COUNT(cltv_12m) = COUNT(*) THEN SUM(cltv_12m) / NULLIF(SUM(purchases_12m), 0) END AS aov_12m,
    CASE WHEN COUNT(cltv_3m) = COUNT(*) THEN AVG(CASE WHEN purchases_3m >= 2 THEN 1.0 ELSE 0.0 END) END AS repeat_3m
  FROM customer_cltv
  GROUP BY month
  ORDER BY month`

const STATUS_COUNTS_SQL = `
  SELECT status, COUNT(*) AS n FROM customer_cltv GROUP BY status`

const CONCENTRATION_SQL = `
  WITH r AS (
    SELECT cltv_to_date AS v,
      ROW_NUMBER() OVER (ORDER BY cltv_to_date DESC, customer_id) AS rn,
      COUNT(*) OVER () AS n,
      SUM(cltv_to_date) OVER () AS total
    FROM customer_cltv
  )
  SELECT
    SUM(CASE WHEN rn <= (n + 9) / 10 THEN v ELSE 0 END) / NULLIF(MAX(total), 0) AS top10,
    SUM(CASE WHEN rn <= (n + 4) / 5 THEN v ELSE 0 END) / NULLIF(MAX(total), 0) AS top20,
    SUM(CASE WHEN rn <= (n + 1) / 2 THEN v ELSE 0 END) / NULLIF(MAX(total), 0) AS top50
  FROM r`

const SIMULATOR_INPUTS_SQL = `
  SELECT COUNT(*) AS n,
    AVG(CASE WHEN purchases_12m >= 2 THEN 1.0 ELSE 0.0 END) AS p2,
    AVG(CASE WHEN purchases_12m = 1 THEN cltv_12m END) AS v1,
    AVG(CASE WHEN purchases_12m >= 2 THEN cltv_12m END) AS v2,
    AVG(CASE WHEN purchases_12m >= 2 THEN purchases_12m END) AS "repeatPurchases",
    SUM(CASE WHEN purchases_12m >= 2 THEN cltv_12m END)
      / NULLIF(SUM(CASE WHEN purchases_12m >= 2 THEN purchases_12m END), 0) AS "repeatAov",
    AVG(CASE WHEN purchases_12m >= 2 THEN median_gap_days END) AS "gapDays"
  FROM customer_cltv
  WHERE cltv_12m IS NOT NULL
    AND substr(first_order_at, 1, 7) BETWEEN $1 AND $2`

// Bulan k = hari (30.4375 * (k - 1), 30.4375 * k] setelah pembelian pertama.
// Baris 0 adalah ukuran cohort. Memakai aturan pembelian yang sama dengan
// customer_cltv (>= MIN_REPEAT_GAP_DAYS setelah yang pertama).
const SURVIVAL_SQL = `
  WITH cohort AS (
    SELECT customer_id, first_order_at FROM customer_cltv
    WHERE cltv_12m IS NOT NULL AND substr(first_order_at, 1, 7) BETWEEN $1 AND $2
  ),
  later AS (
    SELECT DISTINCT o.customer_id,
      LEAST(12, CAST(TRUNC((EXTRACT(EPOCH FROM (o.order_date::timestamp - c.first_order_at::timestamp)) / 86400.0) / 30.4375) AS INTEGER) + 1) AS month_index
    FROM orders o JOIN cohort c ON c.customer_id = o.customer_id
    WHERE ${VALID_ORDER_SCOPE('o')}
      AND (EXTRACT(EPOCH FROM (o.order_date::timestamp - c.first_order_at::timestamp)) / 86400.0) >= ${MIN_REPEAT_GAP_DAYS}
      AND o.order_date < to_char(c.first_order_at::timestamp + INTERVAL '12 months', 'YYYY-MM-DD HH24:MI:SS')
  )
  SELECT 0 AS month_index, COUNT(*) AS active FROM cohort
  UNION ALL
  SELECT month_index, COUNT(*) AS active FROM later GROUP BY month_index
  ORDER BY month_index`

// P(pembelian n+1 | pembelian n) untuk n = 1..5. Hanya customer yang pembelian
// ke-n-nya minimal 180 hari sebelum as_of yang dinilai, supaya pembeli baru
// tidak menurunkan angka karena kurang waktu.
const ORDER_STEP_SQL = `
  WITH vo_raw AS (
    SELECT o.id, o.customer_id, o.order_date,
      ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.order_date, o.id) AS seq,
      MIN(o.order_date) OVER (PARTITION BY o.customer_id) AS first_at
    FROM orders o
    WHERE o.order_date IS NOT NULL AND o.order_date <= $1 AND ${VALID_ORDER_SCOPE('o')}
  ),
  p AS (
    SELECT customer_id, order_date,
      ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date, id) AS n,
      LEAD(order_date) OVER (PARTITION BY customer_id ORDER BY order_date, id) AS next_at
    FROM vo_raw
    WHERE seq = 1 OR (EXTRACT(EPOCH FROM (order_date::timestamp - first_at::timestamp)) / 86400.0) >= ${MIN_REPEAT_GAP_DAYS}
  ),
  eligible AS (
    SELECT n, next_at, (EXTRACT(EPOCH FROM (next_at::timestamp - order_date::timestamp)) / 86400.0) AS gap
    FROM p WHERE n <= 5 AND (EXTRACT(EPOCH FROM ($1::timestamp - order_date::timestamp)) / 86400.0) >= 180
  ),
  ranked AS (
    SELECT n, gap, ROW_NUMBER() OVER (PARTITION BY n ORDER BY gap) AS rn, COUNT(*) OVER (PARTITION BY n) AS k
    FROM eligible WHERE gap IS NOT NULL
  ),
  medians AS (
    SELECT n, AVG(gap) AS median_gap_days FROM ranked WHERE rn IN ((k + 1) / 2, (k + 2) / 2) GROUP BY n
  )
  SELECT e.n AS step, COUNT(*) AS reached, COUNT(e.next_at) AS converted, m.median_gap_days
  FROM eligible e LEFT JOIN medians m ON m.n = e.n
  GROUP BY e.n, m.median_gap_days ORDER BY e.n`

const EARLIEST_COHORT_SQL = `
  SELECT MIN(substr(first_order_at, 1, 7)) AS month FROM customer_cltv`

const TOTAL_SQL = `SELECT COUNT(*) AS n FROM customer_cltv`

async function getCohortTrend() {
  return queryRows(COHORT_TREND_SQL)
}

async function getStatusCounts() {
  return queryRows(STATUS_COUNTS_SQL)
}

async function getConcentration() {
  const r = await queryOne(CONCENTRATION_SQL)
  return r || { top10: null, top20: null, top50: null }
}

async function getSimulatorInputs(fromMonth, toMonth) {
  const r = await queryOne(SIMULATOR_INPUTS_SQL, [fromMonth, toMonth])
  if (!r || r.n === 0 || r.v1 == null || r.v2 == null) return null
  return r
}

async function getSurvival(fromMonth, toMonth) {
  const rows = await queryRows(SURVIVAL_SQL, [fromMonth, toMonth])
  const cohort = rows.find(r => r.month_index === 0)?.active ?? 0
  const byMonth = new Map(rows.filter(r => r.month_index > 0).map(r => [r.month_index, r.active]))
  return { cohort, months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, active: byMonth.get(i + 1) ?? 0 })) }
}

async function getOrderSteps() {
  const asOf = await getCltvAsOf()
  if (!asOf) return []
  return queryRows(ORDER_STEP_SQL, [asOf])
}

async function getEarliestCohortMonth() {
  const r = await queryOne(EARLIEST_COHORT_SQL)
  return r?.month ?? null
}

async function hasCltvData() {
  const r = await queryOne(TOTAL_SQL)
  return (r?.n ?? 0) > 0
}

// ── Kualitas Customer ────────────────────────────────────────────────────────

// Opsi group-by Kualitas Customer. `expr` membaca satu baris customer_cltv dan
// tidak pernah menghasilkan NULL: nilai yang hilang jadi kelompok bernama
// sendiri, sehingga kelompok-kelompoknya selalu menjumlah ke semua customer.
const QUALITY_DIMENSIONS = {
  product: {
    label: 'Produk utama order pertama',
    expr: `COALESCE(UPPER(p.name), '(tanpa produk)')`,
    join: `LEFT JOIN products_dim p ON p.id = customer_cltv.first_product_id`,
  },
  value_band: {
    label: 'Nilai order pertama',
    expr: `CASE WHEN first_order_value < 100000 THEN '< Rp100rb'
      WHEN first_order_value < 200000 THEN 'Rp100–199rb'
      WHEN first_order_value < 300000 THEN 'Rp200–299rb'
      WHEN first_order_value < 500000 THEN 'Rp300–499rb'
      ELSE '≥ Rp500rb' END`,
    sortKey: `CASE WHEN first_order_value < 100000 THEN 1 WHEN first_order_value < 200000 THEN 2
      WHEN first_order_value < 300000 THEN 3 WHEN first_order_value < 500000 THEN 4 ELSE 5 END`,
  },
  province: { label: 'Provinsi', expr: `COALESCE(first_province, '(tanpa provinsi)')` },
  city: { label: 'Kota/Kabupaten', expr: `COALESCE(first_city, '(tanpa kota)')` },
  payment: { label: 'Cara bayar order pertama', expr: `COALESCE(first_payment, 'Lainnya')` },
}

// Satu baris per kelompok. CLTV-N rata-rata hanya customer matang, dengan n di
// sampingnya; repeat_3m adalah porsi dengan pembelian ke-2 dalam 3 bulan di
// antara customer yang sudah 3 bulan.
function qualityByGroupSql(dim) {
  const d = QUALITY_DIMENSIONS[dim]
  return `
  SELECT ${d.expr} AS grp, ${d.sortKey ? `MIN(${d.sortKey})` : 'NULL'} AS sort_key,
    COUNT(*) AS customers,
    COUNT(cltv_3m) AS n3, AVG(cltv_3m) AS cltv_3m,
    COUNT(cltv_6m) AS n6, AVG(cltv_6m) AS cltv_6m,
    COUNT(cltv_12m) AS n12, AVG(cltv_12m) AS cltv_12m,
    AVG(CASE WHEN cltv_3m IS NOT NULL THEN CASE WHEN purchases_3m >= 2 THEN 1.0 ELSE 0.0 END END) AS repeat_3m,
    SUM(cltv_to_date) / NULLIF(SUM(purchase_count), 0) AS aov
  FROM customer_cltv
  ${d.join || ''}
  GROUP BY grp`
}

async function getQualityByGroup(dim) {
  if (!QUALITY_DIMENSIONS[dim]) throw new Error('Dimensi tidak dikenal: ' + dim)
  return queryRows(qualityByGroupSql(dim))
}

module.exports = {
  COHORT_TREND_SQL, QUALITY_DIMENSIONS,
  getCohortTrend, getStatusCounts, getConcentration, getSimulatorInputs,
  getSurvival, getOrderSteps, getEarliestCohortMonth, hasCltvData, getQualityByGroup,
}
