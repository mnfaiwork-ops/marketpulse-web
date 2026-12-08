// Definisi CLTV sebagai SQL (PostgreSQL). File ini tidak menyentuh koneksi DB:
// cltvEngine.js yang menjalankannya. Port dari marketpulse/db/cltvSql.js.
//
// Beda utama dari FT Lead:
//  - satu baris per customer (bukan per customer+brand);
//  - nilai order = orders.amount langsung (bukan finance_value harga SKU);
//  - order valid = status != 'Dibatalkan' (konsisten Repeat Revenue & RFM);
//  - provinsi/kota sudah terpisah di customers.province/city.

// Naikkan bila kolom customer_cltv atau salah satu definisi di bawah berubah:
// cltvEngine.js membangun ulang tabel turunan dari nol saat versi tersimpan beda.
const CLTV_VERSION = '2'

// Customer tanpa pembelian lebih lama dari ini disebut "berhenti". 90% jarak
// repeat nyata di bawahnya, dan ini garis "customer lama" yang sama.
const LAPSE_DAYS = 180

// Jarak minimum antara dua pembelian agar dihitung sebagai pembelian terpisah
// (order < 7 hari dari order sebelumnya digabung ke pembelian yang sama, tapi
// nilainya tetap dijumlahkan).
const MIN_REPEAT_GAP_DAYS = 7

// Scope order valid, dalam bentuk yang sama seperti VALID_ORDER_SCOPE FT Lead
// tapi untuk kolom MarketPulse. Semua situs interpolasi saat ini konteks
// konjungtif, tapi tetap dikurung supaya konteks OR/NOT nanti tidak menggeser.
function VALID_ORDER_SCOPE(alias = '') {
  const p = alias ? `${alias}.` : ''
  return `(COALESCE(${p}status, '') <> 'Dibatalkan')`
}

// customer_cltv sepenuhnya turunan: dibangun ke tabel temp lalu di-swap masuk
// (cltvEngine.js), jadi pembangunnya menerima nama tabel. Satu baris per customer.
function customerCltvTableSql(name) {
  return `CREATE TABLE IF NOT EXISTS ${name} (
    customer_id INTEGER NOT NULL PRIMARY KEY,
    first_order_at TEXT,
    last_order_at TEXT,
    order_count INTEGER,
    purchase_count INTEGER,
    purchases_3m INTEGER, purchases_6m INTEGER, purchases_12m INTEGER,
    cltv_3m DOUBLE PRECISION, cltv_6m DOUBLE PRECISION, cltv_12m DOUBLE PRECISION,
    cltv_to_date DOUBLE PRECISION,
    aov DOUBLE PRECISION,
    median_gap_days DOUBLE PRECISION,
    expected_gap_days DOUBLE PRECISION,
    lifespan_days INTEGER,
    days_since_last INTEGER,
    status TEXT,
    as_of TEXT,
    first_order_id INTEGER,
    first_order_value DOUBLE PRECISION,
    first_product_id INTEGER,
    first_payment TEXT,
    first_province TEXT,
    first_city TEXT,
    value_rank_pct DOUBLE PRECISION,
    peer_median_cltv_12m DOUBLE PRECISION,
    peer_gap DOUBLE PRECISION,
    peer_gap_pct DOUBLE PRECISION
  )`
}

const CUSTOMER_CLTV_INDEXES_SQL = [
  `CREATE INDEX IF NOT EXISTS idx_cltv_first ON customer_cltv(first_order_at)`,
  `CREATE INDEX IF NOT EXISTS idx_cltv_status ON customer_cltv(status)`,
]

// Rencana skema yang dijalankan ensureCltvSchema. customer_cltv turunan, jadi
// tabel yang dibangun dengan CLTV_VERSION lain (atau oleh refresh yang tak
// pernah selesai) di-drop dan dibuat ulang kosong; refresh startup mengisinya
// beberapa detik kemudian. Tanpa drop, CREATE TABLE IF NOT EXISTS menyimpan
// tabel lama dan tiap query yang membaca kolom baru gagal sampai saat itu.
function cltvSchemaPlan(storedVersion) {
  return [
    ...(storedVersion !== CLTV_VERSION ? ['DROP TABLE IF EXISTS customer_cltv'] : []),
    customerCltvTableSql('customer_cltv'),
    ...CUSTOMER_CLTV_INDEXES_SQL,
  ]
}

