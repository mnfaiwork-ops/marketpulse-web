const { queryRows, queryOne } = require('./pool')
const { getKpiActuals } = require('./kpiActuals')
const { resolveTargets } = require('./kpiTargets')

const FOLLOWUP_STATUSES = [
  'Pesan Telah Dikirim',
  'Sudah Respon',
  'Tidak Respon',
  'Berhasil Reorder',
  'Tidak Tertarik',
]

// Shared brand/marketplace filter ($1=startDate, $2=endDate, $3=brand, $4=marketplace).
// `c` is the customers table in every query below.
const CUSTOMER_FILTER = `
  ($3 = 'All' OR c.brand = $3)
  AND ($4 = 'All' OR c.marketplace = $4)
`

const LOG_WINDOW = `
  ${CUSTOMER_FILTER}
  AND to_char(cl.contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') BETWEEN $1 AND $2
  AND cl.agent IS NOT NULL AND TRIM(cl.agent) != ''
  AND cl.derived = 0
`

async function buildAgentIndex(activityAgents) {
  const index = new Map()
  const users = await queryRows('SELECT name, username, role FROM users ORDER BY username ASC')
  for (const u of users) {
    index.set(u.username, { username: u.username, name: u.name || u.username, role: u.role || '—' })
  }
  for (const username of activityAgents) {
    if (!index.has(username)) {
      index.set(username, { username, name: username, role: '(dihapus)' })
    }
  }
  return index
}

function sortByTotalDesc(rows) {
  return rows.sort((a, b) => b.total - a.total || a.username.localeCompare(b.username))
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86400000

function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY_MS) + 1
}

async function targetForPeriod(username, metric, startDate, endDate) {
  let total = 0
  let found = false
  let prorated = false
  let cursor = startDate.slice(0, 7)
  while (cursor <= endDate.slice(0, 7)) {
    const [y, m] = cursor.split('-').map(Number)
    const monthStart = `${cursor}-01`
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const monthEnd = `${cursor}-${String(lastDay).padStart(2, '0')}`
    const from = startDate > monthStart ? startDate : monthStart
    const to = endDate < monthEnd ? endDate : monthEnd
    const covered = daysBetween(from, to)
    const resolved = await resolveTargets({ username, month: cursor })
    const t = resolved[metric]
    if (t) {
      found = true
      total += t.value * covered / lastDay
      if (covered < lastDay) prorated = true
    }
    cursor = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  }
  return found ? { value: Math.round(total), prorated } : null
}

function percentOf(actual, target) {
  if (!target || !target.value) return null
  return Math.round(actual / target.value * 1000) / 10
}

async function kpiRow(identity, a, period) {
  const onboarding = a ? a.onboarding.total : 0
  const followUp = a ? a.followUp : 0
  const [onboardingTarget, followUpTarget] = await Promise.all([
    targetForPeriod(identity.username, 'onboarding_contacts', period.startDate, period.endDate),
    targetForPeriod(identity.username, 'followup_contacts', period.startDate, period.endDate),
  ])
  return {
    ...identity,
    onboarding,
    followUp,
    onboardingTarget,
    followUpTarget,
    onboardingPct: percentOf(onboarding, onboardingTarget),
    followUpPct: percentOf(followUp, followUpTarget),
    rebuilt: a ? a.rebuilt : 0,
  }
}

async function getCsPerformance({ startDate, endDate, brand, marketplace }) {
  const statuses = [...FOLLOWUP_STATUSES]
  const emptyCheckpoints = () => ({ rows: [], totals: { cp1: 0, cp2: 0, cp3: 0, total: 0 } })
  const emptyResult = {
    period: { startDate: startDate || null, endDate: endDate || null },
    kpi: { rows: [], totals: { onboarding: 0, followUp: 0, rebuilt: 0 } },
    onboarding: emptyCheckpoints(),
    followUpExisting: emptyCheckpoints(),
    followUp: { statuses, rows: [], totals: { byStatus: {}, total: 0 } },
  }

  if (!DATE_RE.test(startDate || '') || !DATE_RE.test(endDate || '')) return emptyResult
  if (startDate > endDate) return emptyResult

  const actuals = await getKpiActuals({ startDate, endDate, brand, marketplace })
  const agents = await buildAgentIndex([...actuals.agents.keys()])
  const period = { startDate, endDate }

  function buildCheckpointSection(pick) {
    const rows = []
    const totals = { cp1: 0, cp2: 0, cp3: 0, total: 0 }
    for (const agent of agents.values()) {
      const a = actuals.agents.get(agent.username)
      const cps = a ? pick(a) : { cp1: 0, cp2: 0, cp3: 0, total: 0 }
      const row = { ...agent, cp1: cps.cp1, cp2: cps.cp2, cp3: cps.cp3, total: cps.total }
      rows.push(row)
      totals.cp1 += row.cp1
      totals.cp2 += row.cp2
      totals.cp3 += row.cp3
      totals.total += row.total
    }
    return { rows: sortByTotalDesc(rows), totals }
  }

  for (const st of actuals.statuses) {
    if (!statuses.includes(st)) statuses.push(st)
  }

  const followUpRows = []
  const followUpTotals = { byStatus: {}, total: 0 }
  for (const st of statuses) followUpTotals.byStatus[st] = 0
  for (const agent of agents.values()) {
    const hit = actuals.agents.get(agent.username)?.todo.activity.byStatus || {}
    const byStatus = {}
    let total = 0
    for (const st of statuses) {
      const n = hit[st] || 0
      byStatus[st] = n
      total += n
      followUpTotals.byStatus[st] += n
    }
    followUpRows.push({ ...agent, byStatus, total })
    followUpTotals.total += total
  }

  const kpiRows = await Promise.all(
    [...agents.values()].map(agent => kpiRow(agent, actuals.agents.get(agent.username), period))
  )
  kpiRows.sort((a, b) => (b.onboarding + b.followUp) - (a.onboarding + a.followUp) || a.username.localeCompare(b.username))
  const kpiTotals = { onboarding: 0, followUp: 0, rebuilt: 0 }
  for (const r of kpiRows) {
    kpiTotals.onboarding += r.onboarding
    kpiTotals.followUp += r.followUp
    kpiTotals.rebuilt += r.rebuilt
  }

  return {
    period,
    kpi: { rows: kpiRows, totals: kpiTotals },
    onboarding: buildCheckpointSection(a => a.onboarding),
    followUpExisting: buildCheckpointSection(a => a.followUpExisting),
    followUp: { statuses, rows: sortByTotalDesc(followUpRows), totals: followUpTotals },
  }
}

