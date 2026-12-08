// server/db/onboarding.js
//
// Single module for both Onboarding tabs (Baru / Existing). Baru vs Existing is
// is_new=1 vs is_new=0 on onboarding_journey — marking a checkpoint always
// writes the customer's one current Active row.
const { getPool, withTransaction } = require('./pool')
const contactLog = require('./contactLog')
const { shortProductName } = require('./productNames')

const VALID_CHECKPOINTS = [1, 2, 3]
const VALID_PRIORITIES = [1, 2, 3, 4]
const VALID_CP_STATUSES = ['Pending', 'Due', 'Sent', 'Responded', 'Skip', 'Done']
const GRADUATING_STATUSES = ['Done', 'Skip', 'Responded']
const NOT_RESOLVED = "('Done','Skip','Responded')"
const AUTO_SKIP_ELIGIBLE = "('Pending','Due')"

// CP1: H+0..H+13. CP2: H+14..H+27. CP3: H+28+ (open-ended — never expires).
const CP1_WINDOW_END = 13
const CP2_WINDOW_START = 14
const CP2_WINDOW_END = 27
const CP3_WINDOW_START = 28

const UTC_NOW_SQL = `to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`

function isRunner(x) {
  return x && typeof x.query === 'function'
}

function localDateSql(col) {
  const ts = `CASE WHEN ${col} ~ '(Z|z|[+-][0-9]{2}:?[0-9]{2})$' THEN ${col}::timestamptz ELSE (${col}::timestamp AT TIME ZONE 'UTC') END`
  return `to_char((${ts}) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')`
}

// Current calendar date in Asia/Jakarta (YYYY-MM-DD), safe on UTC servers.
function localDateISO(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d)
}

// dateStr: 'YYYY-MM-DD' — avoids local-timezone drift from `new Date(dateStr)` parsing.
function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().split('T')[0]
}

// Finds each customer's latest completed order not yet enrolled in
// onboarding_journey, supersedes any existing Active row for that customer,
// and inserts the new cycle.
async function enrollCustomers(db) {
  const exec = async (client) => {
    const { rows: candidates } = await client.query(`
      SELECT o.customer_id, o.order_id AS order_ref, o.delivered_date, o.order_date,
             c.total_orders,
             (SELECT r.segment FROM rfm_scores r WHERE r.customer_id = o.customer_id) AS rfm_segment,
             NOT EXISTS (SELECT 1 FROM onboarding_journey oj WHERE oj.customer_id = o.customer_id) AS is_first_cycle
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.status = 'Selesai'
        AND o.order_id NOT IN (SELECT order_id FROM onboarding_journey WHERE order_id IS NOT NULL)
        AND NOT EXISTS (
          SELECT 1 FROM onboarding_journey oj
          JOIN orders oj_o ON oj_o.order_id = oj.order_id
          WHERE oj.customer_id = o.customer_id
            AND COALESCE(oj_o.delivered_date, oj_o.order_date) >= COALESCE(o.delivered_date, o.order_date)
        )
        AND o.id = (
          SELECT o2.id FROM orders o2
          WHERE o2.customer_id = o.customer_id
            AND o2.status = 'Selesai'
            AND o2.order_id NOT IN (SELECT order_id FROM onboarding_journey WHERE order_id IS NOT NULL)
            AND NOT EXISTS (
              SELECT 1 FROM onboarding_journey oj
              JOIN orders oj_o ON oj_o.order_id = oj.order_id
              WHERE oj.customer_id = o2.customer_id
                AND COALESCE(oj_o.delivered_date, oj_o.order_date) >= COALESCE(o2.delivered_date, o2.order_date)
            )
          ORDER BY COALESCE(o2.delivered_date, o2.order_date) DESC, o2.id DESC
          LIMIT 1
        )
    `)

    let enrolled = 0
    for (const c of candidates) {
      let delivDate
      let estimated = 0
      if (c.delivered_date && c.delivered_date.trim() !== '') {
        delivDate = c.delivered_date.split(' ')[0]
      } else if (c.order_date && c.order_date.trim() !== '') {
        delivDate = addDays(c.order_date.split(' ')[0], 3)
        estimated = 1
      } else {
        continue
      }

      const isNew = Boolean(c.is_first_cycle) && c.total_orders === 1 && c.rfm_segment === 'New'
      await client.query(
        `UPDATE onboarding_journey
         SET journey_status = 'Graduated',
             graduated_at = ${UTC_NOW_SQL},
             graduated_reason = 'superseded_by_new_order'
         WHERE customer_id = $1 AND journey_status = 'Active'`,
        [c.customer_id]
      )
      const result = await client.query(
        `INSERT INTO onboarding_journey
           (customer_id, order_id, is_new, delivered_date, delivered_date_estimated, cp2_due_date, cp3_due_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (order_id) DO NOTHING`,
        [
          c.customer_id, c.order_ref, isNew ? 1 : 0,
          delivDate, estimated,
          addDays(delivDate, 14), addDays(delivDate, 28),
        ]
      )
      if (result.rowCount > 0) enrolled++
    }
    return enrolled
  }

  let enrolled
  if (isRunner(db) && typeof db.connect !== 'function') {
    enrolled = await exec(db)
  } else {
    enrolled = await withTransaction(exec)
  }

  invalidateExpirySweep()
  return enrolled
}

