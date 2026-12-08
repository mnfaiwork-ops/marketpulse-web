const { queryRows, queryOne } = require('./pool')
const { LOG_WINDOW, FOLLOWUP_STATUSES } = require('./csPerformance')

const MASS_MINUTE_THRESHOLD = 10
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function normalise({ startDate, endDate, brand, marketplace }) {
  if (!DATE_RE.test(startDate || '') || !DATE_RE.test(endDate || '')) return null
  if (startDate > endDate) return null
  return [
    startDate,
    endDate,
    (!brand || brand === 'All' || brand === 'Semua Brand') ? 'All' : brand,
    (!marketplace || marketplace === 'All' || marketplace === 'Semua Marketplace') ? 'All' : marketplace,
  ]
}

async function getOutcomeMix(raw) {
  const params = normalise(raw)
  if (!params) return { statuses: [...FOLLOWUP_STATUSES], rows: [] }

  const hits = await queryRows(`
    SELECT cl.agent AS agent, cl.status AS status, COUNT(*) AS count
    FROM contact_log cl
    JOIN customers c ON c.id = cl.customer_id
    WHERE ${LOG_WINDOW}
      AND cl.source = 'Follow Up'
      AND cl.status IS NOT NULL AND cl.status != ''
    GROUP BY cl.agent, cl.status
  `, params)

  const statuses = [...FOLLOWUP_STATUSES]
  for (const h of hits) if (!statuses.includes(h.status)) statuses.push(h.status)

  const byAgent = new Map()
  for (const h of hits) {
    if (!byAgent.has(h.agent)) byAgent.set(h.agent, {})
    byAgent.get(h.agent)[h.status] = h.count
  }

  const rows = []
  for (const [agent, counts] of byAgent) {
    const byStatus = {}
    let total = 0
    for (const s of statuses) {
      byStatus[s] = counts[s] || 0
      total += byStatus[s]
    }
    rows.push({
      agent,
      byStatus,
      total,
      reorderRate: total > 0
        ? Math.round((byStatus['Berhasil Reorder'] / total) * 1000) / 10
        : null,
    })
  }
  rows.sort((a, b) => b.total - a.total || a.agent.localeCompare(b.agent))
  return { statuses, rows }
}

async function getIntegrity(raw) {
  const params = normalise(raw)
  if (!params) return []

  return queryRows(`
    WITH per_minute AS (
      SELECT cl.agent AS agent,
             to_char(cl.contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS minute,
             COUNT(*) AS n
      FROM contact_log cl
      JOIN customers c ON c.id = cl.customer_id
      WHERE ${LOG_WINDOW}
      GROUP BY cl.agent, to_char(cl.contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI')
    ),
    per_customer AS (
      SELECT cl.agent AS agent,
             COUNT(*) AS contacts,
             COUNT(DISTINCT cl.customer_id) AS customers
      FROM contact_log cl
      JOIN customers c ON c.id = cl.customer_id
      WHERE ${LOG_WINDOW}
      GROUP BY cl.agent
    )
    SELECT pc.agent                                          AS agent,
           MAX(pm.n)                                         AS "maxPerMinute",
           COALESCE(SUM(CASE WHEN pm.n >= ${MASS_MINUTE_THRESHOLD} THEN pm.n ELSE 0 END), 0) AS "massMinuteContacts",
           pc.contacts                                       AS contacts,
           pc.customers                                      AS customers,
           ROUND(pc.contacts::numeric / pc.customers, 2)     AS "contactsPerCustomer"
    FROM per_customer pc
    JOIN per_minute pm ON pm.agent = pc.agent
    GROUP BY pc.agent, pc.contacts, pc.customers
    ORDER BY pc.agent ASC
  `, params)
}

async function getHourly(raw) {
  const params = normalise(raw)
  if (!params) return []

  return queryRows(`
    SELECT cl.agent AS agent,
           CAST(to_char(cl.contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'HH24') AS INTEGER) AS hour,
           COUNT(*) AS count
    FROM contact_log cl
    JOIN customers c ON c.id = cl.customer_id
    WHERE ${LOG_WINDOW}
    GROUP BY cl.agent, CAST(to_char(cl.contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'HH24') AS INTEGER)
    ORDER BY agent ASC, hour ASC
  `, params)
}

async function getAttributableFrom() {
  const row = await queryOne(`
    SELECT MIN(to_char(contacted_at::timestamptz AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')) AS "firstDate"
    FROM contact_log
    WHERE derived = 0 AND agent IS NOT NULL AND TRIM(agent) != ''
  `)
  return row && row.firstDate ? row.firstDate : null
}

module.exports = { MASS_MINUTE_THRESHOLD, getOutcomeMix, getIntegrity, getHourly, getAttributableFrom }