function monthsIn(startDate, endDate) {
  const out = []
  let [y, m] = startDate.slice(0, 7).split('-').map(Number)
  const last = endDate.slice(0, 7)
  for (;;) {
    const ym = `${y}-${String(m).padStart(2, '0')}`
    if (ym > last) break
    out.push(ym)
    if (++m > 12) { m = 1; y++ }
  }
  return out
}

async function getMonthlyKpi({ startDate, endDate, brand, marketplace }) {
  if (!DATE_RE.test(startDate || '') || !DATE_RE.test(endDate || '') || startDate > endDate) return []
  const out = []
  for (const month of monthsIn(startDate, endDate)) {
    const [y, m] = month.split('-').map(Number)
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const period = { startDate: `${month}-01`, endDate: `${month}-${String(lastDay).padStart(2, '0')}` }
    const actuals = await getKpiActuals({ ...period, brand, marketplace })
    const agents = await buildAgentIndex([...actuals.agents.keys()])
    for (const agent of agents.values()) {
      const a = actuals.agents.get(agent.username)
      if (!a && agent.role === 'Admin') continue
      const row = await kpiRow(agent, a, period)
      out.push({
        month,
        ...row,
        followUpExisting: a ? a.followUpExisting.total : 0,
        todo: a ? a.todo.total : 0,
        todoActivity: a ? a.todo.activity.total : 0,
      })
    }
  }
  return out
}

async function getCsSelfSummary({ username, startDate, endDate, brand, marketplace }) {
  const [full, v] = await Promise.all([
    getCsPerformance({ startDate, endDate, brand, marketplace }),
    queryOne(`
      SELECT COUNT(*)                           AS rows,
             COALESCE(SUM(vouchers_claimed), 0) AS "vouchersClaimed",
             COALESCE(SUM(orders), 0)           AS orders,
             COALESCE(SUM(gmv), 0)              AS gmv
      FROM voucher_entries
      WHERE updated_by = $1 AND date >= $2 AND date <= $3
    `, [username || '', startDate || '', endDate || '']),
  ])

  const kpiRowForUser = full.kpi.rows.find(r => r.username === username)
  const onboardingRow = full.onboarding.rows.find(r => r.username === username)
  const existingRow   = full.followUpExisting.rows.find(r => r.username === username)
  const followUpRow   = full.followUp.rows.find(r => r.username === username)
  const noCheckpoints = { cp1: 0, cp2: 0, cp3: 0, total: 0 }
  const pickCheckpoints = (row) => row
    ? { cp1: row.cp1, cp2: row.cp2, cp3: row.cp3, total: row.total }
    : noCheckpoints

  const emptyByStatus = {}
  for (const s of full.followUp.statuses) emptyByStatus[s] = 0

  let kpi = kpiRowForUser
  if (!kpi) {
    kpi = (DATE_RE.test(startDate || '') && DATE_RE.test(endDate || '') && startDate <= endDate)
      ? await kpiRow({ username, name: username, role: '—' }, null, { startDate, endDate })
      : null
  }

  return {
    period: { startDate: startDate || null, endDate: endDate || null },
    statuses: full.followUp.statuses,
    kpi,
    onboarding: pickCheckpoints(onboardingRow),
    followUpExisting: pickCheckpoints(existingRow),
    followUp: followUpRow
      ? { byStatus: followUpRow.byStatus, total: followUpRow.total }
      : { byStatus: emptyByStatus, total: 0 },
    vouchers: { rows: v.rows, vouchersClaimed: v.vouchersClaimed, orders: v.orders, gmv: v.gmv },
  }
}

module.exports = { getCsPerformance, getCsSelfSummary, getMonthlyKpi, FOLLOWUP_STATUSES, LOG_WINDOW, CUSTOMER_FILTER }