// Window membership expressed as a range of delivered_date against $1 (today 'YYYY-MM-DD'),
// so idx_onboarding_journey_bucket can drive the lookup.
const deliveredBetween = (oldestDaysAgo, newestDaysAgo) =>
  newestDaysAgo === 0
    ? `j.delivered_date BETWEEN to_char($1::date - INTERVAL '${oldestDaysAgo} days', 'YYYY-MM-DD') AND to_char($1::date, 'YYYY-MM-DD')`
    : `j.delivered_date BETWEEN to_char($1::date - INTERVAL '${oldestDaysAgo} days', 'YYYY-MM-DD') AND to_char($1::date - INTERVAL '${newestDaysAgo} days', 'YYYY-MM-DD')`

const CP3_SENT_FROM_TODO = `(j.cp3_status = 'Sent' AND j.cp3_notes LIKE '%Auto-completed via Follow Up%')`

const CP_CONDITIONS = {
  1: `j.cp1_status NOT IN ${NOT_RESOLVED} AND ${deliveredBetween(CP1_WINDOW_END, 0)}`,
  2: `j.cp2_status NOT IN ${NOT_RESOLVED} AND ${deliveredBetween(CP2_WINDOW_END, CP2_WINDOW_START)}`,
  3: `j.cp3_status NOT IN ${NOT_RESOLVED} AND NOT ${CP3_SENT_FROM_TODO} AND j.delivered_date <= to_char($1::date - INTERVAL '${CP3_WINDOW_START} days', 'YYYY-MM-DD')`,
}
const DUE_DATE_COL = { 1: 'j.delivered_date', 2: 'j.cp2_due_date', 3: 'j.cp3_due_date' }

// Informational per-customer onboarding stage badge (used by followup.js and segments.js).
// Expects the current-cycle row aliased `oj` (see CURRENT_ONBOARDING_JOIN_SQL).
const STAGE_CASE_SQL = `
  CASE
    WHEN oj.customer_id IS NULL THEN NULL
    WHEN oj.journey_status = 'Graduated' THEN 'Lulus'
    WHEN oj.cp1_status NOT IN ${NOT_RESOLVED}
      AND ((NOW() AT TIME ZONE 'UTC')::date - NULLIF(oj.delivered_date, '')::date) BETWEEN 0 AND ${CP1_WINDOW_END} THEN 'H+0'
    WHEN oj.cp2_status NOT IN ${NOT_RESOLVED}
      AND ((NOW() AT TIME ZONE 'UTC')::date - NULLIF(oj.delivered_date, '')::date) BETWEEN ${CP2_WINDOW_START} AND ${CP2_WINDOW_END} THEN 'H+14'
    WHEN oj.cp3_status NOT IN ${NOT_RESOLVED}
      AND ((NOW() AT TIME ZONE 'UTC')::date - NULLIF(oj.delivered_date, '')::date) >= ${CP3_WINDOW_START} THEN 'H+28'
    ELSE NULL
  END
`

