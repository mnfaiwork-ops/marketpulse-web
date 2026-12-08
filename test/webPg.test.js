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
