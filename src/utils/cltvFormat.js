// Format angka bersama halaman CLTV dan tabnya. Port dari
// fairtrack-lead src/lib/cltvFormat.ts (renderer-only).

export function cltvRupiah(n) {
  if (n == null || Number.isNaN(n)) return '—'
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(n)
}

export function cltvPct(n, digits = 1) {
  return n == null ? '—' : (n * 100).toFixed(digits).replace('.', ',') + '%'
}

export function cltvMonthLabel(ym) {
  const [y, m] = String(ym).split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
}

export const CLTV_STATUS_LABEL = {
  baru: 'Baru',
  aktif: 'Aktif',
  telat: 'Telat repeat',
  berhenti: 'Berhenti (>180 hari)',
}
