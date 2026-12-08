const { query, queryRows, withTransaction } = require('./pool')

const DEFAULTS = {
  Shopee: {
    order_id:       'No. Pesanan',
    status:         'Status Pesanan',
    order_date:     'Waktu Pesanan Dibuat',
    delivered_date: 'Waktu Pesanan Selesai',
    amount:         'Total Pembayaran',
    product_name:   'Nama Produk',
    sku:            'Nomor Referensi SKU',
    quantity:       'Jumlah',
    payment_method: 'Metode Pembayaran',
    warehouse:      'Nama Gudang',
    username:       'Username (Pembeli)',
    recipient_name: 'Nama Penerima',
    phone:          'No. Telepon',
    city:           'Kota/Kabupaten',
    province:       'Provinsi',
    seller_voucher: 'Voucher Ditanggung Penjual',
    gmv_gross:      'Subtotal Pesanan',
  },
  TikTokShop: {
    order_id:        'Order ID',
    status:          'Order Status',
    order_date:      'Created Time',
    delivered_date:  'Delivered Time',
    amount:          'Order Amount',
    product_name:    'Product Name',
    sku:             'Seller SKU',
    quantity:        'Quantity',
    payment_method:  'Payment Method',
    warehouse:       'Warehouse Name',
    username:        'Buyer Username',
    recipient_name:  'Recipient',
    phone:           'Phone #',
    city:            'Regency and City',
    province:        'Province',
    seller_discount: 'SKU Seller Discount',
    gmv_gross:       'SKU Subtotal After Discount',
  },
}

const FIELD_LABELS = {
  order_id:        'Order ID',
  status:          'Order Status',
  order_date:      'Order Date',
  delivered_date:  'Delivered Date',
  amount:          'Amount',
  product_name:    'Product Name',
  sku:             'SKU',
  quantity:        'Quantity',
  payment_method:  'Payment Method',
  warehouse:       'Warehouse',
  username:        'Buyer Username',
  recipient_name:  'Recipient Name',
  phone:           'Phone Number',
  city:            'City',
  province:        'Province',
  seller_voucher:  'Seller Voucher',
  seller_discount: 'SKU Seller Discount',
  gmv_gross:       'GMV Gross',
}

const REQUIRED_FIELDS = ['order_id', 'username', 'status']

async function seedDefaults(platform) {
  const defaults = DEFAULTS[platform]
  if (!defaults) return
  await withTransaction(async (client) => {
    for (const [field, header] of Object.entries(defaults)) {
      await client.query(
        `INSERT INTO column_mappings (platform, field_name, column_header, updated_at)
         VALUES ($1, $2, $3, to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS'))
         ON CONFLICT (platform, field_name) DO NOTHING`,
        [platform, field, header]
      )
    }
  })
}

async function list(platform) {
  const rows = await queryRows(
    `SELECT field_name, column_header, updated_at
     FROM column_mappings WHERE platform = $1
     ORDER BY field_name ASC`,
    [platform]
  )
  return rows.map(r => ({
    field_name:     r.field_name,
    column_header:  r.column_header,
    updated_at:     r.updated_at,
    label:          FIELD_LABELS[r.field_name] || r.field_name,
    default_header: DEFAULTS[platform]?.[r.field_name] || '',
    required:       REQUIRED_FIELDS.includes(r.field_name),
  }))
}

async function update(platform, fieldName, columnHeader) {
  await query(
    `UPDATE column_mappings
     SET column_header = $1, updated_at = to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS')
     WHERE platform = $2 AND field_name = $3`,
    [String(columnHeader).trim(), platform, fieldName]
  )
  return { ok: true }
}

async function reset(platform) {
  await query('DELETE FROM column_mappings WHERE platform = $1', [platform])
  await seedDefaults(platform)
  return { ok: true }
}

async function getMap(platform) {
  const rows = await queryRows(
    'SELECT field_name, column_header FROM column_mappings WHERE platform = $1',
    [platform]
  )
  const map = { ...(DEFAULTS[platform] || {}) }
  for (const r of rows) map[r.field_name] = r.column_header
  return map
}

module.exports = { list, update, reset, getMap, seedDefaults, DEFAULTS, FIELD_LABELS, REQUIRED_FIELDS }