// Picks THE current onboarding_journey row per customer (Active if it exists,
// else most recent by id). Expects `customers` aliased `c` in the enclosing query.
const CURRENT_ONBOARDING_JOIN_SQL = `
  LEFT JOIN onboarding_journey oj ON oj.id = (
    SELECT oj2.id FROM onboarding_journey oj2
    WHERE oj2.customer_id = c.id
    ORDER BY CASE WHEN oj2.journey_status = 'Active' THEN 0 ELSE 1 END, oj2.id DESC
    LIMIT 1
  )
`

// Queue priority using native PG function mp_low_repurchase(brand, name).
const PRIORITY_SQL = `
  CASE (
    SELECT LEAST(COUNT(DISTINCT o3.order_day), 2) FROM orders o3
    WHERE o3.customer_id = j.customer_id AND o3.brand = o.brand AND o3.status != 'Dibatalkan'
      AND o3.order_day < o.order_day
  )
    WHEN 1 THEN 1
    WHEN 2 THEN 2
    ELSE CASE WHEN COALESCE(
      (SELECT MIN(mp_low_repurchase(o.brand, pi.name))
       FROM order_items i JOIN products_dim pi ON pi.id = i.product_id
       WHERE i.order_id = j.order_id),
      mp_low_repurchase(o.brand, po.name)
    ) = 1 THEN 4 ELSE 3 END
  END
`

// No-op in PostgreSQL — mp_low_repurchase is a native PG function in schema.sql.
function ensureSqlFunctions() {}

// Every product in the order, cut to a name CS can paste into a chat.
function productList(brand, itemNames, fallback) {
  const names = itemNames ? itemNames.split('\u001f') : (fallback ? [fallback] : [])
  return [...new Set(names.map(n => shortProductName(brand, n)).filter(Boolean))]
}

function buildSortClause(dueDateCol, sortColumn, sortDirection) {
  const map = {
    priority:    'priority',
    username:    'c.username',
    recipient:   'c.recipient_name',
    city:        'c.city',
    marketplace: 'c.marketplace',
    brand:       'c.brand',
    product:     'po.name',
    due_date:    dueDateCol,
    days:        dueDateCol,
    order_id:    'j.order_id',
  }
  const expr = map[sortColumn]
  if (!expr) return ''
  const dir = sortDirection === 'desc' ? 'DESC' : 'ASC'
  return `${expr} ${dir}, `
}

async function expireStaleCheckpoint(runner, cp, cutoffDays, windowLabel) {
  const cutoff = addDays(localDateISO(), -cutoffDays)
  const field = `cp${cp}`
  await runner.query(
    `UPDATE onboarding_journey
     SET ${field}_status = 'Skip',
         ${field}_contacted_at = ${UTC_NOW_SQL},
         ${field}_notes = CASE
           WHEN ${field}_notes IS NULL OR ${field}_notes = '' THEN 'Auto-skip: lewat window ${windowLabel}'
           ELSE ${field}_notes || ' | Auto-skip: lewat window ${windowLabel}'
         END,
         updated_at = ${UTC_NOW_SQL}
     WHERE journey_status = 'Active'
       AND ${field}_status IN ${AUTO_SKIP_ELIGIBLE}
       AND delivered_date <= $1`,
    [cutoff]
  )
}

async function graduateFullyResolvedActive(runner) {
  await runner.query(`
    UPDATE onboarding_journey
    SET journey_status = 'Graduated',
        graduated_at = ${UTC_NOW_SQL},
        graduated_reason = 'all_complete'
    WHERE journey_status = 'Active'
      AND cp1_status IN ${NOT_RESOLVED}
      AND cp2_status IN ${NOT_RESOLVED}
      AND cp3_status IN ${NOT_RESOLVED}
  `)
}

let _lastExpirySweep = null

async function expireStaleCheckpoints(runner) {
  const today = localDateISO()
  if (_lastExpirySweep === today) return
  await expireStaleCheckpoint(runner, 1, CP1_WINDOW_END + 1, `H+0-${CP1_WINDOW_END}`)
  await expireStaleCheckpoint(runner, 2, CP3_WINDOW_START, `H+${CP2_WINDOW_START}-${CP2_WINDOW_END}`)
  await graduateFullyResolvedActive(runner)
  _lastExpirySweep = today
}

function invalidateExpirySweep() {
  _lastExpirySweep = null
}