// Cara bayar sebagaimana tim membacanya. Kolomnya berisi apa pun yang diketik
// gudang. Dikelompokkan jadi COD / Transfer / Lainnya.
function paymentGroupSql(col) {
  return `CASE
    WHEN UPPER(${col}) LIKE '%COD%'
      OR UPPER(TRIM(${col})) IN ('JNE', 'JNT', 'J&T', 'NINJA', 'SICEPAT', 'SI CEPAT', 'LION', 'EVERPRO', 'SAP', 'LEX')
      THEN 'COD'
    WHEN UPPER(${col}) LIKE '%BANK%' OR UPPER(${col}) LIKE '%BCA%' OR UPPER(${col}) LIKE '%BRI%'
      OR UPPER(${col}) LIKE '%BNI%' OR UPPER(${col}) LIKE '%MANDIRI%' OR UPPER(${col}) LIKE '%QRIS%'
      OR UPPER(${col}) LIKE '%MIDTRANS%'
      THEN 'Transfer'
    ELSE 'Lainnya'
  END`
}

// Helper PostgreSQL untuk penjumlahan bulan dan selisih hari (ekivalen SQLite datetime/julianday).
function addMonthsSql(col, months) {
  return `to_char(${col}::timestamp + INTERVAL '${months} months', 'YYYY-MM-DD HH24:MI:SS')`
}

function daysDiffSql(a, b) {
  return `(EXTRACT(EPOCH FROM (${a}::timestamp - ${b}::timestamp)) / 86400.0)`
}

