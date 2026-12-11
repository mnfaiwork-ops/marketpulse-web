const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const XLSX = require('xlsx')

require('dotenv').config()
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://marketpulse:marketpulse_dev@localhost:5432/marketpulse_web_test'

const { getPool, closePool } = require('../server/db/pool')
const { initDb } = require('../server/db/init')
const { createApp } = require('../server/index')

let server
let baseUrl

async function api(channel, args = [], cookie = '') {
  const res = await fetch(`${baseUrl}/api/${encodeURIComponent(channel)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify({ args }),
  })
  const setCookie = res.headers.get('set-cookie') || ''
  const data = await res.json().catch(() => ({}))
  return { status: res.status, data, cookie: setCookie.split(';')[0] }
}

function makeShopeeXlsx(filePath, rows) {
  const headers = [
    'No. Pesanan', 'Status Pesanan', 'Waktu Pesanan Dibuat', 'Waktu Pesanan Selesai',
    'Total Pembayaran', 'Nama Produk', 'Nomor Referensi SKU', 'Jumlah',
    'Metode Pembayaran', 'Nama Gudang', 'Username (Pembeli)', 'Nama Penerima',
    'No. Telepon', 'Kota/Kabupaten', 'Provinsi', 'Voucher Ditanggung Penjual', 'Subtotal Pesanan',
  ]
  const aoa = [headers, ...rows.map(r => [
    r.order_id, r.status, r.order_date, r.delivered_date || '',
    r.amount, r.product_name, r.sku, r.quantity ?? 1,
    r.payment_method || 'COD', 'WH1', r.username, r.recipient_name || 'Budi Santoso',
    r.phone || '08123456789', r.city || 'Kota Bogor', r.province || 'Jawa Barat',
    r.seller_voucher ?? 0, r.gmv_gross ?? r.amount,
  ])]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'orders')
  XLSX.writeFile(wb, filePath)
}

test.before(async () => {
  await initDb()
  const pool = getPool()
  await pool.query(`
    TRUNCATE TABLE
      voucher_entry_log, voucher_entries,
      membership_entry_log, membership_entries,
      kpi_targets, contact_log, onboarding_journey,
      order_items, orders, rfm_scores, customer_cltv,
      customers, segments, upload_log, remember_tokens,
      retention_lines, cs_import_log
    RESTART IDENTITY CASCADE
  `)
  const app = createApp()
  server = http.createServer(app)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  baseUrl = `http://127.0.0.1:${port}`
})

test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve))
  await closePool()
})

test('unauthenticated requests to protected channels return 401', async () => {
  const r1 = await api('customers:list', [{}])
  assert.equal(r1.status, 401)
  const r2 = await api('purchasing:status', [])
  assert.equal(r2.status, 401)
})

