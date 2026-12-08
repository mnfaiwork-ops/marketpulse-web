const XLSX = require('xlsx')

// ── Formatters ──────────────────────────────────────────────────────────────

// 252000 → 'Rp 252.000'   1250000 → 'Rp 1.250.000'
function formatRupiah(amount) {
  const num = parseInt(amount, 10) || 0
  const str = num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `Rp ${str}`
}

// 'YYYY-MM-DD HH:MM' → 'DD/MM/YYYY'
function formatDate(dateStr) {
  if (!dateStr) return ''
  const datePart = String(dateStr).split(' ')[0]
  const [y, m, d] = datePart.split('-')
  if (!y || !m || !d) return dateStr
  return `${d}/${m}/${y}`
}

// Mirrors GRAD_REASON_LABEL in src/screens/Onboarding.jsx
const GRAD_REASON_LABEL = {
  all_complete:            'Selesai 3 Checkpoint',
  repeat_purchase:         'Repeat Purchase',
  superseded_by_new_order: 'Pembelian Baru',
}

// ── Export ──────────────────────────────────────────────────────────────────

/**
 * Writes the "Active" onboarding tab .xlsx to filePath.
 * Each row is a single-checkpoint `db/onboarding.js`'s unified `getList()`
 * row: username, recipient_name, city, province, marketplace, brand, product_name,
 * order_id, due_date, days_until_due, total_orders, total_spend — scoped to exactly
 * one checkpoint bucket (Just Sent / 14 Hari / 28 Hari), matching the on-screen table.
 *
 * @param {object[]} rows
 * @param {string}   filePath  absolute path from Electron save dialog
 * @returns {{ saved: true, path: string } | { error: string }}
 */
function exportActiveXlsx(rows, filePath) {
  const headers = [
    'No',
    'Username',
    'Recipient',
    'Kota',
    'Provinsi',
    'Marketplace',
    'Brand',
    'Product',
    'Order ID',
    'Tanggal Jatuh Tempo',
    'Hari',
    'Total Order (All Time)',
    'Total Spend (All Time)',
  ]

  if (!rows || !Array.isArray(rows)) {
    throw new Error('Data tidak ditemukan. rows = ' + JSON.stringify(rows))
  }
  if (rows.length === 0) {
    throw new Error('Tidak ada data untuk diekspor')
  }

  const data = rows.map((row, i) => [
    i + 1,
    row.username        || '',
    row.recipient_name  || '',
    row.city             || '',
    row.province         || '',
    row.marketplace       || '',
    row.brand             || '',
    row.product_name      || '',
    row.order_id          || '',
    formatDate(row.due_date),
    row.days_until_due   ?? '',
    row.total_orders      ?? 0,
    formatRupiah(row.total_spend),
  ])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])

  ws['!cols'] = [
    { wch: 4  }, // No
    { wch: 22 }, // Username
    { wch: 20 }, // Recipient
    { wch: 18 }, // Kota
    { wch: 18 }, // Provinsi
    { wch: 13 }, // Marketplace
    { wch: 10 }, // Brand
    { wch: 26 }, // Product
    { wch: 24 }, // Order ID
    { wch: 16 }, // Tanggal Jatuh Tempo
    { wch: 8  }, // Hari
    { wch: 20 }, // Total Order (All Time)
    { wch: 22 }, // Total Spend (All Time)
  ]

  // Freeze header row
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Onboarding')

  try {
    const fs = require('fs')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    fs.writeFileSync(filePath, buffer)
    if (!fs.existsSync(filePath)) throw new Error('File tidak tersimpan: ' + filePath)
    const size = fs.statSync(filePath).size
    if (size === 0) throw new Error('File tersimpan tapi kosong: ' + filePath)
    return { saved: true, path: filePath }
  } catch (e) {
    return { error: e.message }
  }
}

/**
 * Writes the "Graduated" onboarding tab .xlsx to filePath.
 * Each row is a `journey.getGraduatedList()` row: customer_id, graduated_at,
 * graduated_reason, username, brand, marketplace, total_orders. This is a
 * narrower row shape than the Active tab -- no CP-level detail, no
 * city/province/spend.
 *
 * @param {object[]} rows
 * @param {string}   filePath  absolute path from Electron save dialog
 * @returns {{ saved: true, path: string } | { error: string }}
 */