async function getList(dbOrParams, maybeParams) {
  const runner = isRunner(dbOrParams) ? dbOrParams : getPool()
  const params = (isRunner(dbOrParams) ? maybeParams : dbOrParams) || {}

  await expireStaleCheckpoints(runner)

  const { isNew, checkpoint, brand, marketplace, city, product, search, priority, page = 1, pageSize = 100, sortColumn, sortDirection } = params
  const cp = Number(checkpoint)
  if (!VALID_CHECKPOINTS.includes(cp)) throw new Error('Invalid checkpoint: ' + checkpoint)
  const tier = VALID_PRIORITIES.includes(Number(priority)) ? Number(priority) : null
  const offset = (page - 1) * pageSize
  const today = localDateISO()
  const dueDateCol = DUE_DATE_COL[cp]

  // $1 = today (used by CP_CONDITIONS[cp] and days_until_due), $2 = isNew
  const values = [today, isNew ? 1 : 0]
  const conditions = ["j.journey_status = 'Active'", 'j.is_new = $2', CP_CONDITIONS[cp]]

  const add = (val) => { values.push(val); return `$${values.length}` }
  if (brand)       conditions.push(`c.brand = ${add(brand)}`)
  if (marketplace) conditions.push(`c.marketplace = ${add(marketplace)}`)
  if (city)        conditions.push(`c.city = ${add(city)}`)
  if (product)     conditions.push(`po.name ILIKE ${add(`%${product}%`)}`)
  if (search)      conditions.push(`c.username ILIKE ${add(`%${search}%`)}`)
  if (tier)        conditions.push(`(${PRIORITY_SQL}) = ${add(tier)}`)

  const where = 'WHERE ' + conditions.join(' AND ')
  const FROM = `
    FROM onboarding_journey j
    JOIN customers c ON c.id = j.customer_id
    LEFT JOIN orders o ON o.order_id = j.order_id
    LEFT JOIN products_dim po ON po.id = o.product_id
  `
  const COUNT_FROM = product || tier ? FROM : `
    FROM onboarding_journey j
    JOIN customers c ON c.id = j.customer_id
  `

  const countRow = (await runner.query(`SELECT COUNT(*) AS total ${COUNT_FROM} ${where}`, values)).rows[0]
  const total = countRow?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  const pageValues = [...values, pageSize, offset]
  const limitParam = `$${values.length + 1}`
  const offsetParam = `$${values.length + 2}`
  const primarySort = buildSortClause(dueDateCol, sortColumn, sortDirection)

  const { rows } = await runner.query(
    `SELECT
       j.id AS journey_id, j.customer_id, j.order_id, j.cp1_status, j.cp2_status, j.cp3_status,
       c.username, c.recipient_name, c.city, c.province, c.marketplace, c.brand,
       c.total_orders, c.total_spend,
       po.name AS product_name, o.brand AS order_brand,
       (SELECT STRING_AGG(pi.name, CHR(31) ORDER BY i.id)
        FROM order_items i JOIN products_dim pi ON pi.id = i.product_id
        WHERE i.order_id = j.order_id) AS item_names,
       ${PRIORITY_SQL} AS priority,
       ${dueDateCol} AS due_date,
       (NULLIF(${dueDateCol}, '')::date - $1::date) AS days_until_due
     ${FROM}
     ${where}
     ORDER BY
       ${primarySort}priority ASC,
       ${cp === 3 ? 'days_until_due DESC' : 'days_until_due ASC'}
     LIMIT ${limitParam} OFFSET ${offsetParam}`,
    pageValues
  )

  for (const r of rows) {
    r.products = productList(r.order_brand || r.brand, r.item_names, r.product_name)
    delete r.item_names
    delete r.order_brand
  }

  return { rows, total, page, pageSize, totalPages, checkpoint: cp }
}