test('import, CRM queries, CLTV, onboarding, segments, and Purchasing isolation work end-to-end', async () => {
  // Login as Admin
  const adminLogin = await api('auth:login', ['mnfai', 'EliteSinergi', false])
  assert.equal(adminLogin.status, 200)
  assert.equal(adminLogin.data.ok, true)
  assert.equal(adminLogin.data.user.role, 'Admin')
  const adminCookie = adminLogin.cookie
  assert.ok(adminCookie.startsWith('mp_session='))

  // Import a sample Shopee XLSX
  const xlsxPath = path.join(os.tmpdir(), `mp-pg-test-${Date.now()}.xlsx`)
  const today = new Date().toISOString().slice(0, 10)
  const d1 = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10)
  const d2 = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10)
  makeShopeeXlsx(xlsxPath, [
    { order_id: 'SP-1001', status: 'Selesai', order_date: `${d1} 10:00`, delivered_date: `${d2} 14:00`, amount: '120.000', product_name: 'Amura Vibrant Plus Gold Serum', sku: 'AM-GS-20', quantity: 2, username: 'buyer_rahasia', recipient_name: 'Budi Rahasia', phone: '081299988877' },
    { order_id: 'SP-1001', status: 'Selesai', order_date: `${d1} 10:00`, delivered_date: `${d2} 14:00`, amount: '120.000', product_name: 'Amura Spotless Radiance Dark Spot Treatment', sku: 'AM-DS-10', quantity: 1, username: 'buyer_rahasia', recipient_name: 'Budi Rahasia', phone: '081299988877' },
    { order_id: 'SP-1002', status: 'Selesai', order_date: `${d2} 11:00`, delivered_date: `${today} 12:00`, amount: '95.000', product_name: 'Amura Vibrant Plus Gold Serum', sku: 'AM-GS-20', quantity: 1, username: 'buyer_dua', recipient_name: 'Siti Rahasia', phone: '081377766655' },
  ])

  const { ops } = require('../server/ops')
  const imp = await ops['import:parseAndInsert'](xlsxPath, 'Amura')
  fs.unlinkSync(xlsxPath)
  assert.equal(imp.error, undefined)
  assert.equal(imp.added, 2)

  // Verify customers & orders API
  const custs = await api('customers:list', [{}], adminCookie)
  assert.equal(custs.status, 200)
  assert.equal(custs.data.total, 2)

  const custOrders = await api('orders:listByCustomer', [custs.data.rows[0].id], adminCookie)
  assert.equal(custOrders.status, 200)
  assert.ok(custOrders.data[0].product_name.includes('Amura'))

  // Verify products API
  const rankings = await api('products:getRankings', [{ period: '30d' }], adminCookie)
  assert.equal(rankings.status, 200)
  assert.ok(rankings.data.length >= 1)

  const daily = await api('products:getDailyUnits', [{ startDate: d1, endDate: today }], adminCookie)
  assert.equal(daily.status, 200)
  assert.equal(daily.data.totalUnits, 4)

  // Verify onboarding & followup API
  const onbSummary = await api('onboarding:getSummary', [{ isNew: 1 }], adminCookie)
  assert.equal(onbSummary.status, 200)
  assert.ok(onbSummary.data.cp1 >= 1)

  const segOpts = await api('segments:getFieldOptions', ['product_bought'], adminCookie)
  assert.equal(segOpts.status, 200)
  assert.ok(segOpts.data.some(o => o.value.includes('Gold Serum')))

  // Verify CLTV API
  const cltvQual = await api('cltv:getQualityByGroup', ['product'], adminCookie)
  assert.equal(cltvQual.status, 200)
  assert.ok(cltvQual.data.length >= 1)

  // Login as Staff — allowed CRM, forbidden Admin
  const staffLogin = await api('auth:login', ['kiki', 'Sinergi1', false])
  assert.equal(staffLogin.status, 200)
  const staffCookie = staffLogin.cookie
  assert.equal((await api('customers:list', [{}], staffCookie)).status, 200)
  assert.equal((await api('users:list', [], staffCookie)).status, 403)
  assert.equal((await api('admin:deleteAllData', ['Shopee', 'kiki'], staffCookie)).status, 403)

  // Login as Purchasing — ONLY purchasing:status and purchasing:report allowed, ZERO PII
  const purLogin = await api('auth:login', ['purchasing', 'Purchasing1', false])
  assert.equal(purLogin.status, 200)
  assert.equal(purLogin.data.user.role, 'Purchasing')
  const purCookie = purLogin.cookie

  const purStatus = await api('purchasing:status', [], purCookie)
  assert.equal(purStatus.status, 200)
  assert.equal(purStatus.data.hasData, true)
  assert.equal(purStatus.data.meta.orders, 2)

  for (const reportName of ['summary', 'movement', 'skuPerformance', 'monthly', 'skuForecast', 'brandForecast']) {
    const rep = await api('purchasing:report', [reportName], purCookie)
    assert.equal(rep.status, 200, `purchasing:report(${reportName}) should succeed`)
    const json = JSON.stringify(rep.data)
    for (const pii of ['buyer_rahasia', 'Budi Rahasia', '081299988877', 'Siti Rahasia', '081377766655']) {
      assert.ok(!json.includes(pii), `Purchasing report ${reportName} leaked PII: ${pii}`)
    }
  }

  // Every CRM & admin channel MUST be rejected with 403 for Purchasing
  const forbiddenForPurchasing = [
    'customers:list',
    'customers:get',
    'orders:listByCustomer',
    'onboarding:getList',
    'onboarding:getSummary',
    'followup:list',
    'segments:list',
    'cltv:getCohortTrend',
    'vouchers:getForDate',
    'redemption:get',
    'report:getCsPerformance',
    'users:list',
    'admin:deleteAllData',
    'db:info',
  ]
  for (const ch of forbiddenForPurchasing) {
    const r = await api(ch, [{}], purCookie)
    assert.equal(r.status, 403, `Purchasing must get 403 on ${ch}, got ${r.status}`)
  }
})

