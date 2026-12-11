// server/db/followup.js
const { getPool, withTransaction } = require('./pool')
const { buildWhereClause, shopeeWindowClause } = require('./segments')
const onboarding = require('./onboarding')
const contactLog = require('./contactLog')
const { productsForOrders } = require('./productNames')

const FOLLOWUP_TO_CP_STATUS = {
  'Pesan Telah Dikirim': 'Sent',      // outreach sent, still awaiting a response
  'Sudah Respon':        'Responded', // resolved — customer engaged
  'Tidak Respon':        'Sent',      // outreach sent, no response yet — still open
  'Berhasil Reorder':    'Done',      // resolved — onboarding goal achieved
  'Tidak Tertarik':      'Skip',      // resolved — CS confirms not pursuing further
}

const SUDAH = "followup_status IS NOT NULL AND followup_status != '' AND followup_status != 'Belum Di Follow Up'"

const PRIORITY_TIERS = [1, 2, 3, 4, 5]
const NO_CP_PRIORITY = 5

const CP_STAGE = { 1: 'H+0', 2: 'H+14', 3: 'H+28' }
const OPEN_STAGES = `('H+0','H+14','H+28')`

const UTC_NOW_SQL = `to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`

function isRunner(x) {
  return x && typeof x.query === 'function'
}

function localMonthSql(col) {
  const ts = `CASE WHEN ${col} ~ '(Z|z|[+-][0-9]{2}:?[0-9]{2})$' THEN ${col}::timestamptz ELSE (${col}::timestamp AT TIME ZONE 'UTC') END`
  return `to_char((${ts}) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM')`
}

const STATUS_ORDER = `CASE c.followup_status
  WHEN 'Pesan Telah Dikirim' THEN 1 WHEN 'Sudah Respon' THEN 2 WHEN 'Tidak Respon' THEN 3
  WHEN 'Berhasil Reorder' THEN 4 WHEN 'Tidak Tertarik' THEN 5 ELSE 0 END`

const LAST_ORDER_ID_EXPR = `
  COALESCE(
    (SELECT j.order_id FROM onboarding_journey j WHERE j.customer_id = c.id AND j.order_id IS NOT NULL AND j.order_id != '' ORDER BY j.id DESC LIMIT 1),
    (SELECT o.order_id FROM orders o WHERE o.customer_id = c.id AND o.order_id IS NOT NULL AND o.order_id != '' ORDER BY o.order_date DESC LIMIT 1)
  )`

const SORT_EXPRS = {
  priority:        'p.priority',
  username:        'c.username',
  last_order_id:   LAST_ORDER_ID_EXPR,
  marketplace:     "c.marketplace || ' ' || c.brand",
  segment:         "COALESCE(r.segment, 'At-risk')",
  stage:           "CASE p.onboarding_stage WHEN 'H+0' THEN 1 WHEN 'H+14' THEN 2 WHEN 'H+28' THEN 3 WHEN 'Lulus' THEN 4 ELSE 5 END",
  cycle:           'CASE oj.is_new WHEN 1 THEN 1 WHEN 0 THEN 2 ELSE 3 END',
  last_order_date: 'c.last_order_date',
  last_contacted:  'c.last_contacted',
  followup_status: STATUS_ORDER,
}

function buildSortClause(sortCol, sortDir) {
  const expr = SORT_EXPRS[sortCol]
  if (!expr) return ''
  const dir = sortDir === 'desc' ? 'DESC' : 'ASC'
  return `${expr} ${dir},\n      `
}

function buildFilterClause(opts) {
  const { conditions, logic, marketplace, brand, search, shopeeMaxDays } = opts
  const segClauses = conditions && conditions.length
    ? buildWhereClause(conditions, logic || 'AND', 1)
    : { sql: '', params: [], nextIdx: 1 }

  if (!segClauses.sql) {
    return { base: '0=1', params: [] }
  }

  const conds = [`c.id IN (SELECT id FROM customers WHERE ${segClauses.sql})`]
  const params = [...segClauses.params]
  const add = (val) => { params.push(val); return `$${params.length}` }

  if (marketplace) conds.push(`c.marketplace = ${add(marketplace)}`)
  if (brand)       conds.push(`c.brand = ${add(brand)}`)
  if (shopeeMaxDays !== undefined && shopeeMaxDays !== null && shopeeMaxDays !== '' && Number(shopeeMaxDays) > 0) {
    const w = shopeeWindowClause('c.marketplace', 'c.last_order_date', shopeeMaxDays, params.length + 1)
    params.push(...w.params)
    conds.push(w.sql)
  }
  if (search) {
    const p1 = add(`%${search}%`)
    const p2 = add(`%${search}%`)
    conds.push(`(c.username ILIKE ${p1} OR c.recipient_name ILIKE ${p2})`)
  }

  return { base: conds.join(' AND '), params }
}