function exportGraduatedXlsx(rows, filePath) {
  const headers = [
    'No',
    'Username',
    'Marketplace',
    'Brand',
    'Total Pesanan',
    'Lulus Pada',
    'Sebab Lulus',
  ]

  if (!rows || !Array.isArray(rows)) {
    throw new Error('Data tidak ditemukan. rows = ' + JSON.stringify(rows))
  }
  if (rows.length === 0) {
    throw new Error('Tidak ada data untuk diekspor')
  }

  const data = rows.map((row, i) => [
    i + 1,
    row.username       || '',
    row.marketplace     || '',
    row.brand           || '',
    row.total_orders    ?? 0,
    formatDateTime(row.graduated_at),
    GRAD_REASON_LABEL[row.graduated_reason] || row.graduated_reason || '',
  ])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])

  ws['!cols'] = [
    { wch: 4  }, // No
    { wch: 22 }, // Username
    { wch: 13 }, // Marketplace
    { wch: 10 }, // Brand
    { wch: 14 }, // Total Pesanan
    { wch: 18 }, // Lulus Pada
    { wch: 22 }, // Sebab Lulus
  ]

  // Freeze header row
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Graduated')

  try {
    const fs = require('fs')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    fs.writeFileSync(filePath, buffer)
    if (!fs.existsSync(filePath)) throw new Error('File tidak tersimpan: ' + filePath)
    const size = fs.statSync(filePath).size
    if (size === 0) throw new Error('File tersimpan tapi kosong: ' + filePath)
    return { saved: true, path: filePath }
  } catch (e) {
    return { error: e.message }
  }
}

function exportCustomersXlsx(rows, filePath) {
  const headers = [
    'No', 'Username', 'Nama Penerima', 'No. Telepon',
    'Kota', 'Provinsi', 'Marketplace', 'Brand',
    'RFM Segment', 'Tanggal Order Terakhir', 'Total Order', 'Total Spend',
  ]

  const data = rows.map((row, i) => [
    i + 1,
    row.username,
    row.recipient_name || '',
    row.phone          || '',
    row.city           || '',
    row.province       || '',
    row.marketplace    || '',
    row.brand          || '',
    row.segment        || '',
    formatDate(row.last_order_date),
    row.total_orders   ?? 0,
    formatRupiah(row.total_spend),
  ])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
  ws['!cols'] = [
    { wch: 4  }, { wch: 22 }, { wch: 26 }, { wch: 16 },
    { wch: 22 }, { wch: 20 }, { wch: 13 }, { wch: 10 },
    { wch: 17 }, { wch: 18 }, { wch: 12 }, { wch: 16 },
  ]
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Customers')

  try {
    const fs = require('fs')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    fs.writeFileSync(filePath, buffer)
    if (!fs.existsSync(filePath)) throw new Error('File tidak tersimpan: ' + filePath)
    const size = fs.statSync(filePath).size
    if (size === 0) throw new Error('File tersimpan tapi kosong: ' + filePath)
    return { saved: true, path: filePath, count: rows.length }
  } catch(e) {
    return { error: e.message }
  }
}

function formatDateTime(dateStr) {
  if (!dateStr) return ''
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  const str = String(dateStr)
  const [datePart, timePart] = str.split(' ')
  const [y, m, d] = datePart.split('-')
  if (!y || !m || !d) return dateStr
  const timeShort = timePart ? timePart.slice(0, 5) : ''
  return `${parseInt(d,10)} ${months[parseInt(m,10)-1]} ${y}${timeShort ? ' ' + timeShort : ''}`
}