test('a buyer of both brands gets one customer per brand, and a file of the other brand is refused', async () => {
  const { ops } = require('../server/ops')
  const pool = getPool()
  const d1 = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10)
  const today = new Date().toISOString().slice(0, 10)

  // buyer_rahasia already bought Amura in the first test.
  const reglowPath = path.join(os.tmpdir(), `mp-pg-reglow-${Date.now()}.xlsx`)
  makeShopeeXlsx(reglowPath, [
    { order_id: 'SP-2001', status: 'Selesai', order_date: `${d1} 09:00`, delivered_date: `${today} 10:00`, amount: '150.000', product_name: 'Reglow Combo Serum & Night Cream', sku: 'RG-CS-01', username: 'buyer_rahasia' },
  ])

  const wrong = await ops['import:parseAndInsert'](reglowPath, 'Amura')
  assert.match(wrong.error, /produk Reglow/)
  assert.equal((await pool.query("SELECT COUNT(*)::int AS n FROM orders WHERE order_id = 'SP-2001'")).rows[0].n, 0)

  const preview = await ops['import:parsePreview'](reglowPath)
  assert.equal(preview.detectedBrand, 'Reglow')

  const ok = await ops['import:parseAndInsert'](reglowPath, 'Reglow')
  fs.unlinkSync(reglowPath)
  assert.equal(ok.error, undefined)
  assert.equal(ok.added, 1)

  const { rows: custs } = await pool.query(
    "SELECT brand, total_orders FROM customers WHERE username = 'buyer_rahasia' ORDER BY brand"
  )
  assert.deepEqual(custs.map(c => c.brand), ['Amura', 'Reglow'])
  assert.equal(custs[1].total_orders, 1)

  await ops['rfm:recalculateAll']()
  const { rows: mixed } = await pool.query(`
    SELECT COUNT(*)::int AS n FROM onboarding_journey j
    JOIN orders o ON o.order_id = j.order_id JOIN customers c ON c.id = j.customer_id
    WHERE c.brand IS DISTINCT FROM o.brand OR c.marketplace IS DISTINCT FROM o.marketplace
  `)
  assert.equal(mixed[0].n, 0)
  const { rows: active } = await pool.query(`
    SELECT c.brand FROM onboarding_journey j JOIN customers c ON c.id = j.customer_id
    WHERE c.username = 'buyer_rahasia' AND j.journey_status = 'Active' ORDER BY c.brand
  `)
  assert.deepEqual(active.map(r => r.brand), ['Amura', 'Reglow'])
})

