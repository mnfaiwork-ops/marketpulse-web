const XLSX = require('xlsx')
const { query, queryRows, queryOne, withTransaction, getPool } = require('./pool')
const { getMap, REQUIRED_FIELDS } = require('./columnMappings')
const { anonUsername } = require('./anonCustomers')
const productDim = require('./productDim')
const retentionLedger = require('./retentionLedger')
const brandSplit = require('./brandSplit')

const BATCH_SIZE = 500

// ── Status normalization ────────────────────────────────────────────────────

function normalizeStatus(raw) {
  const s = String(raw || '').trim()
  if (s === 'Selesai' || s === 'Completed') return 'Selesai'
  // TikTok: "Dikirim" = delivered (return window still open)
  if (s === 'Dikirim') return 'Selesai'
  // Shopee: "Pesanan diterima, namun Pembeli masih dapat mengajukan pengembalian..."
  if (s.startsWith('Pesanan diterima')) return 'Selesai'
  if (s === 'Dibatalkan' || s === 'Cancelled' || s === 'Batal') return 'Dibatalkan'
  return 'Dalam Pengiriman'
}

// Units of one product line. A missing column or an unreadable cell gives
// null, which means "not known", not zero.
function parseQuantity(val) {
  const n = parseInt(String(val ?? '').replace(/\./g, ''), 10)
  return Number.isFinite(n) && n > 0 ? n : null
}

// ── Amount parsers ──────────────────────────────────────────────────────────

// Shopee: '176.200' (dots as thousands separator) → 176200
function parseShopeeAmount(val) {
  if (val == null || val === '') return 0
  return parseInt(String(val).replace(/\./g, ''), 10) || 0
}

// TikTok: plain number (read as raw=false string to preserve int64)
function parseTikTokAmount(val) {
  if (val == null || val === '') return 0
  return parseInt(String(val).replace(/[^0-9]/g, ''), 10) || 0
}

// A voucher column the file does not have (index -1) or an empty cell is
// unknown, which is stored as NULL rather than 0.
function optionalAmount(r, i, parse) {
  if (i == null || i < 0) return null
  const v = r[i]
  if (v == null || String(v).trim() === '') return null
  return parse(v)
}

// ── Date parsers ────────────────────────────────────────────────────────────

// Shopee: 'YYYY-MM-DD HH:MM' — store as-is (take first 16 chars)
function parseShopeeDate(val) {
  if (!val) return null
  const s = String(val).trim()
  const m = s.match(/^\d{4}-\d{2}-\d{2}(\s+\d{2}:\d{2})?/)
  return m ? s.slice(0, 16) : null
}

