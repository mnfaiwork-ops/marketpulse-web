// Field catalog + presets for the Segmentasi condition builder (renderer-only).
// Field ids are a stable format — conditions_json in the segments table
// stores these ids directly. Do not rename an existing id; add new ones.

export const FIELD_GROUPS = [
  { label: 'Pembelian', fields: [
    { id: 'brand_bought',     label: 'Brand yang Dibeli',        type: 'multi' },
    { id: 'brand_not_bought', label: 'Brand yang Belum Dibeli',  type: 'multi', fixedOp: true },
    { id: 'product_bought',   label: 'Produk yang Dibeli',       type: 'multi', fixedOp: true },
    { id: 'sku_not_bought',   label: 'SKU yang Belum Dibeli',    type: 'multi', fixedOp: true },
    { id: 'periode_beli',     label: 'Periode Pembelian',        type: 'period' },
    { id: 'jumlah_beli_min',  label: 'Jumlah Pembelian',         type: 'numeric', unit: 'pesanan' },
    { id: 'spend_min',        label: 'Total Spend',              type: 'numeric', unit: 'Rp' },
  ]},
  { label: 'Kontak', fields: [
    { id: 'periode_kontak',    label: 'Periode Kontak Terakhir', type: 'period' },
    { id: 'status_followup',   label: 'Status Follow Up',        type: 'multi' },
    { id: 'sales_initiative',  label: 'Inisiatif Sales',         type: 'multi' },
    { id: 'batas_kontak_shopee', label: 'Batas Kontak Shopee',   type: 'window', unit: 'hari sejak order terakhir' },
  ]},
  { label: 'Lokasi', fields: [
    { id: 'kota',     label: 'Kota',     type: 'multi' },
    { id: 'provinsi', label: 'Provinsi', type: 'multi' },
  ]},
  { label: 'Segmentasi', fields: [
    { id: 'rfm',         label: 'Kategori RFM', type: 'multi' },
    { id: 'marketplace', label: 'Marketplace',  type: 'multi' },
  ]},
  { label: 'CLTV', fields: [
    { id: 'cltv_status',         label: 'Status CLTV',            type: 'multi' },
    { id: 'cltv_12m',            label: 'CLTV 12 Bulan',          type: 'numeric', unit: 'Rp' },
    { id: 'cltv_to_date',        label: 'CLTV sampai Hari Ini',   type: 'numeric', unit: 'Rp' },
    { id: 'cltv_below_peer_pct', label: 'CLTV di Bawah Kelompok', type: 'numeric', unit: '%' },
  ]},
]

export const FIELD_BY_ID = Object.fromEntries(
  FIELD_GROUPS.flatMap(g => g.fields.map(f => [f.id, f]))
)

export const OPERATORS = {
  multi: [
    { v: 'in',  l: 'termasuk salah satu dari' },
    { v: 'nin', l: 'tidak termasuk' },
  ],
  period: [
    { v: 'last_n',  l: 'dalam X hari terakhir' },
    { v: 'older_n', l: 'lebih dari X hari lalu' },
    { v: 'between', l: 'antara tanggal' },
    { v: 'never',   l: 'belum pernah' },
  ],
  window: [
    { v: 'lte', l: 'Shopee maksimal' },
  ],
  numeric: [
    { v: 'gte',     l: 'lebih dari atau sama dengan' },
    { v: 'lte',     l: 'kurang dari atau sama dengan' },
    { v: 'gt',      l: 'lebih dari' },
    { v: 'lt',      l: 'kurang dari' },
    { v: 'between', l: 'antara' },
  ],
}

export function mkCond(field, operator, value) {
  return { id: 'c' + Math.random().toString(36).slice(2, 9), field, operator, value }
}

export const PRESET_SEGMENTS = [
  {
    id: 'preset-loyal-aktif',
    name: 'Loyal Aktif',
    is_preset: true,
    description: 'Pelanggan top — RFM Loyal yang masih aktif belanja.',
    logic: 'AND',
    conditions: [
      mkCond('rfm', 'in', ['Loyal']),
      mkCond('periode_beli', 'last_n', 30),
    ],
  },
  {
    id: 'preset-baru-bulan-ini',
    name: 'Pelanggan Baru Bulan Ini',
    is_preset: true,
    description: 'Pesanan pertama dalam 30 hari terakhir.',
    logic: 'AND',
    conditions: [
      mkCond('rfm', 'in', ['New']),
      mkCond('periode_beli', 'last_n', 30),
    ],
  },
  {
    id: 'preset-followup-segera',
    name: 'Perlu Follow Up Segera',
    is_preset: true,
    description: 'Belum dikontak >14 hari atau belum pernah sama sekali.',
    logic: 'OR',
    conditions: [
      mkCond('periode_kontak', 'older_n', 14),
      mkCond('periode_kontak', 'never', null),
    ],
  },
]
