// Empat daftar "Berpotensi". Tiap daftar ADALAH kondisi segmen: segmentEngine
// (db/segments.js) meng-compile `cltv_upside` dengan predikat di bawah, sehingga
// tab, segmen tersimpan, dan file To Do selalu berisi customer yang sama.
// Tidak ada akses DB di sini. Port dari fairtrack-lead src/lib/cltvUpside.ts.

// Predikat di-over customer_cltv alias `cl`.
const UPSIDE_LISTS = {
  telat_repeat: {
    label: 'Telat repeat',
    description: 'Sudah 2+ kali beli, jarak dari order terakhir melewati jarak biasanya, belum 180 hari.',
    predicate: `cl.status = 'telat'`,
    sortKey: 'cltv_to_date', sortDir: 'desc', sortLabel: 'CLTV sampai hari ini, terbesar dulu',
  },
  bawah_kelompok: {
    label: 'Di bawah kelompok',
    description: 'CLTV 12 bulan lebih dari 50% di bawah customer sejenis (bulan order pertama, kota, jumlah beli sama). Hanya customer yang sudah genap 12 bulan.',
    predicate: `cl.purchases_12m >= 2 AND cl.peer_gap_pct < -50`,
    sortKey: 'peer_gap', sortDir: 'asc', sortLabel: 'selisih dari kelompok, terjauh dulu',
  },
  kandidat_order_2: {
    label: 'Kandidat order ke-2',
    description: 'Baru sekali beli, order pertama 14–90 hari lalu.',
    predicate: `cl.status = 'baru'
      AND julianday(cl.as_of) - julianday(cl.first_order_at) BETWEEN 14 AND 90`,
    sortKey: 'first_order_value', sortDir: 'desc', sortLabel: 'nilai order pertama, terbesar dulu',
  },
  bernilai_melambat: {
    label: 'Bernilai tinggi melambat',
    description: "20% customer dengan CLTV tertinggi, belum beli lagi lebih dari 1,5× jarak belinya sendiri, belum 180 hari.",
    predicate: `cl.value_rank_pct < 0.2 AND cl.status <> 'berhenti'
      AND cl.median_gap_days IS NOT NULL AND cl.days_since_last > 1.5 * cl.median_gap_days`,
    sortKey: 'cltv_to_date', sortDir: 'desc', sortLabel: 'CLTV sampai hari ini, terbesar dulu',
  },
}

const UPSIDE_KINDS = ['telat_repeat', 'bawah_kelompok', 'kandidat_order_2', 'bernilai_melambat']

function upsideCondition(kind) {
  return { id: `cltv-upside-${kind}`, field: 'cltv_upside', operator: 'eq', value: kind }
}

function isUpsideKind(v) {
  return typeof v === 'string' && UPSIDE_KINDS.includes(v)
}

// Nilai yang hilang selalu pindah ke bawah di kedua arah, jadi customer tanpa
// angka tidak pernah muncul di puncak daftar.
function sortUpsideRows(kind, rows) {
  const { sortKey, sortDir } = UPSIDE_LISTS[kind]
  const sign = sortDir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = a[sortKey], y = b[sortKey]
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return (x - y) * sign
  })
}

// "Ambil N teratas": kosong, nol, negatif, atau bukan angka berarti seluruh daftar.
function applyLimit(rows, limit) {
  if (limit == null || !Number.isFinite(limit)) return rows
  const n = Math.floor(limit)
  return n <= 0 ? rows : rows.slice(0, n)
}

function parseLimit(text) {
  const n = Number(String(text).replace(/[.,\s]/g, ''))
  return String(text).trim() === '' || !Number.isFinite(n) || n <= 0 ? null : Math.floor(n)
}

module.exports = {
  UPSIDE_LISTS, UPSIDE_KINDS, upsideCondition, isUpsideKind,
  sortUpsideRows, applyLimit, parseLimit,
}