// TikTok: 'DD/MM/YYYY HH:MM:SS' → 'YYYY-MM-DD HH:MM'
function parseTikTokDate(val) {
  if (!val) return null
  const s = String(val).trim()
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2})/)
  return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}` : null
}

// The unconverted cells, for retentionLedger.js: it needs the original username
// case and the seconds that the fields for `orders` drop. raw_gross stays undefined
// when the file has no gross column, which makes the ledger skip the file.
function ledgerFields(r, idx) {
  const fields = {
    raw_username:   r[idx.username],
    raw_status:     r[idx.status],
    raw_created_at: r[idx.order_date],
    raw_sku:        r[idx.sku],
    raw_qty:        r[idx.quantity],
    raw_amount:     r[idx.amount],
  }
  if ((idx.gmv_gross ?? -1) >= 0) fields.raw_gross = r[idx.gmv_gross]
  return fields
}

// ── Sheet reader helpers ────────────────────────────────────────────────────

// Build column-name → array-index lookup
function buildIdx(headers, colMap) {
  const idx = {}
  for (const [field, header] of Object.entries(colMap)) {
    idx[field] = headers.indexOf(header)
  }
  return idx
}

function checkRequired(idx, colMap) {
  const missing = REQUIRED_FIELDS.filter(f => (idx[f] ?? -1) === -1)
  if (missing.length === 0) return null
  const details = missing.map(f => `"${colMap[f] || f}"`).join(', ')
  return {
    error: `Kolom tidak ditemukan di file: ${details}. Perbarui mapping di Admin → Column Mapping.`,
    missingFields: missing,
  }
}

function readShopee(sheet, colMap) {
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' })
  if (rows.length < 2) return null

  const headers = rows[0].map(h => String(h).trim())
  // Detect by checking a core expected header (order_id column)
  if (!headers.includes(colMap.order_id)) return null

  const idx = buildIdx(headers, colMap)
  const err = checkRequired(idx, colMap)
  if (err) return err

  const data = []
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    const order_id = String(r[idx.order_id] ?? '').trim()
    if (!order_id) continue

    data.push({
      order_id,
      status:         normalizeStatus(r[idx.status]),
      order_date:     parseShopeeDate(r[idx.order_date]),
      delivered_date: parseShopeeDate(r[idx.delivered_date]),
      amount:         parseShopeeAmount(r[idx.amount]),
      product_name:   String(r[idx.product_name] ?? '').trim(),
      sku:            String(r[idx.sku] ?? '').trim(),
      quantity:       parseQuantity(r[idx.quantity]),
      payment_method: String(r[idx.payment_method] ?? '').trim(),
      warehouse:      String(r[idx.warehouse] ?? '').trim(),
      username:       String(r[idx.username] ?? '').trim().toLowerCase(),
      recipient_name: String(r[idx.recipient_name] ?? '').trim(),
      phone:          String(r[idx.phone] ?? '').trim(),
      city:           String(r[idx.city] ?? '').trim(),
      province:       String(r[idx.province] ?? '').trim(),
      seller_voucher: optionalAmount(r, idx.seller_voucher, parseShopeeAmount),
      ...ledgerFields(r, idx),
    })
  }

  return { rows: data, marketplace: 'Shopee' }
}

function readTikTok(workbook, colMap) {
  const sheet = workbook.Sheets['OrderSKUList']
  if (!sheet) return null

  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' })
  if (rows.length < 3) return null

  const headers = rows[0].map(h => String(h).trim())
  if (!headers.includes(colMap.order_id)) return null

  const idx = buildIdx(headers, colMap)
  const err = checkRequired(idx, colMap)
  if (err) return err

  const data = []
  // Row 1 = headers, Row 2 = description sub-row (skip), data starts row 3 (index 2)
  for (let i = 2; i < rows.length; i++) {
    const r = rows[i]
    const order_id = String(r[idx.order_id] ?? '').trim()
    if (!order_id) continue

    data.push({
      order_id,
      status:         normalizeStatus(r[idx.status]),
      order_date:     parseTikTokDate(r[idx.order_date]),
      delivered_date: parseTikTokDate(r[idx.delivered_date]),
      amount:         parseTikTokAmount(r[idx.amount]),
      product_name:   String(r[idx.product_name] ?? '').trim(),
      sku:            String(r[idx.sku] ?? '').trim(),
      quantity:       parseQuantity(r[idx.quantity]),
      payment_method: String(r[idx.payment_method] ?? '').trim(),
      warehouse:      String(r[idx.warehouse] ?? '').trim(),
      username:       String(r[idx.username] ?? '').trim().toLowerCase(),
      recipient_name: String(r[idx.recipient_name] ?? '').trim(),
      phone:          String(r[idx.phone] ?? '').trim(),
      city:           String(r[idx.city] ?? '').trim(),
      province:       String(r[idx.province] ?? '').trim(),
      seller_discount: optionalAmount(r, idx.seller_discount, parseTikTokAmount),
      ...ledgerFields(r, idx),
    })
  }

  return { rows: data, marketplace: 'TikTok Shop' }
}

// ── Batch DB helpers ────────────────────────────────────────────────────────

async function batchEnsureProducts(client, productNames) {
  const uniqueNames = [...new Set(productNames.map(n => (n == null ? '' : String(n))))]
  const idByName = new Map()
  if (uniqueNames.length === 0) return idByName

  for (let i = 0; i < uniqueNames.length; i += BATCH_SIZE) {
    const batch = uniqueNames.slice(i, i + BATCH_SIZE)
    const placeholders = batch.map((_, idx) => `($${idx + 1})`).join(', ')
    await client.query(
      `INSERT INTO products_dim (name) VALUES ${placeholders} ON CONFLICT (name) DO NOTHING`,
      batch
    )
    const { rows } = await client.query(
      'SELECT id, name FROM products_dim WHERE name = ANY($1::text[])',
      [batch]
    )
    for (const r of rows) idByName.set(r.name, r.id)
  }
  return idByName
}

async function batchUpsertCustomers(client, customerList, marketplace, brand) {
  const idByUsername = new Map()
  for (let i = 0; i < customerList.length; i += BATCH_SIZE) {
    const batch = customerList.slice(i, i + BATCH_SIZE)
    const values = []
    const placeholders = []
    for (let r = 0; r < batch.length; r++) {
      const c = batch[r]
      const base = r * 7
      placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7})`)
      values.push(c.username, c.recipient_name, c.phone, c.city, c.province, marketplace, brand)
    }
    const { rows } = await client.query(`
      INSERT INTO customers (username, recipient_name, phone, city, province, marketplace, brand)
      VALUES ${placeholders.join(', ')}
      ON CONFLICT (username, marketplace, brand) DO UPDATE SET
        recipient_name = EXCLUDED.recipient_name,
        phone          = EXCLUDED.phone,
        city           = EXCLUDED.city,
        province       = EXCLUDED.province
      RETURNING id, username
    `, values)
    for (const r of rows) idByUsername.set(r.username, r.id)
  }
  return idByUsername
}

