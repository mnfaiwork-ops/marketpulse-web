// Purchasing navigation: the pages, their category groups, and the saved
// collapsed state of the sidebar. Plain data and functions, no React, so the
// grouping and the storage fallback can be tested.

// Every page in this build. `note` is the subtitle shown in the Topbar.
export const FEATURES = [
  { id: 'ringkasan', label: 'Ringkasan', note: 'Ringkasan order dan brand dari file Purchasing.' },
  { id: 'analisis-produk', label: 'Analisis Produk', note: 'Semua SKU, diurutkan dari unit terbesar.' },
  { id: 'fast-moving', label: 'Fast Moving', note: 'SKU sepertiga teratas berdasarkan rata-rata unit per hari.' },
  { id: 'slow-moving', label: 'Slow Moving & Dead Stock', note: 'SKU sepertiga terbawah yang masih laku, dan SKU tanpa penjualan 56 hari (dead).' },
  { id: 'pergerakan', label: 'Pergerakan Produk', note: 'Unit keluar per bulan per brand, tanpa order batal. Bundle dihitung per komponen.' },
  { id: 'performa-sku', label: 'Performa per SKU', note: 'Unit, jumlah order, rasio batal, dan mix marketplace. Bundle dihitung per komponen. Omzet per SKU tidak tersedia di file ini.' },
  { id: 'forecast-brand', label: 'Forecast per Brand', note: 'Perkiraan unit 7 dan 14 hari ke depan, dengan range 20%-80%.' },
  { id: 'forecast-sku', label: 'Forecast per SKU', note: 'Diurutkan dari forecast 14 hari terbesar. SKU dengan kurang dari 14 hari data tidak tampil.' },
  { id: 'spike-alert', label: 'Spike & Alert', note: 'Rata-rata 7 hari terakhir dibanding 28 hari sebelumnya. Naik ≥ 2x atau turun ≤ 0,5x, minimal 10 unit.' },
  { id: 'stok', label: 'Stok & Coverage', note: 'Berapa bulan stok cukup. Butuh data stok dari PPIC.' },
  { id: 'import', label: 'Import Data', note: 'Pilih file .db dari tim Admin.' },
]

// Sidebar categories, in display order. Each page id appears in exactly one.
export const NAV_GROUPS = [
  { group: 'Utama', ids: ['ringkasan'] },
  { group: 'Analisis Penjualan', ids: ['analisis-produk', 'fast-moving', 'slow-moving', 'pergerakan', 'performa-sku'] },
  { group: 'Perencanaan & Stok', ids: ['forecast-brand', 'forecast-sku', 'spike-alert', 'stok'] },
  { group: 'Data', ids: ['import'] },
]

export const SIDEBAR_STORAGE_KEY = 'purchasing.sidebarCollapsed'

// Reads the saved collapsed flag. Any storage problem (missing, blocked, or a
// test without localStorage) means "expanded", the default.
export function readCollapsed(storage) {
  try {
    return Boolean(storage) && storage.getItem(SIDEBAR_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

// Saves the collapsed flag. Failures are ignored: the sidebar still works for
// this session, it just starts expanded next time.
export function writeCollapsed(storage, collapsed) {
  try {
    if (storage) storage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0')
  } catch {
    // ignore: storage is optional
  }
}
