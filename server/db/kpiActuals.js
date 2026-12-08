// db/kpiActuals.js
//
// The one place the two contact KPIs are counted. Performa CS (admin),
// Performa Saya (CS) and the monthly xlsx all read from here, so the number
// on a screen is the number that goes into the tracker.
const { queryRows } = require('./pool')

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const AUTO_COMPLETED_NOTE = 'Auto-completed via Follow Up'

const CUSTOMER_FILTER = `
  ($3 = 'All' OR c.brand = $3)
  AND ($4 = 'All' OR c.marketplace = $4)
`

const REAL_AGENT = `cl.agent IS NOT NULL AND TRIM(cl.agent) != ''`

// contacted_at is UTC; the periods people pick are WIB calendar days.
const IN_PERIOD = `to_char(cl.contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') BETWEEN $1 AND $2`
const LOCAL_MONTH = `to_char(cl.contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM')`

function normaliseFilter(value, allLabel) {
  return (!value || value === 'All' || value === allLabel) ? 'All' : value
}

async function checkpointCounts(params) {
  return queryRows(`
    WITH ranked AS (
      SELECT cl.customer_id, cl.agent, cl.checkpoint, cl.is_new, cl.contacted_at, cl.derived,
             ROW_NUMBER() OVER (
               PARTITION BY COALESCE(cl.journey_id, -cl.id), cl.checkpoint
               ORDER BY cl.contacted_at, cl.derived, cl.id
             ) AS rn
      FROM contact_log cl
      WHERE cl.checkpoint IN (1, 2, 3) AND ${REAL_AGENT}
    )
    SELECT cl.agent AS agent, cl.is_new AS "isNew", cl.checkpoint AS checkpoint,
           COUNT(*) AS n, COALESCE(SUM(cl.derived), 0) AS rebuilt
    FROM ranked cl
    JOIN customers c ON c.id = cl.customer_id
    WHERE cl.rn = 1 AND ${IN_PERIOD} AND ${CUSTOMER_FILTER}
    GROUP BY cl.agent, cl.is_new, cl.checkpoint
  `, params)
}

async function todoCounts(params) {
  const journeyCompleted = [1, 2, 3].map(n => `
      SELECT j.customer_id, to_char(j.cp${n}_contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') AS ym
      FROM onboarding_journey j
      WHERE j.cp${n}_contacted_at >= to_char($1::date - INTERVAL '1 day', 'YYYY-MM-DD')
        AND j.cp${n}_contacted_at <  to_char($2::date + INTERVAL '2 days', 'YYYY-MM-DD')
        AND j.cp${n}_notes LIKE '%${AUTO_COMPLETED_NOTE}%'`).join('\n      UNION\n')
  return queryRows(`
    WITH todo AS (
      SELECT cl.customer_id, cl.agent, cl.status, cl.derived, ${LOCAL_MONTH} AS ym,
             ROW_NUMBER() OVER (
               PARTITION BY cl.agent, cl.customer_id, ${LOCAL_MONTH}
               ORDER BY cl.contacted_at DESC, cl.derived, cl.id DESC
             ) AS rn
      FROM contact_log cl
      WHERE cl.source = 'Follow Up' AND cl.checkpoint IS NULL AND ${REAL_AGENT}
        AND cl.status IS NOT NULL AND cl.status != ''
        AND ${IN_PERIOD}
    ),
    completed AS (
      SELECT DISTINCT cl.customer_id, ${LOCAL_MONTH} AS ym
      FROM contact_log cl
      WHERE (cl.source = 'Follow Up' AND cl.checkpoint IS NOT NULL)
         OR (cl.source = 'Onboarding' AND cl.notes LIKE '%${AUTO_COMPLETED_NOTE}%')
      UNION
      ${journeyCompleted}
    )
    SELECT t.agent AS agent, t.status AS status, COUNT(*) AS n, COALESCE(SUM(t.derived), 0) AS rebuilt
    FROM todo t
    JOIN customers c ON c.id = t.customer_id
    WHERE t.rn = 1 AND ${CUSTOMER_FILTER}
      AND t.status != 'Belum Di Follow Up'
      AND NOT EXISTS (SELECT 1 FROM completed x WHERE x.customer_id = t.customer_id AND x.ym = t.ym)
    GROUP BY t.agent, t.status
  `, params)
}

async function todoActivityCounts(params) {
  return queryRows(`
    WITH todo AS (
      SELECT cl.customer_id, cl.agent, cl.status, cl.derived,
             ROW_NUMBER() OVER (
               PARTITION BY cl.agent, cl.customer_id, ${LOCAL_MONTH}
               ORDER BY cl.contacted_at DESC, cl.derived, cl.id DESC
             ) AS rn
      FROM contact_log cl
      WHERE cl.source = 'Follow Up' AND ${REAL_AGENT}
        AND ${IN_PERIOD}
    )
    SELECT t.agent AS agent, t.status AS status, COUNT(*) AS n
    FROM todo t
    JOIN customers c ON c.id = t.customer_id
    WHERE t.rn = 1 AND ${CUSTOMER_FILTER}
      AND t.status IS NOT NULL AND t.status NOT IN ('', 'Belum Di Follow Up')
    GROUP BY t.agent, t.status
  `, params)
}

const emptyCheckpoints = () => ({ cp1: 0, cp2: 0, cp3: 0, total: 0 })

/**
 * Contact KPI actuals per agent for a period.
 */
async function getKpiActuals({ startDate, endDate, brand, marketplace }) {
  if (!DATE_RE.test(startDate || '') || !DATE_RE.test(endDate || '')) return null
  if (startDate > endDate) return null

  const params = [
    startDate,
    endDate,
    normaliseFilter(brand, 'Semua Brand'),
    normaliseFilter(marketplace, 'Semua Marketplace'),
  ]

  const [cpRows, tdRows, tdActRows] = await Promise.all([
    checkpointCounts(params),
    todoCounts(params),
    todoActivityCounts(params),
  ])

  const agents = new Map()
  const agentOf = (username) => {
    if (!agents.has(username)) {
      agents.set(username, {
        onboarding: emptyCheckpoints(),
        followUpExisting: emptyCheckpoints(),
        todo: { byStatus: {}, total: 0, activity: { byStatus: {}, total: 0 } },
        followUp: 0,
        rebuilt: 0,
      })
    }
    return agents.get(username)
  }

  for (const r of cpRows) {
    const a = agentOf(r.agent)
    if (r.isNew !== 0 && r.isNew !== 1) continue
    const section = r.isNew === 1 ? a.onboarding : a.followUpExisting
    section['cp' + r.checkpoint] += r.n
    section.total += r.n
    a.rebuilt += r.rebuilt
  }

  const statuses = []
  for (const r of tdRows) {
    const a = agentOf(r.agent)
    if (!statuses.includes(r.status)) statuses.push(r.status)
    a.todo.byStatus[r.status] = (a.todo.byStatus[r.status] || 0) + r.n
    a.todo.total += r.n
    a.rebuilt += r.rebuilt
  }

  for (const r of tdActRows) {
    const a = agentOf(r.agent)
    if (!statuses.includes(r.status)) statuses.push(r.status)
    a.todo.activity.byStatus[r.status] = (a.todo.activity.byStatus[r.status] || 0) + r.n
    a.todo.activity.total += r.n
  }

  for (const a of agents.values()) a.followUp = a.followUpExisting.total + a.todo.total

  return { agents, statuses }
}

module.exports = { getKpiActuals, AUTO_COMPLETED_NOTE }