async function batchInsertOrders(client, orderRows, customerIdByUsername, productIdByName, voucherByOrder, marketplace, brand) {
  const insertedIds = new Set()
  for (let i = 0; i < orderRows.length; i += BATCH_SIZE) {
    const batch = orderRows.slice(i, i + BATCH_SIZE)
    const values = []
    const placeholders = []
    for (let r = 0; r < batch.length; r++) {
      const row = batch[r]
      const base = r * 13
      placeholders.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, ` +
        `$${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13})`
      )
      values.push(
        row.order_id,
        customerIdByUsername.get(row.username),
        row.order_date,
        row.delivered_date,
        row.amount,
        row.status,
        productIdByName.get(row.product_name),
        row.sku,
        marketplace,
        brand,
        row.payment_method,
        row.warehouse,
        voucherByOrder.get(row.order_id) ?? null
      )
    }
    const { rows } = await client.query(`
      INSERT INTO orders
        (order_id, customer_id, order_date, delivered_date, amount, status,
         product_id, sku, marketplace, brand, payment_method, warehouse, seller_voucher)
      VALUES ${placeholders.join(', ')}
      ON CONFLICT (order_id) DO NOTHING
      RETURNING order_id
    `, values)
    for (const r of rows) insertedIds.add(r.order_id)
  }
  return insertedIds
}

async function batchFillVouchers(client, existingOrders, voucherByOrder) {
  const withVoucher = existingOrders.filter(r => voucherByOrder.get(r.order_id) != null)
  for (let i = 0; i < withVoucher.length; i += BATCH_SIZE) {
    const batch = withVoucher.slice(i, i + BATCH_SIZE)
    const values = []
    const placeholders = []
    for (let r = 0; r < batch.length; r++) {
      const base = r * 2
      placeholders.push(`($${base + 1}::text, $${base + 2}::bigint)`)
      values.push(batch[r].order_id, voucherByOrder.get(batch[r].order_id))
    }
    await client.query(`
      UPDATE orders AS o
         SET seller_voucher = v.seller_voucher
        FROM (VALUES ${placeholders.join(', ')}) AS v(order_id, seller_voucher)
       WHERE o.order_id = v.order_id
    `, values)
  }
}

// Exports are pulled while orders are still on their way, so an order often
// arrives first as 'Dalam Pengiriman' and only in a later file as received
// or cancelled. Status only moves forward from 'Dalam Pengiriman'; an older
// file never moves an order back. A missing delivered date is filled, never replaced.
async function batchAdvanceOrders(client, existingOrders) {
  const updatedIds = new Set()
  for (let i = 0; i < existingOrders.length; i += BATCH_SIZE) {
    const batch = existingOrders.slice(i, i + BATCH_SIZE)
    const values = []
    const placeholders = []
    for (let r = 0; r < batch.length; r++) {
      const base = r * 3
      placeholders.push(`($${base + 1}::text, $${base + 2}::text, $${base + 3}::text)`)
      values.push(batch[r].order_id, batch[r].status, batch[r].delivered_date)
    }
    const { rows } = await client.query(`
      UPDATE orders AS o
         SET status = CASE WHEN o.status = 'Dalam Pengiriman' THEN v.status ELSE o.status END,
             delivered_date = COALESCE(NULLIF(o.delivered_date, ''), v.delivered_date)
        FROM (VALUES ${placeholders.join(', ')}) AS v(order_id, status, delivered_date)
       WHERE o.order_id = v.order_id
         AND ((o.status = 'Dalam Pengiriman' AND v.status != 'Dalam Pengiriman')
           OR (COALESCE(o.delivered_date, '') = '' AND v.delivered_date IS NOT NULL))
      RETURNING o.order_id
    `, values)
    for (const r of rows) updatedIds.add(r.order_id)
  }
  return updatedIds
}

async function batchUpdateCustomerStats(client, customerIds) {
  if (customerIds.length === 0) return
  for (let i = 0; i < customerIds.length; i += 2000) {
    const batch = customerIds.slice(i, i + 2000)
    await client.query(`
      UPDATE customers c SET
        total_orders    = COALESCE(s.total_orders, 0),
        total_spend     = COALESCE(s.total_spend, 0),
        last_order_date = s.last_order_date
      FROM (
        SELECT
          cid.id AS customer_id,
          COUNT(o.id) FILTER (WHERE o.status = 'Selesai') AS total_orders,
          COALESCE(SUM(o.amount) FILTER (WHERE o.status = 'Selesai'), 0) AS total_spend,
          MAX(o.delivered_date) FILTER (WHERE o.status = 'Selesai') AS last_order_date
        FROM UNNEST($1::int[]) AS cid(id)
        LEFT JOIN orders o ON o.customer_id = cid.id
        GROUP BY cid.id
      ) s
      WHERE c.id = s.customer_id
    `, [batch])
  }
}

// Every row of the export is one product line; orders keeps only the first.
// Re-uploading a file replaces the quantities it carries, including estimated lines.
async function batchUpsertOrderItems(client, itemList) {
  for (let i = 0; i < itemList.length; i += BATCH_SIZE) {
    const batch = itemList.slice(i, i + BATCH_SIZE)
    const values = []
    const placeholders = []
    for (let r = 0; r < batch.length; r++) {
      const item = batch[r]
      const base = r * 5
      placeholders.push(`($${base + 1}::text, $${base + 2}::int, $${base + 3}::text, $${base + 4}::int, $${base + 5}::bigint)`)
      values.push(item.order_id, item.product_id, item.sku, item.quantity, item.seller_discount)
    }
    await client.query(`
      INSERT INTO order_items (order_id, product_id, sku, quantity, estimated, seller_discount)
      SELECT v.order_id, v.product_id, v.sku, v.quantity, 0, v.seller_discount
      FROM (VALUES ${placeholders.join(', ')}) AS v(order_id, product_id, sku, quantity, seller_discount)
      WHERE EXISTS (SELECT 1 FROM orders o WHERE o.order_id = v.order_id)
      ON CONFLICT (order_id, product_id, sku) DO UPDATE SET
        quantity = EXCLUDED.quantity,
        estimated = 0,
        seller_discount = COALESCE(EXCLUDED.seller_discount, order_items.seller_discount)
    `, values)
  }
}

// ── Main export ─────────────────────────────────────────────────────────────

async function parseAndInsert(filePath, brand) {
  const start = Date.now()

  let workbook
  try {
    workbook = XLSX.readFile(filePath)
  } catch (e) {
    return { error: `Cannot read file: ${e.message}` }
  }

  // Detect marketplace and parse with DB column mappings
  let parsed = null
  if (workbook.SheetNames.includes('orders')) {
    parsed = readShopee(workbook.Sheets['orders'], await getMap('Shopee'))
  }
  if (!parsed && workbook.SheetNames.includes('OrderSKUList')) {
    parsed = readTikTok(workbook, await getMap('TikTokShop'))
  }
  if (!parsed) {
    return { error: 'Unrecognized file format. Expected Shopee or TikTok Shop export.' }
  }
  // Propagate column mapping errors
  if (parsed.error) return { error: parsed.error, missingFields: parsed.missingFields }

  const { rows, marketplace } = parsed

  // Every row of the file is filed under the brand picked on the upload
  // screen, so a file of the other brand would mix the two.
  const brandCheck = brandSplit.checkUploadBrand(rows, brand)
  if (!brandCheck.ok) return { error: brandCheck.error, detectedBrand: brandCheck.detected }

  // A blank buyer username would upsert every such row onto one shared
  // customer. See server/db/anonCustomers.js.
  for (const row of rows) {
    if (!row.username) row.username = anonUsername(row.order_id)
  }

  // Shopee repeats the order's voucher on every product line, so it is taken
  // once per order, never summed.
  const voucherByOrder = new Map()
  for (const row of rows) {
    if (row.seller_voucher == null) continue
    const prev = voucherByOrder.get(row.order_id)
    if (prev == null || row.seller_voucher > prev) voucherByOrder.set(row.order_id, row.seller_voucher)
  }

  // Deduplicate customers by username (last row wins for contact fields, matching sequential upsert).
  const customerByUsername = new Map()
  for (const row of rows) {
    customerByUsername.set(row.username, {
      username:       row.username,
      recipient_name: row.recipient_name,
      phone:          row.phone,
      city:           row.city,
      province:       row.province,
    })
  }

  // First product line per order_id defines the `orders` row; subsequent lines in the
  // same file are counted as skipped for `orders` but still written to `order_items`.
  const firstRowByOrder = new Map()
  for (const row of rows) {
    if (!firstRowByOrder.has(row.order_id)) {
      firstRowByOrder.set(row.order_id, row)
    }
  }
  const uniqueOrders = Array.from(firstRowByOrder.values())
  const duplicateLineCount = rows.length - uniqueOrders.length

  let added = 0
  let skipped = 0
  let updated = 0
  const errors = []
  let ledgerResult = null

  try {
    await withTransaction(async (client) => {
      const productIdByName = await batchEnsureProducts(client, rows.map(r => r.product_name))
      const customerIdByUsername = await batchUpsertCustomers(
        client,
        Array.from(customerByUsername.values()),
        marketplace,
        brand
      )

      // Guard against any order whose customer somehow failed to resolve
      const validOrders = []
      for (const row of uniqueOrders) {
        if (!customerIdByUsername.has(row.username)) {
          errors.push(`No customer found for username: ${row.username}`)
          skipped++
        } else {
          validOrders.push(row)
        }
      }

      // Ensure product IDs exist (fallback via productDim if needed)
      for (const row of validOrders) {
        if (!productIdByName.has(row.product_name)) {
          productIdByName.set(row.product_name, await productDim.getOrCreateProductId(client, row.product_name))
        }
      }

      const insertedOrderIds = await batchInsertOrders(
        client,
        validOrders,
        customerIdByUsername,
        productIdByName,
        voucherByOrder,
        marketplace,
        brand
      )

      added = insertedOrderIds.size
      const existingOrders = validOrders.filter(r => !insertedOrderIds.has(r.order_id))
      skipped += existingOrders.length + duplicateLineCount

      await batchFillVouchers(client, existingOrders, voucherByOrder)
      const updatedOrderIds = await batchAdvanceOrders(client, existingOrders)
      updated = updatedOrderIds.size

      const affectedCustomerIds = new Set()
      for (const row of validOrders) {
        if (insertedOrderIds.has(row.order_id) || updatedOrderIds.has(row.order_id)) {
          affectedCustomerIds.add(customerIdByUsername.get(row.username))
        }
      }
      await batchUpdateCustomerStats(client, Array.from(affectedCustomerIds))

      // The same product can appear on two rows of one order (two variants
      // sharing a name and SKU); their quantities add up.
      const items = new Map()
      for (const row of rows) {
        let productId = productIdByName.get(row.product_name)
        if (productId === undefined) {
          productId = await productDim.getOrCreateProductId(client, row.product_name)
          productIdByName.set(row.product_name, productId)
        }
        const key = row.order_id + '\u0000' + productId + '\u0000' + row.sku
        const prev = items.get(key)
        const discount = row.seller_discount ?? null
        if (!prev) {
          items.set(key, {
            order_id: row.order_id,
            product_id: productId,
            sku: row.sku,
            quantity: row.quantity,
            seller_discount: discount,
          })
        } else {
          prev.quantity = prev.quantity == null || row.quantity == null ? null : prev.quantity + row.quantity
          prev.seller_discount = prev.seller_discount == null || discount == null ? null : prev.seller_discount + discount
        }
      }
      await batchUpsertOrderItems(client, Array.from(items.values()))

      const ledger = retentionLedger.buildLedgerLines(rows, { platform: marketplace, brand })
      await retentionLedger.upsertLines(client, ledger.lines)
      ledgerResult = { lines: ledger.lines.length, skipped: ledger.skipped, hasGross: ledger.hasGross }

      await client.query(`
        INSERT INTO upload_log (imported_at, brand, marketplace, rows_added, rows_skipped, imported_by, duration_ms)
        VALUES (to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'), $1, $2, $3, $4, $5, $6)
      `, [brand, marketplace, added, skipped, 'system', Date.now() - start])
    })
  } catch (e) {
    return { error: `Import failed: ${e.message}` }
  }

  return { added, skipped, updated, errors, marketplace, retention: ledgerResult }
}

async function parsePreview(filePath) {
  let workbook
  try {
    workbook = XLSX.readFile(filePath)
  } catch (e) {
    return { error: `Cannot read file: ${e.message}` }
  }

  let parsed = null
  if (workbook.SheetNames.includes('orders')) {
    parsed = readShopee(workbook.Sheets['orders'], await getMap('Shopee'))
  }
  if (!parsed && workbook.SheetNames.includes('OrderSKUList')) {
    parsed = readTikTok(workbook, await getMap('TikTokShop'))
  }
  if (!parsed) return { error: 'Unrecognized file format.' }
  if (parsed.error) return { error: parsed.error, missingFields: parsed.missingFields }

  const { rows, marketplace } = parsed
  const dates = rows.map(r => r.order_date).filter(Boolean).sort()

  return {
    marketplace,
    detectedBrand: brandSplit.checkUploadBrand(rows, '').detected,
    rowCount: rows.length,
    completedCount: rows.filter(r => r.status === 'Selesai').length,
    dateStart: dates[0] || null,
    dateEnd: dates[dates.length - 1] || null,
    samples: rows.slice(0, 3).map(r => ({
      order_id:     r.order_id,
      username:     r.username ? r.username.slice(0, 8) + '***' : '',
      product_name: r.product_name,
      amount:       r.amount,
      order_date:   r.order_date,
    })),
  }
}

module.exports = { parseAndInsert, parsePreview }