// Each row is a `journey.getContactHistory()` row -- one row per contact
// event (flattened from cp1/cp2/cp3 columns via UNION ALL), not one row per
// customer: customer_id, username, marketplace, brand, checkpoint (1/2/3),
// status, contacted_at, notes, updated_by.
function exportContactHistoryXlsx(rows, filePath) {
  const headers = [
    'No', 'Username', 'Marketplace', 'Brand',
    'Sumber', 'Checkpoint', 'Status', 'Dikontak Pada', 'Catatan', 'Oleh',
  ]

  if (!rows || !Array.isArray(rows)) {
    throw new Error('Data tidak ditemukan. rows = ' + JSON.stringify(rows))
  }
  if (rows.length === 0) {
    throw new Error('Tidak ada data untuk diekspor')
  }

  const data = rows.map((row, i) => [
    i + 1,
    row.username     || '',
    row.marketplace  || '',
    row.brand        || '',
    row.source       || '',
    // A Follow Up contact that satisfied no open checkpoint carries none.
    row.checkpoint ? `CP${row.checkpoint}` : '',
    row.status       || '',
    formatDateTime(row.contacted_at),
    row.notes        || '',
    row.updated_by   || '',
  ])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
  ws['!cols'] = [
    { wch: 4  }, { wch: 22 }, { wch: 13 }, { wch: 10 }, { wch: 12 },
    { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 30 }, { wch: 16 },
  ]
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Riwayat Kontak')

  try {
    const fs = require('fs')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    fs.writeFileSync(filePath, buffer)
    if (!fs.existsSync(filePath)) throw new Error('File tidak tersimpan: ' + filePath)
    const size = fs.statSync(filePath).size
    if (size === 0) throw new Error('File tersimpan tapi kosong: ' + filePath)
    return { saved: true, path: filePath }
  } catch(e) {
    return { error: e.message }
  }
}

function exportFollowupXlsx(rows, filePath) {
  const headers = [
    'No', 'Prioritas', 'Username', 'Order ID', 'Nama Penerima', 'Kota', 'Marketplace', 'Brand',
    'RFM Segment', 'Stage Onboarding', 'Inisiatif Sales',
    'Tanggal Order Terakhir', 'Kontak Terakhir', 'Sumber Kontak Terakhir',
    'Total Order', 'Total Spend', 'Status Follow Up', 'Catatan', 'Diupdate Oleh',
  ]

  if (!rows || !Array.isArray(rows)) {
    throw new Error('Data tidak ditemukan. rows = ' + JSON.stringify(rows))
  }
  if (rows.length === 0) {
    throw new Error('Tidak ada data untuk diekspor')
  }

  const data = rows.map((row, i) => [
    i + 1,
    row.priority ? 'P' + row.priority : '',
    row.username        || '',
    row.last_order_id    || '',
    row.recipient_name   || '',
    row.city             || '',
    row.marketplace      || '',
    row.brand            || '',
    row.segment           || '',
    row.onboarding_stage  || '',
    row.sales_initiative  || 'Hard Selling',
    formatDate(row.last_order_date),
    row.last_contacted ? formatDateTime(row.last_contacted) : 'Belum pernah',
    row.last_contact_source || '',
    row.total_orders     ?? 0,
    formatRupiah(row.total_spend),
    row.followup_status  || 'Belum Di Follow Up',
    row.followup_notes   || '',
    row.followup_updated_by || '',
  ])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])

  ws['!cols'] = [
    { wch: 4  }, // No
    { wch: 9  }, // Prioritas
    { wch: 22 }, // Username
    { wch: 24 }, // Order ID
    { wch: 22 }, // Nama Penerima
    { wch: 18 }, // Kota
    { wch: 13 }, // Marketplace
    { wch: 10 }, // Brand
    { wch: 12 }, // RFM Segment
    { wch: 16 }, // Stage Onboarding
    { wch: 16 }, // Inisiatif Sales
    { wch: 18 }, // Tanggal Order Terakhir
    { wch: 18 }, // Kontak Terakhir
    { wch: 20 }, // Sumber Kontak Terakhir
    { wch: 12 }, // Total Order
    { wch: 16 }, // Total Spend
    { wch: 18 }, // Status Follow Up
    { wch: 28 }, // Catatan
    { wch: 16 }, // Diupdate Oleh
  ]

  ws['!freeze'] = { xSplit: 0, ySplit: 1 }

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Follow Up')

  try {
    const fs = require('fs')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    fs.writeFileSync(filePath, buffer)
    if (!fs.existsSync(filePath)) throw new Error('File tidak tersimpan: ' + filePath)
    const size = fs.statSync(filePath).size
    if (size === 0) throw new Error('File tersimpan tapi kosong: ' + filePath)
    return { saved: true, path: filePath }
  } catch (e) {
    return { error: e.message }
  }
}