async function getPriorityCounts(dbOrParams, maybeParams) {
  const runner = isRunner(dbOrParams) ? dbOrParams : getPool()
  const params = (isRunner(dbOrParams) ? maybeParams : dbOrParams) || {}

  const { isNew, checkpoint, brand, marketplace, city, product, search } = params
  const cp = Number(checkpoint)
  if (!VALID_CHECKPOINTS.includes(cp)) throw new Error('Invalid checkpoint: ' + checkpoint)

  const values = [localDateISO(), isNew ? 1 : 0]
  const conditions = ["j.journey_status = 'Active'", 'j.is_new = $2', CP_CONDITIONS[cp]]
  const add = (val) => { values.push(val); return `$${values.length}` }

  if (brand)       conditions.push(`c.brand = ${add(brand)}`)
  if (marketplace) conditions.push(`c.marketplace = ${add(marketplace)}`)
  if (city)        conditions.push(`c.city = ${add(city)}`)
  if (product)     conditions.push(`po.name ILIKE ${add(`%${product}%`)}`)
  if (search)      conditions.push(`c.username ILIKE ${add(`%${search}%`)}`)

  const { rows } = await runner.query(
    `SELECT priority, COUNT(*) AS n FROM (
       SELECT ${PRIORITY_SQL} AS priority
       FROM onboarding_journey j
       JOIN customers c ON c.id = j.customer_id
       LEFT JOIN orders o ON o.order_id = j.order_id
       LEFT JOIN products_dim po ON po.id = o.product_id
       WHERE ${conditions.join(' AND ')}
     ) sub GROUP BY priority`,
    values
  )

  const counts = { 1: 0, 2: 0, 3: 0, 4: 0 }
  for (const r of rows) counts[r.priority] = r.n
  return { checkpoint: cp, counts, total: rows.reduce((sum, r) => sum + r.n, 0) }
}

