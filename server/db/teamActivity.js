// server/db/teamActivity.js
const { getPool } = require('./pool')

function isRunner(x) {
  return x && typeof x.query === 'function'
}

function localDateSql(col) {
  const ts = `CASE WHEN ${col} ~ '(Z|z|[+-][0-9]{2}:?[0-9]{2})$' THEN ${col}::timestamptz ELSE (${col}::timestamp AT TIME ZONE 'UTC') END`
  return `to_char((${ts}) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')`
}

function normalizeFilter(v) {
  return (!v || v === 'All') ? 'All' : v
}

function pad2(n) {
  return String(n).padStart(2, '0')
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate()
}

async function getDailyTeamActivity(dbOrOpts, maybeOpts) {
  const runner = isRunner(dbOrOpts) ? dbOrOpts : getPool()
  const { year, month, brand, marketplace } = (isRunner(dbOrOpts) ? maybeOpts : dbOrOpts) || {}

  const y = Number(year), m = Number(month)
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error('Invalid year: ' + year)
  if (!Number.isInteger(m) || m < 1 || m > 12) throw new Error('Invalid month: ' + month)
  const totalDays = daysInMonth(y, m)
  const monthStart = `${y}-${pad2(m)}-01`
  const monthEnd = `${y}-${pad2(m)}-${pad2(totalDays)}`

  const normBrand = normalizeFilter(brand)
  const normMarketplace = normalizeFilter(marketplace)

  const { rows: onboardingRows } = await runner.query(
    `SELECT day, COUNT(*) AS count FROM (
       SELECT ${localDateSql('j.cp1_contacted_at')} AS day
       FROM onboarding_journey j JOIN customers c ON c.id = j.customer_id
       WHERE j.is_new = 1 AND j.cp1_contacted_at IS NOT NULL AND j.cp1_contacted_at != ''
         AND j.cp1_updated_by IS NOT NULL AND j.cp1_updated_by != ''
         AND ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
       UNION ALL
       SELECT ${localDateSql('j.cp2_contacted_at')} AS day
       FROM onboarding_journey j JOIN customers c ON c.id = j.customer_id
       WHERE j.is_new = 1 AND j.cp2_contacted_at IS NOT NULL AND j.cp2_contacted_at != ''
         AND j.cp2_updated_by IS NOT NULL AND j.cp2_updated_by != ''
         AND ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
       UNION ALL
       SELECT ${localDateSql('j.cp3_contacted_at')} AS day
       FROM onboarding_journey j JOIN customers c ON c.id = j.customer_id
       WHERE j.is_new = 1 AND j.cp3_contacted_at IS NOT NULL AND j.cp3_contacted_at != ''
         AND j.cp3_updated_by IS NOT NULL AND j.cp3_updated_by != ''
         AND ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
     ) sub
     WHERE day BETWEEN $3 AND $4
     GROUP BY day`,
    [normBrand, normMarketplace, monthStart, monthEnd]
  )

  const { rows: followupRows } = await runner.query(
    `SELECT ${localDateSql('followup_updated_at')} AS day, COUNT(*) AS count
     FROM customers c
     WHERE followup_updated_at IS NOT NULL AND followup_updated_at != ''
       AND ($1 = 'All' OR c.brand = $1)
       AND ($2 = 'All' OR c.marketplace = $2)
       AND ${localDateSql('followup_updated_at')} BETWEEN $3 AND $4
     GROUP BY day`,
    [normBrand, normMarketplace, monthStart, monthEnd]
  )

  const onboardingByDay = {}
  for (const r of onboardingRows) onboardingByDay[r.day] = r.count
  const followupByDay = {}
  for (const r of followupRows) followupByDay[r.day] = r.count

  const rows = []
  for (let d = 1; d <= totalDays; d++) {
    const date = `${y}-${pad2(m)}-${pad2(d)}`
    rows.push({
      day: d,
      date,
      onboardingCount: onboardingByDay[date] || 0,
      followupCount: followupByDay[date] || 0,
    })
  }

  return { rows }
}

const MONTH_LABELS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']

function monthLabel(year, month) {
  return `${MONTH_LABELS[month - 1]} ${year}`
}

async function getTeamActivityMoM(dbOrOpts, maybeOpts) {
  const hasRunner = isRunner(dbOrOpts)
  const runner = hasRunner ? dbOrOpts : getPool()
  const { monthA, monthB, brand, marketplace } = (hasRunner ? maybeOpts : dbOrOpts) || {}

  const build = async ({ year, month }) => {
    const { rows } = await getDailyTeamActivity(runner, { year, month, brand, marketplace })
    return { year, month, label: monthLabel(year, month), rows }
  }
  const a = await build(monthA)
  const b = await build(monthB)

  // Truncate current Jakarta month to today's day-of-month so future days don't
  // charge a phantom deficit onto the delta totals.
  const jakartaToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
  const [nowY, nowM, nowD] = jakartaToday.split('-').map(Number)
  if (a.year === nowY && a.month === nowM) {
    a.rows = a.rows.slice(0, nowD)
  }

  const dayCount = Math.max(a.rows.length, b.rows.length)
  const days = []
  let onboardingTotalDelta = 0
  let followupTotalDelta = 0
  for (let i = 0; i < dayCount; i++) {
    const ra = a.rows[i]
    const rb = b.rows[i]
    const onboardingA = ra ? ra.onboardingCount : null
    const onboardingB = rb ? rb.onboardingCount : null
    const followupA = ra ? ra.followupCount : null
    const followupB = rb ? rb.followupCount : null
    const onboardingDelta = (onboardingA !== null && onboardingB !== null) ? onboardingA - onboardingB : null
    const followupDelta = (followupA !== null && followupB !== null) ? followupA - followupB : null
    if (onboardingDelta !== null) onboardingTotalDelta += onboardingDelta
    if (followupDelta !== null) followupTotalDelta += followupDelta
    days.push({ day: i + 1, onboardingA, onboardingB, onboardingDelta, followupA, followupB, followupDelta })
  }

  return {
    monthA: { year: a.year, month: a.month, label: a.label },
    monthB: { year: b.year, month: b.month, label: b.label },
    days,
    onboardingTotalDelta,
    followupTotalDelta,
  }
}

module.exports = { getDailyTeamActivity, getTeamActivityMoM }