function buildRepeatRevenueSheet(rows) {
  const headers = ['No', 'Tanggal', 'Shopee', 'TikTok Shop', 'Total', 'Repeat Orders']

  const data = rows.map((row, i) => [
    i + 1,
    row.date,
    formatRupiah(row.shopeeRevenue),
    formatRupiah(row.tiktokRevenue),
    formatRupiah(row.totalRevenue),
    row.shopeeOrders + row.tiktokOrders,
  ])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
  ws['!cols'] = [
    { wch: 4  }, // No
    { wch: 14 }, // Tanggal
    { wch: 18 }, // Shopee
    { wch: 18 }, // TikTok Shop
    { wch: 18 }, // Total
    { wch: 14 }, // Repeat Orders
  ]
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }
  return ws
}

/**
 * Writes a Revenue Repeat daily-table .xlsx with two sheets — one per
 * classification rule — so both can be reconciled from a single export.
 *
 * @param {{ marketplaceRows: object[], oursRows: object[] }} data  each array shaped like getDailyRepeatRevenue()'s rows
 * @param {string} filePath  absolute path from Electron save dialog
 * @returns {{ saved: true, path: string } | { error: string }}
 */
function exportRepeatRevenueXlsx({ marketplaceRows, oursRows }, filePath) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, buildRepeatRevenueSheet(marketplaceRows || []), 'Rule Marketplace')
  XLSX.utils.book_append_sheet(wb, buildRepeatRevenueSheet(oursRows || []), 'Rule Kita')

  try {
    const fs = require('fs')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    fs.writeFileSync(filePath, buffer)
    if (!fs.existsSync(filePath)) throw new Error('File tidak tersimpan: ' + filePath)
    const size = fs.statSync(filePath).size
    if (size === 0) throw new Error('File tersimpan tapi kosong: ' + filePath)
    return { saved: true, path: filePath }
  } catch (e) {
    return { error: e.message }
  }
}

function buildCsOnboardingSheet(rows, totals) {
  const headers = ['No', 'CS', 'Username', 'Role', 'Just Sent (H+0)', '14 Hari (H+14)', '28 Hari (H+28)', 'Total']

  const data = rows.map((row, i) => [
    i + 1, row.name, row.username, row.role, row.cp1, row.cp2, row.cp3, row.total,
  ])
  data.push(['', 'TOTAL', '', '', totals.cp1, totals.cp2, totals.cp3, totals.total])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
  ws['!cols'] = [{ wch: 4 }, { wch: 22 }, { wch: 16 }, { wch: 10 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 10 }]
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }
  return ws
}

function buildCsFollowUpSheet(rows, statuses, totals) {
  const headers = ['No', 'CS', 'Username', 'Role', ...statuses, 'Total']

  const data = rows.map((row, i) => [
    i + 1, row.name, row.username, row.role,
    ...statuses.map(s => row.byStatus[s] || 0),
    row.total,
  ])
  data.push(['', 'TOTAL', '', '', ...statuses.map(s => totals.byStatus[s] || 0), totals.total])

  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
  ws['!cols'] = [{ wch: 4 }, { wch: 22 }, { wch: 16 }, { wch: 10 }, ...statuses.map(() => ({ wch: 20 })), { wch: 10 }]
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }
  return ws
}

// One row per CS per month, in the order the tracker is filled. Percentages
// are left blank, not 0, where no target was set: 0% would read as "did
// nothing".
function buildCsMonthlyKpiSheet(rows) {
  const headers = [
    'Bulan', 'CS', 'Username',
    'Onboarding', 'Target Onboarding', '% Onboarding',
    'Follow Up', 'Target Follow Up', '% Follow Up',
    'Follow Up Existing', 'To do', 'Aktivitas To do', 'Dari data rekonstruksi',
  ]
  const data = rows.map(r => [
    r.month, r.name, r.username,
    r.onboarding, r.onboardingTarget ? r.onboardingTarget.value : '', r.onboardingPct ?? '',
    r.followUp, r.followUpTarget ? r.followUpTarget.value : '', r.followUpPct ?? '',
    r.followUpExisting, r.todo, r.todoActivity, r.rebuilt,
  ])
  const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
  ws['!cols'] = [{ wch: 9 }, { wch: 22 }, { wch: 14 }, { wch: 12 }, { wch: 18 }, { wch: 13 },
    { wch: 12 }, { wch: 17 }, { wch: 12 }, { wch: 18 }, { wch: 8 }, { wch: 15 }, { wch: 22 }]
  ws['!freeze'] = { xSplit: 0, ySplit: 1 }
  return ws
}