// Satu baris per customer dengan order valid pada atau sebelum as_of ($1).
// Definisi:
// - order valid: VALID_ORDER_SCOPE dan order_date <= $1 (order bertanggal masa depan diabaikan);
// - pembelian: order valid pertama, atau yang >= MIN_REPEAT_GAP_DAYS setelahnya;
//   nilai tetap menjumlahkan setiap order valid, jadi order terpecah menambah
//   uang tanpa menambah kunjungan;
// - cltv_Nm: nilai order valid sebelum first + N bulan, NULL sampai first + N bulan <= $1;
// - aov: nilai per PEMBELIAN (cltv_to_date / purchase_count);
// - gap diharapkan: median gap sendiri bila 3+ pembelian, kalau tidak p75 gap populasi;
// - status: berhenti lewat LAPSE_DAYS, baru bila satu pembelian, aktif dalam gap
//   yang diharapkan, telat di luarnya.
function customerCltvInsertSql(table) {
  const matured = (months) => `${addMonthsSql('a.first_at', months)} <= $1`
  return `INSERT INTO ${table} (
    customer_id, first_order_at, last_order_at,
    order_count, purchase_count, purchases_3m, purchases_6m, purchases_12m,
    cltv_3m, cltv_6m, cltv_12m, cltv_to_date, aov, median_gap_days, expected_gap_days,
    lifespan_days, days_since_last, status, as_of,
    first_order_id, first_order_value, first_payment, first_province, first_city)
  WITH vo_raw AS (
    SELECT o.id, o.customer_id, o.order_date, o.amount, o.payment_method,
      c.province AS c_province, c.city AS c_city,
      ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.order_date, o.id) AS seq,
      MIN(o.order_date) OVER (PARTITION BY o.customer_id) AS first_at
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
    WHERE o.customer_id IS NOT NULL
      AND o.order_date IS NOT NULL AND o.order_date <= $1
      AND ${VALID_ORDER_SCOPE('o')}
  ),
  purchases AS (
    SELECT customer_id, order_date, first_at,
      ${daysDiffSql('order_date', '(LAG(order_date) OVER (PARTITION BY customer_id ORDER BY order_date, id))')} AS gap
    FROM vo_raw
    WHERE seq = 1 OR ${daysDiffSql('order_date', 'first_at')} >= ${MIN_REPEAT_GAP_DAYS}
  ),
  own_gaps AS (
    SELECT customer_id, gap,
      ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY gap) AS rn,
      COUNT(*) OVER (PARTITION BY customer_id) AS n
    FROM purchases WHERE gap IS NOT NULL
  ),
  own_median AS (
    SELECT customer_id, AVG(gap) AS median_gap
    FROM own_gaps WHERE rn IN ((n + 1) / 2, (n + 2) / 2)
    GROUP BY customer_id
  ),
  brand_gaps AS (
    SELECT gap,
      ROW_NUMBER() OVER (ORDER BY gap) AS rn,
      COUNT(*) OVER () AS n
    FROM purchases WHERE gap IS NOT NULL
  ),
  p75 AS (
    SELECT MIN(gap) AS p75 FROM brand_gaps WHERE rn >= (3 * n + 3) / 4
  ),
  pc AS (
    SELECT customer_id, COUNT(*) AS purchase_count,
      SUM(CASE WHEN order_date < ${addMonthsSql('first_at', 3)} THEN 1 ELSE 0 END) AS p3,
      SUM(CASE WHEN order_date < ${addMonthsSql('first_at', 6)} THEN 1 ELSE 0 END) AS p6,
      SUM(CASE WHEN order_date < ${addMonthsSql('first_at', 12)} THEN 1 ELSE 0 END) AS p12
    FROM purchases GROUP BY customer_id
  ),
  agg AS (
    SELECT customer_id, MIN(order_date) AS first_at, MAX(order_date) AS last_at,
      COUNT(*) AS order_count,
      SUM(CASE WHEN order_date < ${addMonthsSql('first_at', 3)} THEN COALESCE(amount, 0) ELSE 0 END) AS v3,
      SUM(CASE WHEN order_date < ${addMonthsSql('first_at', 6)} THEN COALESCE(amount, 0) ELSE 0 END) AS v6,
      SUM(CASE WHEN order_date < ${addMonthsSql('first_at', 12)} THEN COALESCE(amount, 0) ELSE 0 END) AS v12,
      SUM(COALESCE(amount, 0)) AS vall,
      MAX(CASE WHEN seq = 1 THEN id END) AS first_id,
      MAX(CASE WHEN seq = 1 THEN COALESCE(amount, 0) END) AS first_value,
      MAX(CASE WHEN seq = 1 THEN NULLIF(TRIM(c_province), '') END) AS first_province,
      MAX(CASE WHEN seq = 1 THEN NULLIF(TRIM(c_city), '') END) AS first_city,
      MAX(CASE WHEN seq = 1 THEN ${paymentGroupSql('payment_method')} END) AS first_payment
    FROM vo_raw GROUP BY customer_id
  ),
  base AS (
    SELECT a.*, p.purchase_count, p.p3, p.p6, p.p12, m.median_gap,
      CASE WHEN p.purchase_count >= 3 THEN m.median_gap ELSE (SELECT p75 FROM p75) END AS expected_gap,
      CAST(TRUNC(${daysDiffSql('$1', 'a.last_at')}) AS INTEGER) AS since_last
    FROM agg a
    JOIN pc p USING (customer_id)
    LEFT JOIN own_median m USING (customer_id)
  )
  SELECT a.customer_id, first_at, last_at,
    order_count, purchase_count, p3, p6, p12,
    CASE WHEN ${matured(3)} THEN v3 END,
    CASE WHEN ${matured(6)} THEN v6 END,
    CASE WHEN ${matured(12)} THEN v12 END,
    vall, vall * 1.0 / purchase_count, median_gap, expected_gap,
    CAST(TRUNC(${daysDiffSql('last_at', 'first_at')}) AS INTEGER),
    since_last,
    CASE
      WHEN since_last > ${LAPSE_DAYS} THEN 'berhenti'
      WHEN purchase_count = 1 THEN 'baru'
      WHEN since_last <= expected_gap THEN 'aktif'
      ELSE 'telat'
    END,
    $1,
    first_id, first_value, first_payment,
    first_province, first_city
  FROM base a`
}

// Produk order pertama: product_id order pertama (MarketPulse menyimpan satu
// produk per baris order).
function firstProductUpdateSql(table) {
  return `UPDATE ${table} SET first_product_id = (
    SELECT o.product_id FROM orders o
    JOIN products_dim p ON p.id = o.product_id
    WHERE o.id = ${table}.first_order_id AND TRIM(p.name) <> ''
  )`
}

// 0 = customer paling bernilai sampai hari ini, mendekati 1 = paling rendah.
// "Bernilai tinggi" di Berpotensi adalah value_rank_pct < 0.2.
function valueRankUpdateSql(table) {
  return `UPDATE ${table} SET value_rank_pct = r.pr FROM (
    SELECT customer_id,
      percent_rank() OVER (ORDER BY cltv_to_date DESC) AS pr
    FROM ${table}
  ) AS r
  WHERE ${table}.customer_id = r.customer_id`
}