function scopeCte(base) {
  return `
  WITH s AS MATERIALIZED (
    SELECT c.id, oj.id AS journey_id,
      ${onboarding.STAGE_CASE_SQL} AS onboarding_stage,
      CASE WHEN ${SUDAH} THEN 1 ELSE 0 END AS is_sudah
    FROM customers c
    ${onboarding.CURRENT_ONBOARDING_JOIN_SQL}
    WHERE ${base}
  ),
  p AS MATERIALIZED (
    SELECT s.*,
      CASE WHEN s.onboarding_stage IN ${OPEN_STAGES} THEN (
        SELECT ${onboarding.PRIORITY_SQL}
        FROM onboarding_journey j
        LEFT JOIN orders o ON o.order_id = j.order_id
        LEFT JOIN products_dim po ON po.id = o.product_id
        WHERE j.id = s.journey_id
      ) ELSE ${NO_CP_PRIORITY} END AS priority
    FROM s
  )`
}

const ROWS_FROM = `
  FROM todo_scope p
  JOIN customers c ON c.id = p.id
  LEFT JOIN rfm_scores r ON r.customer_id = c.id
  LEFT JOIN onboarding_journey oj ON oj.id = p.journey_id
`
const ROW_SELECT = `
  SELECT c.*, COALESCE(r.segment, 'At-risk') AS segment, oj.is_new AS cycle_is_new,
    p.onboarding_stage, p.priority, ${LAST_ORDER_ID_EXPR} AS last_order_id
`

function normalizeOpts(opts) {
  const cp = Number(opts.checkpoint)
  const tier = Number(opts.priority)
  return {
    subTab: opts.subTab === 'sudah' ? 'sudah' : 'belum',
    stage: CP_STAGE[cp] || null,
    tier: PRIORITY_TIERS.includes(tier) ? tier : null,
  }
}

function scopeFilter({ subTab, stage, tier }) {
  const conds = []
  const params = []
  const add = (val) => { params.push(val); return `$${params.length}` }
  if (subTab) conds.push(`p.is_sudah = ${add(subTab === 'sudah' ? 1 : 0)}`)
  if (stage)  conds.push(`p.onboarding_stage = ${add(stage)}`)
  if (tier)   conds.push(`p.priority = ${add(tier)}`)
  return { where: conds.length ? 'WHERE ' + conds.join(' AND ') : '', params }
}

function tally(groups, { subTab, stage, tier }) {
  const tabs = { belum: 0, sudah: 0 }
  const cps = { 1: 0, 2: 0, 3: 0 }
  const tiers = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let cpTotal = 0
  let tierTotal = 0
  for (const g of groups) {
    const inTab = g.is_sudah === (subTab === 'sudah' ? 1 : 0)
    const inStage = !stage || g.onboarding_stage === stage
    const inTier = !tier || g.priority === tier
    if (inStage && inTier) tabs[g.is_sudah ? 'sudah' : 'belum'] += g.n
    if (inTab && inTier) {
      cpTotal += g.n
      for (const [cp, st] of Object.entries(CP_STAGE)) if (g.onboarding_stage === st) cps[cp] += g.n
    }
    if (inTab && inStage) {
      tierTotal += g.n
      if (tiers[g.priority] !== undefined) tiers[g.priority] += g.n
    }
  }
  return {
    belumCount: tabs.belum, sudahCount: tabs.sudah,
    cpCounts: { counts: cps, total: cpTotal },
    priorityCounts: { counts: tiers, total: tierTotal },
  }
}

