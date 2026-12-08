// Renderer-side display helpers. ESM — no Node.js deps.

const ID_MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']

// 252000 → 'Rp 252.000'
export function formatRupiah(amount) {
  const num = parseInt(amount, 10) || 0
  return 'Rp ' + num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

// Compact for KPI cards: 1250000 → 'Rp 1,25jt'  |  252000 → 'Rp 252rb'
export function formatRupiahShort(amount) {
  const num = parseInt(amount, 10) || 0
  if (num >= 1_000_000_000)
    return `Rp ${(num / 1_000_000_000).toFixed(1).replace('.', ',')}M`
  if (num >= 1_000_000)
    return `Rp ${(num / 1_000_000).toFixed(1).replace('.', ',')}jt`
  if (num >= 1_000)
    return `Rp ${Math.round(num / 1_000)}rb`
  return `Rp ${num}`
}

// 'YYYY-MM-DD HH:MM' or 'YYYY-MM-DD' → '15 Jan 2024'
export function formatIdDate(dateStr) {
  if (!dateStr) return '—'
  const datePart = String(dateStr).split(' ')[0]
  const [y, m, d] = datePart.split('-')
  if (!y || !m || !d) return String(dateStr)
  const month = ID_MONTHS[parseInt(m, 10) - 1] ?? m
  return `${parseInt(d, 10)} ${month} ${y}`
}

// Integer days from dateStr to today. Returns null if unparseable.
export function daysSince(dateStr) {
  if (!dateStr) return null
  const datePart = String(dateStr).split(' ')[0]
  const then = new Date(datePart)
  if (isNaN(then.getTime())) return null
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  then.setHours(0, 0, 0, 0)
  return Math.floor((now - then) / 86_400_000)
}

// '081234567890' → '0812••••90'
export function maskPhone(phone) {
  if (!phone) return '—'
  const s = String(phone).replace(/\D/g, '')
  if (s.length <= 6) return s
  return s.slice(0, 4) + '••••' + s.slice(-2)
}

// 'Budi Santoso' → 'Budi S•••••••'
export function maskName(name) {
  if (!name) return '—'
  const parts = String(name).trim().split(' ')
  return parts
    .map((p, i) => i === 0 ? p : p[0] + '•'.repeat(Math.max(p.length - 1, 1)))
    .join(' ')
}

// Pluralise order count for display
export function orderLabel(n) {
  return `${n} order${n !== 1 ? 's' : ''}`
}
