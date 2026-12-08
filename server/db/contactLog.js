// server/db/contactLog.js
//
// Append-only record of every contact a CS makes with a customer, across both
// surfaces that produce one: the Onboarding checkpoints and the Follow Up
// screen.
const { getPool } = require('./pool')

const SOURCES = ['Onboarding', 'Follow Up']

function isRunner(x) {
  return x && typeof x.query === 'function'
}

// Convert a stored UTC timestamp string (either ISO 'YYYY-MM-DDTHH:MM:SS.sssZ'
// or 'YYYY-MM-DD HH:MM:SS') into a timestamptz safely regardless of PG TimeZone.
function utcTs(col) {
  return `CASE WHEN ${col} ~ '(Z|z|[+-][0-9]{2}:?[0-9]{2})$' THEN ${col}::timestamptz ELSE (${col}::timestamp AT TIME ZONE 'UTC') END`
}

function isoUtcSql(col) {
  return `to_char((${utcTs(col)}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`
}

function normalizeUtcIso(val) {
  if (!val) return new Date().toISOString()
  const s = String(val).trim()
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(s) ? s : s.replace(' ', 'T') + 'Z'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

// Auto-resolution by db/onboarding.js's expireStaleCheckpoint() writes a
// checkpoint status with no agent attached. That is the system giving up on a
// window, not a CS contacting anybody, and logging it would put rows in
// Riwayat that nobody did.
function isRealContact(agent) {
  return agent !== null && agent !== undefined && String(agent).trim() !== ''
}

/**
 * Records one contact. Safe to call inside an existing transaction — accepts
 * either (client, entry) or (entry).
 */
async function append(dbOrEntry, maybeEntry) {
  const runner = isRunner(dbOrEntry) ? dbOrEntry : getPool()
  const entry = isRunner(dbOrEntry) ? maybeEntry : dbOrEntry

  if (!SOURCES.includes(entry.source)) throw new Error('Invalid contact source: ' + entry.source)
  if (!isRealContact(entry.agent)) return { ok: true, logged: false }

  const contactedAt = normalizeUtcIso(entry.contactedAt)

  await runner.query(
    `INSERT INTO contact_log
       (customer_id, source, checkpoint, status, notes, agent, contacted_at, journey_id, is_new, derived)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0)`,
    [
      entry.customerId,
      entry.source,
      entry.checkpoint ?? null,
      entry.status ?? null,
      entry.notes || null,
      entry.agent,
      contactedAt,
      entry.journeyId ?? null,
      entry.isNew ?? null,
    ]
  )
  return { ok: true, logged: true }
}

// Reconstructs log rows for contacts that happened before this table existed,
// and for journey rows that arrive later from another machine through an .mpx
// merge. Idempotent by construction.
async function syncFromExistingData(db) {
  const runner = isRunner(db) ? db : getPool()
  let inserted = 0

  for (const cp of [1, 2, 3]) {
    const res = await runner.query(`
      INSERT INTO contact_log
        (customer_id, source, checkpoint, status, notes, agent, contacted_at, journey_id, is_new, derived)
      SELECT
        j.customer_id, 'Onboarding', ${cp}, j.cp${cp}_status, j.cp${cp}_notes,
        j.cp${cp}_updated_by, ${isoUtcSql(`j.cp${cp}_contacted_at`)},
        j.id, j.is_new, 1
      FROM onboarding_journey j
      WHERE j.customer_id IS NOT NULL
        AND j.cp${cp}_contacted_at IS NOT NULL AND j.cp${cp}_contacted_at != ''
        AND j.cp${cp}_updated_by IS NOT NULL AND TRIM(j.cp${cp}_updated_by) != ''
        AND NOT EXISTS (
          SELECT 1 FROM contact_log cl
          WHERE cl.journey_id = j.id AND cl.checkpoint = ${cp} AND cl.source = 'Onboarding'
        )
    `)
    inserted += res.rowCount
  }

  const res = await runner.query(`
    INSERT INTO contact_log
      (customer_id, source, checkpoint, status, notes, agent, contacted_at, journey_id, is_new, derived)
    SELECT
      c.id, 'Follow Up', NULL, c.followup_status, c.followup_notes,
      c.followup_updated_by, ${isoUtcSql('c.followup_updated_at')}, NULL,
      (SELECT oj.is_new FROM onboarding_journey oj
        WHERE oj.customer_id = c.id
        ORDER BY CASE WHEN oj.journey_status = 'Active' THEN 0 ELSE 1 END, oj.id DESC
        LIMIT 1),
      1
    FROM customers c
    WHERE c.followup_updated_at IS NOT NULL AND c.followup_updated_at != ''
      AND c.followup_updated_by IS NOT NULL AND TRIM(c.followup_updated_by) != ''
      AND NOT EXISTS (
        SELECT 1 FROM contact_log cl
        WHERE cl.customer_id = c.id AND cl.source = 'Follow Up'
          AND cl.contacted_at = ${isoUtcSql('c.followup_updated_at')}
      )
  `)
  inserted += res.rowCount

  return { inserted }
}

const SAME_CONTACT_SECONDS = 5

async function dropShadowedDerived(db) {
  const runner = isRunner(db) ? db : getPool()
  const near = `ABS(EXTRACT(EPOCH FROM (${utcTs('live.contacted_at')} - ${utcTs('contact_log.contacted_at')}))) <= ${SAME_CONTACT_SECONDS}`

  const cpRes = await runner.query(`
    DELETE FROM contact_log
    WHERE derived = 1 AND checkpoint IN (1, 2, 3) AND journey_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM contact_log live
        WHERE live.derived = 0
          AND live.journey_id = contact_log.journey_id
          AND live.checkpoint = contact_log.checkpoint
          AND ${near}
      )
  `)
  const todoRes = await runner.query(`
    DELETE FROM contact_log
    WHERE derived = 1 AND source = 'Follow Up' AND checkpoint IS NULL
      AND EXISTS (
        SELECT 1 FROM contact_log live
        WHERE live.derived = 0
          AND live.source = 'Follow Up'
          AND live.customer_id = contact_log.customer_id
          AND live.agent = contact_log.agent
          AND ${near}
      )
  `)
  return { removed: cpRes.rowCount + todoRes.rowCount }
}

// Which sources a customer has ever been contacted through.
async function getSourcesForCustomer(dbOrCustomerId, maybeCustomerId) {
  const runner = isRunner(dbOrCustomerId) ? dbOrCustomerId : getPool()
  const customerId = isRunner(dbOrCustomerId) ? maybeCustomerId : dbOrCustomerId

  const { rows } = await runner.query(
    `SELECT DISTINCT source FROM contact_log WHERE customer_id = $1 ORDER BY source`,
    [customerId]
  )
  return rows.map(r => r.source)
}

module.exports = { append, syncFromExistingData, dropShadowedDerived, getSourcesForCustomer, SOURCES }