/**
 * Writes the Performa CS tables to .xlsx. The first sheet is the monthly KPI
 * table the tracker is filled from; the rest are one sheet per surface,
 * because checkpoints are counted per checkpoint and To do per status, so
 * they have no shared column layout to merge into a single sheet.
 *
 * @param {object} data  shaped like db/csPerformance.js getCsPerformance(),
 *                       plus `monthly` from getMonthlyKpi()
 * @param {string} filePath  absolute path from Electron save dialog
 * @returns {{ saved: true, path: string } | { error: string }}
 */
function exportCsPerformanceXlsx(data, filePath) {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, buildCsMonthlyKpiSheet(data.monthly || []), 'KPI Bulanan')
  XLSX.utils.book_append_sheet(wb, buildCsOnboardingSheet(data.onboarding.rows, data.onboarding.totals), 'Onboarding New')
  XLSX.utils.book_append_sheet(wb, buildCsOnboardingSheet(data.followUpExisting.rows, data.followUpExisting.totals), 'Follow Up Existing')
  XLSX.utils.book_append_sheet(wb, buildCsFollowUpSheet(data.followUp.rows, data.followUp.statuses, data.followUp.totals), 'To do')

  try {
    const fs = require('fs')
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    fs.writeFileSync(filePath, buffer)
    if (!fs.existsSync(filePath)) throw new Error('File tidak tersimpan: ' + filePath)
    const size = fs.statSync(filePath).size
    if (size === 0) throw new Error('File tersimpan tapi kosong: ' + filePath)
    return { saved: true, path: filePath }
  } catch (e) {
    return { error: e.message }
  }
}


/**
 * Units per SKU: a summary sheet with each SKU's forecast, and a daily sheet
 * with one column per day of the range followed by the forecast days.
 *
 * @param {object} data  shaped like db/products.js getSkuUnits()
 * @param {string} filePath  absolute path from Electron save dialog
 */
function exportSkuUnitsXlsx(data, filePath) {
  if (data.error) return { error: data.error }
  const wb = XLSX.utils.book_new()
  const r = n => (n === null || n === undefined ? '' : n)

  const summary = [
    ['SKU', 'Produk', 'Unit periode', 'Rata-rata/hari (28 hari)', 'Unit hari terakhir',
      'Forecast 7 hari', 'Kisaran 7 hari', 'Forecast 14 hari', 'Kisaran 14 hari', '% unit perkiraan'],
    ...data.skus.map(x => [
      x.sku, x.productName, x.units, r(x.level), x.lastDayUnits,
      r(x.forecast7), x.forecast7 === null ? '' : `${x.low7}-${x.high7}`,
      r(x.forecast14), x.forecast14 === null ? '' : `${x.low14}-${x.high14}`,
      Math.round(x.estimatedShare * 100),
    ]),
  ]
  const ws1 = XLSX.utils.aoa_to_sheet(summary)
  ws1['!cols'] = [{ wch: 18 }, { wch: 48 }, { wch: 12 }, { wch: 22 }, { wch: 16 }, { wch: 14 }, { wch: 14 }, { wch: 15 }, { wch: 15 }, { wch: 16 }]
  ws1['!freeze'] = { xSplit: 0, ySplit: 1 }
  XLSX.utils.book_append_sheet(wb, ws1, 'Per SKU')

  const daily = [
    ['SKU', 'Produk', ...data.dates, ...data.forecastDates.map(d => `Forecast ${d}`)],
    ...data.skus.map(x => [
      x.sku, x.productName,
      ...x.days.map(r),
      ...data.forecastDates.map((_, i) => r(x.forecastDays[i])),
    ]),
  ]
  const ws2 = XLSX.utils.aoa_to_sheet(daily)
  ws2['!cols'] = [{ wch: 18 }, { wch: 40 }, ...data.dates.map(() => ({ wch: 11 })), ...data.forecastDates.map(() => ({ wch: 19 }))]
  ws2['!freeze'] = { xSplit: 2, ySplit: 1 }
  XLSX.utils.book_append_sheet(wb, ws2, 'Harian')

  try {
    const fs = require('fs')
    fs.writeFileSync(filePath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) throw new Error('File tidak tersimpan: ' + filePath)
    return { saved: true, path: filePath }
  } catch (e) {
    return { error: e.message }
  }
}

