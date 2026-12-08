// Aritmetika CLTV yang murni — tidak menyentuh DB maupun React, jadi bisa
// diuji langsung. Port dari fairtrack-lead src/lib/cltvMath.ts.
//
// Satuan uang di sini REAL (rupiah), bukan sen: orders.amount di MarketPulse
// sudah rupiah bulat, dan rumusnya semua relatif (rata-rata, selisih), jadi
// tidak ada bedanya yang perlu dinormalisasi.

// ── Ringkasan tren cohort ─────────────────────────────────────────────────────

// Baris diurutkan menaik per bulan. Window NULL berarti cohort bulan itu belum
// genap matang, jadi bulan NON-null terbaru yang jadi headline, bukan bulan terbaru.
function summarizeTrend(rows) {
  const mature = rows.filter(r => r.cltv_12m != null && r.freq_12m != null && r.aov_12m != null)
  const last = mature[mature.length - 1]
  const prev = mature.slice(-4, -1)
  const repeat = rows.filter(r => r.repeat_3m != null)
  const lastRepeat = repeat[repeat.length - 1]
  return {
    latest12m: last ? { month: last.month, cltv: last.cltv_12m, freq: last.freq_12m, aov: last.aov_12m } : null,
    prev12mAvg: prev.length > 0 ? prev.reduce((s, r) => s + r.cltv_12m, 0) / prev.length : null,
    latestRepeat3m: lastRepeat ? { month: lastRepeat.month, rate: lastRepeat.repeat_3m } : null,
  }
}

// Menggabungkan beberapa bulan cohort jadi satu, dibobot oleh jumlah customer dan
// pembelian, supaya bulan kecil tidak menggeser angka gabungan. Bulan tanpa nilai
// 12 bulan yang matang diabaikan.
function poolMonths(rows) {
  let customers = 0, purchases = 0, value = 0
  for (const r of rows) {
    if (r.cltv_12m == null || r.freq_12m == null || r.aov_12m == null) continue
    customers += r.customers
    const p = r.freq_12m * r.customers
    purchases += p
    value += r.aov_12m * p
  }
  if (customers === 0 || purchases === 0) return null
  return { customers, freq: purchases / customers, aov: value / purchases, cltv: value / customers }
}

// CLTV-12 = pembelian per customer (freq) x nilai per pembelian (aov). Perubahan
// terbagi tepat jadi porsi frekuensi (dinilai aov lama) dan porsi aov (dihitung di freq baru).
function decomposeCltvChange(base, recent) {
  const fromFrequency = (recent.freq - base.freq) * base.aov
  const fromAov = (recent.aov - base.aov) * recent.freq
  return { total: recent.freq * recent.aov - base.freq * base.aov, fromFrequency, fromAov }
}

// ── Simulator ────────────────────────────────────────────────────────────────

const MIN_GAP_DAYS = 7

// Proyeksi sengaja sederhana & bisa dijelaskan, diberi label "perkiraan" di UI:
// - beli lagi lebih banyak: repeatPts poin persen customer pindah dari v1 ke v2;
// - jarak lebih pendek: pembelian tiap repeater setelah yang pertama dikali
//   gap / (gap - shorter), gap baru di-floor 7 hari (floor aturan repeat sendiri).
function simulateCltv(inp, change) {
  const baseline = (1 - inp.p2) * inp.v1 + inp.p2 * inp.v2
  const p2 = Math.min(1, Math.max(0, inp.p2 + change.repeatPts / 100))
  const newGap = Math.max(MIN_GAP_DAYS, inp.gapDays - change.gapDaysShorter)
  const factor = inp.gapDays > 0 ? inp.gapDays / newGap : 1
  const v2 = inp.v2 + inp.repeatAov * Math.max(0, inp.repeatPurchases - 1) * (factor - 1)
  const projected = (1 - p2) * inp.v1 + p2 * v2
  return { baseline, projected, delta: projected - baseline }
}

// ── Pemeringkatan kelompok Kualitas Customer ─────────────────────────────────

// Di bawah sekian customer, rata-rata sebuah kelompok bergoyang karena satu-dua
// orang: dibuat pudar dan ditaruh paling bawah.
const MIN_GROUP_N = 30

// Kelompok besar dulu, lalu kecil. Di dalam tiap bagian: dimensi dengan urutan
// alami (band nilai) mempertahankannya lewat sort_key; kalau tidak, kelompok
// lebih besar dulu, seri menurut nama.
function rankQualityGroups(rows) {
  return rows
    .map(r => ({ ...r, small: r.customers < MIN_GROUP_N }))
    .sort((a, b) => {
      if (a.small !== b.small) return a.small ? 1 : -1
      if (a.sort_key != null && b.sort_key != null && a.sort_key !== b.sort_key) return a.sort_key - b.sort_key
      if (a.customers !== b.customers) return b.customers - a.customers
      return String(a.grp).localeCompare(String(b.grp))
    })
}

module.exports = {
  summarizeTrend, poolMonths, decomposeCltvChange, simulateCltv,
  rankQualityGroups, MIN_GROUP_N, MIN_GAP_DAYS,
}