async function getGraduatedList(dbOrParams, maybeParams) {
  const runner = isRunner(dbOrParams) ? dbOrParams : getPool()
  const params = (isRunner(dbOrParams) ? maybeParams : dbOrParams) || {}

  const { isNew, brand, marketplace, search, page = 1, pageSize = 100 } = params
  const offset = (page - 1) * pageSize

  const values = [isNew ? 1 : 0]
  const conditions = ["j.journey_status = 'Graduated'", 'j.is_new = $1']
  const add = (val) => { values.push(val); return `$${values.length}` }

  if (brand)       conditions.push(`c.brand = ${add(brand)}`)
  if (marketplace) conditions.push(`c.marketplace = ${add(marketplace)}`)
  if (search)      conditions.push(`c.username ILIKE ${add(`%${search}%`)}`)

  const where = 'WHERE ' + conditions.join(' AND ')
  const FROM = `
    FROM onboarding_journey j
    JOIN customers c ON c.id = j.customer_id
  `

  const countRow = (await runner.query(`SELECT COUNT(*) AS total ${FROM} ${where}`, values)).rows[0]
  const total = countRow?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  const pageValues = [...values, pageSize, offset]
  const { rows } = await runner.query(
    `SELECT
       j.id AS journey_id, j.customer_id, j.graduated_at, j.graduated_reason,
       c.username, c.brand, c.marketplace, c.total_orders
     ${FROM}
     ${where}
     ORDER BY j.graduated_at DESC
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    pageValues
  )

  return { rows, total, page, pageSize, totalPages }
}

async function updateCheckpoint(dbOrParams, maybeParams) {
  const runner = isRunner(dbOrParams) ? dbOrParams : getPool()
  const params = isRunner(dbOrParams) ? maybeParams : dbOrParams

  const { customerId, checkpoint, status, notes, updatedBy, skipContactStamp = false } = params
  const cp = Number(checkpoint)
  if (!VALID_CHECKPOINTS.includes(cp)) throw new Error('Invalid checkpoint: ' + checkpoint)
  if (!VALID_CP_STATUSES.includes(status)) throw new Error('Invalid status: ' + status)

  const now = new Date().toISOString()
  const cpField = `cp${cp}`

  await runner.query(
    `UPDATE onboarding_journey
     SET ${cpField}_status = $1,
         ${cpField}_contacted_at = $2,
         ${cpField}_notes = $3,
         ${cpField}_updated_by = $4,
         updated_at = $5
     WHERE customer_id = $6 AND journey_status = 'Active'`,
    [status, now, notes || '', updatedBy || null, now, customerId]
  )

  const j = (await runner.query(
    `SELECT * FROM onboarding_journey WHERE customer_id = $1 AND journey_status = 'Active'`,
    [customerId]
  )).rows[0]
  if (!j) return { ok: true, graduated: false }

  const allDone = GRADUATING_STATUSES.includes(j.cp1_status)
    && GRADUATING_STATUSES.includes(j.cp2_status)
    && GRADUATING_STATUSES.includes(j.cp3_status)

  if (allDone) {
    await runner.query(
      `UPDATE onboarding_journey
       SET journey_status = 'Graduated', graduated_at = $1, graduated_reason = 'all_complete'
       WHERE id = $2`,
      [now, j.id]
    )
  }

  if (!skipContactStamp) {
    await runner.query(
      `UPDATE customers SET last_contacted = $1, last_contact_source = $2 WHERE id = $3`,
      [now, `CP${cp} — Onboarding`, customerId]
    )

    await contactLog.append(runner, {
      customerId, source: 'Onboarding', checkpoint: cp,
      status, notes, agent: updatedBy, contactedAt: now,
      journeyId: j.id, isNew: j.is_new,
    })
  }

  return { ok: true, graduated: allDone }
}

async function bulkUpdateCheckpoint(dbOrParams, maybeParams) {
  const hasRunner = isRunner(dbOrParams)
  const params = hasRunner ? maybeParams : dbOrParams
  const { customerIds, checkpoint, status, notes, updatedBy, skipContactStamp = false } = params
  const cp = Number(checkpoint)
  if (!VALID_CHECKPOINTS.includes(cp)) throw new Error('Invalid checkpoint: ' + checkpoint)
  if (!VALID_CP_STATUSES.includes(status)) throw new Error('Invalid status: ' + status)

  const exec = async (client) => {
    let graduated = 0
    for (const id of customerIds) {
      const result = await updateCheckpoint(client, {
        customerId: id, checkpoint: cp, status, notes, updatedBy, skipContactStamp,
      })
      if (result.graduated) graduated++
    }
    return graduated
  }

  const graduated = (hasRunner && typeof dbOrParams.connect !== 'function')
    ? await exec(dbOrParams)
    : await withTransaction(exec)

  return { ok: true, updated: customerIds.length, graduated }
}

async function getSummary(dbOrParams, maybeParams) {
  const runner = isRunner(dbOrParams) ? dbOrParams : getPool()
  const params = (isRunner(dbOrParams) ? maybeParams : dbOrParams) || {}

  await expireStaleCheckpoints(runner)
  const { isNew, brand, marketplace, city, product } = params

  const values = [localDateISO(), isNew ? 1 : 0]
  const conditions = []
  const add = (val) => { values.push(val); return `$${values.length}` }

  if (brand)       conditions.push(`c.brand = ${add(brand)}`)
  if (marketplace) conditions.push(`c.marketplace = ${add(marketplace)}`)
  if (city)        conditions.push(`c.city = ${add(city)}`)
  if (product)     conditions.push(`po.name ILIKE ${add(`%${product}%`)}`)
  const extraWhere = conditions.length ? 'AND ' + conditions.join(' AND ') : ''

  const FROM = `
    FROM onboarding_journey j
    JOIN customers c ON c.id = j.customer_id
    ${product ? 'LEFT JOIN orders o ON o.order_id = j.order_id LEFT JOIN products_dim po ON po.id = o.product_id' : ''}
  `

  const countWhere = async (rowFilter) => {
    const row = (await runner.query(
      `SELECT COUNT(*) AS n ${FROM} WHERE ${rowFilter} AND j.is_new = $2 ${extraWhere}`,
      values
    )).rows[0]
    return row ? row.n : 0
  }

  const [cp1, cp2, cp3, graduated] = await Promise.all([
    countWhere(`j.journey_status = 'Active' AND ${CP_CONDITIONS[1]}`),
    countWhere(`j.journey_status = 'Active' AND ${CP_CONDITIONS[2]}`),
    countWhere(`j.journey_status = 'Active' AND ${CP_CONDITIONS[3]}`),
    countWhere(`j.journey_status = 'Graduated' AND $1::text IS NOT NULL`),
  ])

  return { cp1, cp2, cp3, graduated }
}

async function getContactHistory(dbOrParams, maybeParams) {
  const runner = isRunner(dbOrParams) ? dbOrParams : getPool()
  const params = (isRunner(dbOrParams) ? maybeParams : dbOrParams) || {}

  const { isNew, brand, marketplace, search, startDate, endDate, source, page = 1, pageSize = 100 } = params
  const offset = (page - 1) * pageSize

  const buildWhere = (includeSource) => {
    const values = [isNew ? 1 : 0]
    const conditions = ['cl.is_new = $1']
    const add = (val) => { values.push(val); return `$${values.length}` }

    if (brand)       conditions.push(`c.brand = ${add(brand)}`)
    if (marketplace) conditions.push(`c.marketplace = ${add(marketplace)}`)
    if (search)      conditions.push(`c.username ILIKE ${add(`%${search}%`)}`)
    if (includeSource && source) conditions.push(`cl.source = ${add(source)}`)
    if (startDate && endDate) {
      const sParam = add(startDate)
      const eParam = add(endDate)
      conditions.push(`cl.contacted_at IS NOT NULL AND cl.contacted_at != '' AND ${localDateSql('cl.contacted_at')} BETWEEN ${sParam} AND ${eParam}`)
    }
    return { where: 'WHERE ' + conditions.join(' AND '), values }
  }

  const FROM = `
    FROM contact_log cl
    JOIN customers c ON c.id = cl.customer_id
  `

  const { where, values } = buildWhere(true)
  const totalRow = (await runner.query(`SELECT COUNT(*) AS total ${FROM} ${where}`, values)).rows[0]
  const total = totalRow ? totalRow.total : 0
  const totalPages = Math.max(1, Math.ceil(total / pageSize))

  const { rows: statusBreakdown } = await runner.query(
    `SELECT cl.status AS status, COUNT(*) AS count ${FROM} ${where} GROUP BY cl.status`,
    values
  )

  const { where: sourceWhere, values: sourceValues } = buildWhere(false)
  const { rows: sourceBreakdown } = await runner.query(
    `SELECT cl.source AS source, COUNT(*) AS count, COUNT(DISTINCT cl.customer_id) AS customers
     ${FROM} ${sourceWhere} GROUP BY cl.source`,
    sourceValues
  )

  const pageValues = [...values, pageSize, offset]
  const { rows } = await runner.query(
    `SELECT
       cl.id AS log_id, cl.journey_id, cl.customer_id, cl.source, cl.checkpoint,
       cl.status, cl.notes, cl.agent AS updated_by, cl.contacted_at, cl.is_new,
       cl.derived,
       c.username, c.marketplace, c.brand
     ${FROM}
     ${where}
     ORDER BY cl.contacted_at DESC, cl.id DESC
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    pageValues
  )

  return { rows, total, page, pageSize, totalPages, statusBreakdown, sourceBreakdown }
}