const REDEMPTION_STATUS_LABEL = {
  voucher: 'Pakai voucher CP3',
  reorder_untracked: 'Order lagi di TikTok, voucher tidak terlacak',
  reorder_unknown: 'Order lagi, voucher tidak bisa dinilai',
  reorder_no_voucher: 'Order lagi, tanpa voucher CP3',
  pending: 'Belum order',
  none: 'Tidak order',
}
const REDEMPTION_REASON_LABEL = { no_data: 'data voucher belum ada' }
const REDEMPTION_TYPE_LABEL = {
  1: 'P1 · Order ke-2',
  2: 'P2 · Sudah 3+ order',
  3: 'P3 · Baru',
  4: 'P4 · Baru, jarang beli ulang',
}

function exportRedemptionXlsx(data, filePath) {
  if (data.error) return { error: data.error }
  const wb = XLSX.utils.book_new()
  const r = n => (n === null || n === undefined ? '' : n)

  const customers = [
    ['Username', 'Marketplace', 'CS', 'Tgl kontak (WIB)', 'Status', 'Keterangan', 'Order berikut',
      'Tgl order', 'Jarak (hari)', 'Voucher terdeteksi', 'Nilai order', 'Order dalam jendela', 'GMV dalam jendela',
      'Checkpoint', 'Tipe customer'],
    ...data.customers.map(c => [
      c.username, c.marketplace, c.cs || '—', c.sentAt, REDEMPTION_STATUS_LABEL[c.status],
      c.reason ? REDEMPTION_REASON_LABEL[c.reason] : '', r(c.orderId), r(c.orderDate), r(c.daysAfter),
      r(c.detectedVoucher), r(c.amount), c.ordersInWindow, c.gmvInWindow,
      'CP' + c.cp, REDEMPTION_TYPE_LABEL[c.priority],
    ]),
  ]
  const ws1 = XLSX.utils.aoa_to_sheet(customers)
  ws1['!cols'] = [{ wch: 22 }, { wch: 12 }, { wch: 10 }, { wch: 19 }, { wch: 34 }, { wch: 22 }, { wch: 22 },
    { wch: 17 }, { wch: 12 }, { wch: 17 }, { wch: 13 }, { wch: 18 }, { wch: 17 }, { wch: 11 }, { wch: 28 }]
  ws1['!freeze'] = { xSplit: 0, ySplit: 1 }
  XLSX.utils.book_append_sheet(wb, ws1, 'Customer')

  const head = ['Terkirim', 'Order lagi', '% order lagi', 'Pakai voucher (Shopee)', 'Order lagi TikTok (voucher tidak terlacak)',
    'Tidak bisa dinilai', 'Tanpa voucher CP3', 'Belum order', 'Tidak order', 'GMV order lagi']
  const nums = t => [t.sent, t.reordered, r(t.reorderRate), t.voucher, t.reorderUntracked,
    t.reorderUnknown, t.reorderNoVoucher, t.pending, t.none, t.gmvReorder]

  const ws2 = XLSX.utils.aoa_to_sheet([
    ['Bulan kontak', 'Marketplace', ...head, 'Jendela selesai'],
    ...data.byMonth.map(m => [m.month, m.marketplace, ...nums(m), m.windowClosesOn]),
  ])
  XLSX.utils.book_append_sheet(wb, ws2, 'Per bulan')

  const ws3 = XLSX.utils.aoa_to_sheet([
    ['CS', ...head],
    ...data.byCs.map(c => [c.cs, ...nums(c)]),
  ])
  XLSX.utils.book_append_sheet(wb, ws3, 'Per CS')

  const ws4 = XLSX.utils.aoa_to_sheet([
    ['Tipe customer', ...head],
    ...data.byType.map(p => [REDEMPTION_TYPE_LABEL[p.priority], ...nums(p)]),
  ])
  XLSX.utils.book_append_sheet(wb, ws4, 'Per tipe')

  try {
    const fs = require('fs')
    fs.writeFileSync(filePath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size === 0) throw new Error('File tidak tersimpan: ' + filePath)
    return { saved: true, path: filePath }
  } catch (e) {
    return { error: e.message }
  }
}

module.exports = { exportRedemptionXlsx, exportSkuUnitsXlsx, exportActiveXlsx, exportGraduatedXlsx, exportCustomersXlsx, exportContactHistoryXlsx, exportFollowupXlsx, exportRepeatRevenueXlsx, exportCsPerformanceXlsx }