// Runs fn(client, opts) with temp table `todo_scope` populated on a dedicated
// connection/transaction (ON COMMIT DROP), completely concurrency-safe in PG.
async function runWithScope(dbOrOpts, maybeOpts, fn) {
  const hasRunner = isRunner(dbOrOpts)
  const opts = (hasRunner ? maybeOpts : dbOrOpts) || {}

  const exec = async (client, onCommitDrop) => {
    const { base, params } = buildFilterClause(opts)
    if (!onCommitDrop) await client.query('DROP TABLE IF EXISTS pg_temp.todo_scope')
    await client.query(
      `CREATE TEMP TABLE todo_scope ${onCommitDrop ? 'ON COMMIT DROP ' : ''}AS ${scopeCte(base)} SELECT * FROM p`,
      params
    )
    const res = await fn(client, opts)
    if (!onCommitDrop) await client.query('DROP TABLE IF EXISTS pg_temp.todo_scope')
    return res
  }

  if (hasRunner && typeof dbOrOpts.connect !== 'function') {
    return exec(dbOrOpts, false)
  }

  if (hasRunner && typeof dbOrOpts.connect === 'function') {
    const client = await dbOrOpts.connect()
    try {
      await client.query('BEGIN')
      const res = await exec(client, true)
      await client.query('COMMIT')
      return res
    } catch (e) {
      await client.query('ROLLBACK')
      throw e
    } finally {
      client.release()
    }
  }

  return withTransaction(client => exec(client, true))
}

async function list(dbOrOpts, maybeOpts) {
  const result = await runWithScope(dbOrOpts, maybeOpts, async (client, opts) => {
    const { page = 1, pageSize = 100, sortColumn, sortDirection } = opts
    const sel = normalizeOpts(opts)

    const { rows: groups } = await client.query(`
      SELECT is_sudah, onboarding_stage, priority, COUNT(*) AS n
      FROM todo_scope p
      GROUP BY is_sudah, onboarding_stage, priority
    `)
    const counts = tally(groups, sel)
    const tabTotal = sel.subTab === 'sudah' ? counts.sudahCount : counts.belumCount

    const { where, params: whereParams } = scopeFilter(sel)
    const primarySort = buildSortClause(sortColumn, sortDirection)
    const offset = (page - 1) * pageSize
    const queryParams = [...whereParams, pageSize, offset]

    const { rows } = await client.query(
      `${ROW_SELECT}
       ${ROWS_FROM}
       ${where}
       ORDER BY
         ${primarySort}p.priority ASC,
         c.last_order_date DESC NULLS LAST
       LIMIT $${whereParams.length + 1} OFFSET $${whereParams.length + 2}`,
      queryParams
    )

    const products = await productsForOrders(client, rows.map(r => r.last_order_id))
    for (const r of rows) r.products = products.get(r.last_order_id) || []

    return {
      rows, total: tabTotal,
      totalPages: Math.max(1, Math.ceil(tabTotal / pageSize)),
      ...counts, page, pageSize,
    }
  })

  return result
}

async function getMatchingForExport(dbOrOpts, maybeOpts) {
  return runWithScope(dbOrOpts, maybeOpts, async (client, opts) => {
    const { where, params } = scopeFilter(normalizeOpts(opts))
    const { rows } = await client.query(
      `${ROW_SELECT}
       ${ROWS_FROM}
       ${where}
       ORDER BY p.priority ASC, c.last_order_date DESC NULLS LAST`,
      params
    )
    return rows
  })
}

async function currentCycle(runner, customerId) {
  const { rows } = await runner.query(
    `SELECT id, is_new FROM onboarding_journey
     WHERE customer_id = $1
     ORDER BY CASE WHEN journey_status = 'Active' THEN 0 ELSE 1 END, id DESC
     LIMIT 1`,
    [customerId]
  )
  return rows[0] || null
}

async function myMonthCount(dbOrUsername, maybeUsername) {
  const runner = isRunner(dbOrUsername) ? dbOrUsername : getPool()
  const username = isRunner(dbOrUsername) ? maybeUsername : dbOrUsername

  const { rows } = await runner.query(
    `SELECT COUNT(*) AS n FROM (
       SELECT status, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY contacted_at DESC, id DESC) AS rn
       FROM contact_log
       WHERE source = 'Follow Up' AND derived = 0 AND agent = $1
         AND contacted_at IS NOT NULL AND contacted_at != ''
         AND ${localMonthSql('contacted_at')} = to_char(NOW() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM')
     ) sub
     WHERE rn = 1 AND status IS NOT NULL AND status NOT IN ('', 'Belum Di Follow Up')`,
    [username]
  )
  return rows[0] ? rows[0].n : 0
}