async function findOpenCheckpoint(dbOrCustomerId, maybeCustomerId) {
  const runner = isRunner(dbOrCustomerId) ? dbOrCustomerId : getPool()
  const customerId = isRunner(dbOrCustomerId) ? maybeCustomerId : dbOrCustomerId

  const oj = (await runner.query(
    `SELECT * FROM onboarding_journey WHERE customer_id = $1 AND journey_status = 'Active'`,
    [customerId]
  )).rows[0]
  if (!oj || !oj.delivered_date) return null

  const today = localDateISO()
  const days = Math.floor((Date.parse(today) - Date.parse(oj.delivered_date)) / 86400000)
  const resolved = s => GRADUATING_STATUSES.includes(s)

  if (!resolved(oj.cp1_status) && days >= 0 && days <= CP1_WINDOW_END) return 1
  if (!resolved(oj.cp2_status) && days >= CP2_WINDOW_START && days <= CP2_WINDOW_END) return 2
  if (!resolved(oj.cp3_status) && days >= CP3_WINDOW_START) return 3
  return null
}

module.exports = {
  enrollCustomers,
  invalidateExpirySweep,
  getList,
  getPriorityCounts,
  getGraduatedList,
  updateCheckpoint,
  bulkUpdateCheckpoint,
  getSummary,
  getContactHistory,
  findOpenCheckpoint,
  STAGE_CASE_SQL,
  CURRENT_ONBOARDING_JOIN_SQL,
  PRIORITY_SQL,
  ensureSqlFunctions,
}