// Kelompok pembanding lebih kecil dari ini jatuh ke kelompok yang lebih luas;
// bila itu juga lebih kecil, customer tidak dapat angka pembanding. Sama dengan
// n yang membuat tabel Kualitas Customer jadi pudar.
const PEER_MIN_N = 30

// Kelompok pembanding: bulan order pertama, jumlah pembelian dalam 12 bulan
// pertama, dan kota. Fallback: kuartal order pertama + jumlah beli 12 bulan.
// Hanya customer matang (cltv_12m terisi) yang punya pembanding atau jadi pembanding.
// peer_gap = CLTV-12 sendiri dikurangi median kelompok; peer_gap_pct selisih itu
// sebagai % dari median.
function peerUpdateSql(table) {
  const median = (keys) => `
    SELECT ${keys}, AVG(v) AS med, MAX(n) AS n FROM (
      SELECT ${keys}, v,
        ROW_NUMBER() OVER (PARTITION BY ${keys} ORDER BY v) AS rn,
        COUNT(*) OVER (PARTITION BY ${keys}) AS n
      FROM m
    ) AS sub WHERE rn IN ((n + 1) / 2, (n + 2) / 2)
    GROUP BY ${keys}`
  return `UPDATE ${table} SET
    peer_median_cltv_12m = j.peer,
    peer_gap = ${table}.cltv_12m - j.peer,
    peer_gap_pct = CASE WHEN j.peer > 0 THEN (${table}.cltv_12m - j.peer) * 100.0 / j.peer END
  FROM (
    WITH m AS (
      SELECT customer_id, cltv_12m AS v, purchases_12m AS pc,
        substr(first_order_at, 1, 7) AS mo,
        substr(first_order_at, 1, 4) || 'Q' || ((CAST(substr(first_order_at, 6, 2) AS INTEGER) + 2) / 3) AS q,
        COALESCE(first_city, '') AS ct
      FROM ${table}
      WHERE cltv_12m IS NOT NULL
    ),
    narrow AS (${median('mo, ct, pc')}),
    wide AS (${median('q, pc')})
    SELECT m.customer_id,
      CASE WHEN narrow.n >= ${PEER_MIN_N} THEN narrow.med
           WHEN wide.n >= ${PEER_MIN_N} THEN wide.med END AS peer
    FROM m
    LEFT JOIN narrow ON narrow.mo = m.mo AND narrow.ct = m.ct AND narrow.pc = m.pc
    LEFT JOIN wide ON wide.q = m.q AND wide.pc = m.pc
  ) AS j
  WHERE ${table}.customer_id = j.customer_id AND j.peer IS NOT NULL`
}

function asOfNow(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 23:59:59`
}

// Refresh penuh, sebagai daftar pernyataan berurut yang dijalankan dalam satu
// transaksi PostgreSQL. customer_cltv dibangun ke TEMP TABLE customer_cltv_new
// lalu di-swap via TRUNCATE + INSERT, sehingga pembaca luar transaksi tetap
// melihat data lama sampai COMMIT dan semua index/dependency terjaga.
function CLTV_REFRESH_PLAN(asOf) {
  return [
    { sql: `DROP TABLE IF EXISTS customer_cltv_new` },
    { sql: `CREATE TEMP TABLE customer_cltv_new (LIKE customer_cltv) ON COMMIT DROP` },
    { sql: customerCltvInsertSql('customer_cltv_new'), params: [asOf] },
    { sql: firstProductUpdateSql('customer_cltv_new') },
    { sql: valueRankUpdateSql('customer_cltv_new') },
    { sql: peerUpdateSql('customer_cltv_new') },
    { sql: `TRUNCATE customer_cltv` },
    { sql: `INSERT INTO customer_cltv SELECT * FROM customer_cltv_new` },
  ]
}

module.exports = {
  CLTV_VERSION, LAPSE_DAYS, MIN_REPEAT_GAP_DAYS, PEER_MIN_N,
  VALID_ORDER_SCOPE, paymentGroupSql,
  customerCltvTableSql, CUSTOMER_CLTV_INDEXES_SQL, cltvSchemaPlan,
  customerCltvInsertSql, firstProductUpdateSql, valueRankUpdateSql, peerUpdateSql,
  asOfNow, CLTV_REFRESH_PLAN,
}