async function logContact(runner, id, { status, notes, updatedBy, checkpoint }) {
  const cycle = await currentCycle(runner, id)
  await contactLog.append(runner, {
    customerId: id, source: 'Follow Up',
    checkpoint: checkpoint ?? null,
    status, notes, agent: updatedBy,
    contactedAt: new Date().toISOString(),
    journeyId: cycle?.id ?? null,
    isNew: cycle?.is_new ?? null,
  })
}

async function syncOpenCheckpoint(runner, customerId, status, updatedBy) {
  const cpStatus = FOLLOWUP_TO_CP_STATUS[status]
  if (!cpStatus) return null
  const cp = await onboarding.findOpenCheckpoint(runner, customerId)
  if (!cp) return null
  await onboarding.updateCheckpoint(runner, {
    customerId, checkpoint: cp, status: cpStatus,
    notes: 'Auto-completed via Follow Up', updatedBy, skipContactStamp: true,
  })
  return cp
}

async function updateStatus(dbOrId, idOrData, maybeData) {
  const hasRunner = isRunner(dbOrId)
  const runner = hasRunner ? dbOrId : getPool()
  const id = hasRunner ? idOrData : dbOrId
  const { status, notes, updatedBy } = hasRunner ? maybeData : idOrData

  await runner.query(
    `UPDATE customers
     SET followup_status = $1,
         followup_notes = COALESCE($2, followup_notes),
         followup_updated_by = $3,
         followup_updated_at = ${UTC_NOW_SQL},
         last_contacted = ${UTC_NOW_SQL},
         last_contact_source = 'Follow Up'
     WHERE id = $4`,
    [status, notes ?? null, updatedBy || null, id]
  )

  const checkpoint = await syncOpenCheckpoint(runner, id, status, updatedBy)
  await logContact(runner, id, { status, notes, updatedBy, checkpoint })
  return { ok: true }
}

async function bulkUpdateStatus(dbOrIds, idsOrData, maybeData) {
  const hasRunner = isRunner(dbOrIds)
  const ids = hasRunner ? idsOrData : dbOrIds
  const { status, notes, updatedBy } = hasRunner ? maybeData : idsOrData

  if (!ids || !ids.length) return { ok: true, updated: 0 }

  const exec = async (client) => {
    for (const id of ids) {
      await client.query(
        `UPDATE customers
         SET followup_status = $1,
             followup_notes = COALESCE($2, followup_notes),
             followup_updated_by = $3,
             followup_updated_at = ${UTC_NOW_SQL},
             last_contacted = ${UTC_NOW_SQL},
             last_contact_source = 'Follow Up'
         WHERE id = $4`,
        [status, notes ?? null, updatedBy || null, id]
      )
      const checkpoint = await syncOpenCheckpoint(client, id, status, updatedBy)
      await logContact(client, id, { status, notes, updatedBy, checkpoint })
    }
  }

  if (hasRunner && typeof dbOrIds.connect !== 'function') {
    await exec(dbOrIds)
  } else {
    await withTransaction(exec)
  }

  return { ok: true, updated: ids.length }
}

const SALES_INITIATIVE_VALUES = ['Hard Selling', 'Non-Sales Initiative']

async function setSalesInitiative(dbOrId, idOrVal, maybeVal) {
  const hasRunner = isRunner(dbOrId)
  const runner = hasRunner ? dbOrId : getPool()
  const id = hasRunner ? idOrVal : dbOrId
  const value = hasRunner ? maybeVal : idOrVal

  if (!SALES_INITIATIVE_VALUES.includes(value)) throw new Error('Invalid sales_initiative: ' + value)
  await runner.query(`UPDATE customers SET sales_initiative = $1 WHERE id = $2`, [value, id])
  return { ok: true }
}

module.exports = {
  list,
  getMatchingForExport,
  updateStatus,
  bulkUpdateStatus,
  setSalesInitiative,
  myMonthCount,
}