test('migrateCustomerIdentity moves a database keyed by username alone', async () => {
  const brandSplit = require('../server/db/brandSplit')
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    await client.query('TRUNCATE customers CASCADE')
    await client.query('ALTER TABLE customers DROP CONSTRAINT customers_identity_key')
    await client.query('ALTER TABLE customers ADD CONSTRAINT customers_username_key UNIQUE (username)')
    const pid = async (name) => (await client.query(
      'INSERT INTO products_dim (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id', [name]
    )).rows[0].id
    const amura = await pid('Amura Vibrant Plus Gold Serum')
    const reglow = await pid('Reglow Combo Serum & Night Cream')
    const cid = (await client.query(`
      INSERT INTO customers (username, marketplace, brand, followup_status)
      VALUES ('dual_buyer', 'Shopee', 'Amura', 'Sudah Respon') RETURNING id
    `)).rows[0].id
    const order = (id, brand, product, day) => client.query(`
      INSERT INTO orders (order_id, customer_id, order_date, delivered_date, amount, status, product_id, marketplace, brand)
      VALUES ($1, $2, $3, $3, 100000, 'Selesai', $4, 'Shopee', $5)
    `, [id, cid, day, product, brand])
    await order('MIG-A1', 'Amura', amura, '2026-11-01 10:00')
    await order('MIG-R1', 'Reglow', reglow, '2026-11-20 10:00')
    await order('MIG-M1', 'Reglow', amura, '2026-11-05 10:00') // uploaded under the wrong brand
    await client.query(`
      INSERT INTO onboarding_journey (customer_id, order_id, delivered_date, journey_status, graduated_reason)
      VALUES ($1, 'MIG-A1', '2026-11-01', 'Graduated', 'superseded_by_new_order'),
             ($1, 'MIG-R1', '2026-11-20', 'Active', NULL)
    `, [cid])
    const jR = (await client.query("SELECT id FROM onboarding_journey WHERE order_id = 'MIG-R1'")).rows[0].id
    await client.query(`
      INSERT INTO contact_log (customer_id, source, checkpoint, status, contacted_at, journey_id)
      VALUES ($1, 'onboarding', 1, 'Sent', '2026-11-21 10:00:00', $2)
    `, [cid, jR])

    const report = await brandSplit.migrateCustomerIdentity(client)
    assert.equal(report.customersSplit >= 1, true)

    const { rows } = await client.query(`
      SELECT o.order_id, o.brand, c.brand AS customer_brand, c.followup_status
      FROM orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.order_id LIKE 'MIG-%' ORDER BY o.order_id
    `)
    assert.deepEqual(rows.map(r => [r.order_id, r.brand, r.customer_brand]), [
      ['MIG-A1', 'Amura', 'Amura'], ['MIG-M1', 'Amura', 'Amura'], ['MIG-R1', 'Reglow', 'Reglow'],
    ])
    assert.equal(rows[0].followup_status, 'Sudah Respon')

    const { rows: journeys } = await client.query(`
      SELECT j.order_id, j.journey_status, c.brand FROM onboarding_journey j
      JOIN customers c ON c.id = j.customer_id WHERE j.order_id LIKE 'MIG-%' ORDER BY j.order_id
    `)
    assert.deepEqual(journeys.map(j => [j.order_id, j.journey_status, j.brand]), [
      ['MIG-A1', 'Active', 'Amura'], ['MIG-R1', 'Active', 'Reglow'],
    ])
    const log = (await client.query('SELECT c.brand FROM contact_log l JOIN customers c ON c.id = l.customer_id WHERE l.journey_id = $1', [jR])).rows[0]
    assert.equal(log.brand, 'Reglow')

    const { rows: totals } = await client.query(
      "SELECT brand, total_orders FROM customers WHERE username = 'dual_buyer' ORDER BY brand"
    )
    assert.deepEqual(totals.map(t => [t.brand, t.total_orders]), [['Amura', 2], ['Reglow', 1]])

    const keys = (await client.query(
      "SELECT conname FROM pg_constraint WHERE conrelid = 'customers'::regclass AND contype = 'u'"
    )).rows.map(r => r.conname)
    assert.deepEqual(keys, ['customers_identity_key'])
    assert.equal(await brandSplit.migrateCustomerIdentity(client), null)
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
})

test('concurrent CLTV refreshes queue up instead of deadlocking', async () => {
  const cltvEngine = require('../server/db/cltvEngine')
  const results = await Promise.all([1, 2, 3, 4].map(() => cltvEngine.refreshCltvSafely()))
  for (const r of results) assert.equal(r.error, undefined, r.error)
})

test('Shopee 14-day contact window filters follow-up and segments', async () => {
  const followup = require('../server/db/followup')
  const segments = require('../server/db/segments')
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    await client.query('TRUNCATE customers CASCADE')
    const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10) + ' 10:00'
    await client.query(`
      INSERT INTO customers (username, marketplace, brand, last_order_date) VALUES
        ('shopee_fresh', 'Shopee', 'Amura', $1),
        ('shopee_stale', 'Shopee', 'Amura', $2),
        ('tiktok_stale', 'TikTok Shop', 'Amura', $2)
    `, [day(3), day(30)])
    const conditions = [{ field: 'brand_bought', operator: 'in', value: ['Amura'] }]
    const tx = { query: (...args) => client.query(...args) }

    const all = await followup.list(tx, { conditions, logic: 'AND' })
    assert.equal(all.belumCount, 3)

    const windowed = await followup.list(tx, { conditions, logic: 'AND', shopeeMaxDays: 14 })
    assert.deepEqual(windowed.rows.map(r => r.username).sort(), ['shopee_fresh', 'tiktok_stale'])

    const seg = await segments.preview(client, [
      ...conditions, { field: 'batas_kontak_shopee', operator: 'lte', value: 14 },
    ], 'AND')
    assert.equal(seg.count, 2)
  } finally {
    await client.query('ROLLBACK')
    client.release()
  }
})
