// Empat daftar "Berpotensi" untuk renderer (ESM). Cermin dari db/cltvUpside.js
// (CommonJS, yang meng-compile predikatnya jadi SQL). Label, deskripsi, dan
// kunci urut harus sama supaya UI menampilkan apa yang daftar SQL hasilkan.

export const UPSIDE_LISTS = {
  telat_repeat: {
    label: 'Telat repeat',
    description: 'Sudah 2+ kali beli, jarak dari order terakhir melewati jarak biasanya, belum 180 hari.',
    sortKey: 'cltv_to_date', sortDir: 'desc', sortLabel: 'CLTV sampai hari ini, terbesar dulu',
  },
  bawah_kelompok: {
    label: 'Di bawah kelompok',
    description: 'CLTV 12 bulan lebih dari 50% di bawah customer sejenis (bulan order pertama, kota, jumlah beli sama). Hanya customer yang sudah genap 12 bulan.',
    sortKey: 'peer_gap', sortDir: 'asc', sortLabel: 'selisih dari kelompok, terjauh dulu',
  },
  kandidat_order_2: {
    label: 'Kandidat order ke-2',
    description: 'Baru sekali beli, order pertama 14–90 hari lalu.',
    sortKey: 'first_order_value', sortDir: 'desc', sortLabel: 'nilai order pertama, terbesar dulu',
  },
  bernilai_melambat: {
    label: 'Bernilai tinggi melambat',
    description: '20% customer dengan CLTV tertinggi, belum beli lagi lebih dari 1,5× jarak belinya sendiri, belum 180 hari.',
    sortKey: 'cltv_to_date', sortDir: 'desc', sortLabel: 'CLTV sampai hari ini, terbesar dulu',
  },
}

export const UPSIDE_KINDS = ['telat_repeat', 'bawah_kelompok', 'kandidat_order_2', 'bernilai_melambat']
