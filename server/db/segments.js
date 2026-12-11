// server/db/segments.js
const { randomUUID } = require('crypto')
const { getPool } = require('./pool')
const { STAGE_CASE_SQL, CURRENT_ONBOARDING_JOIN_SQL } = require('./onboarding')
const { UPSIDE_LISTS, isUpsideKind } = require('./cltvUpside')

const CLTV_STATUSES = ['baru', 'aktif', 'telat', 'berhenti']

function isRunner(x) {
  return x && typeof x.query === 'function'
}

function cltvExists(sqlOrObj, params) {
  if (sqlOrObj && typeof sqlOrObj === 'object') {
    return {
      sql: `EXISTS (SELECT 1 FROM customer_cltv cl WHERE cl.customer_id = id AND ${sqlOrObj.sql})`,
      params: sqlOrObj.params,
      nextIdx: sqlOrObj.nextIdx,
    }
  }
  return {
    sql: `EXISTS (SELECT 1 FROM customer_cltv cl WHERE cl.customer_id = id AND ${sqlOrObj})`,
    params: params || [],
  }
}

function numericCompare(col, op, value, idx) {
  if (op === 'between' && Array.isArray(value)) {
    return { sql: `${col} BETWEEN $${idx} AND $${idx + 1}`, params: [value[0], value[1]], nextIdx: idx + 2 }
  }
  const sqlOp = op === 'gte' ? '>=' : op === 'lte' ? '<=' : op === 'gt' ? '>' : '<'
  return { sql: `${col} ${sqlOp} $${idx}`, params: [value], nextIdx: idx + 1 }
}

const RFM_SEGMENTS = ['Loyal', 'Active', 'Developing', 'New', 'At-risk']

const FOLLOWUP_STATUSES = [
  'Belum Di Follow Up', 'Pesan Telah Dikirim', 'Sudah Respon',
  'Tidak Respon', 'Berhasil Reorder', 'Tidak Tertarik',
]

const SALES_INITIATIVE_VALUES = ['Hard Selling', 'Non-Sales Initiative']

// ── CRUD ─────────────────────────────────────────────────────────────────────

async function list(db) {
  const runner = isRunner(db) ? db : getPool()
  const { rows } = await runner.query(
    `SELECT * FROM segments ORDER BY is_preset DESC, updated_at DESC`
  )
  return rows.map(r => ({
    ...r,
    conditions: JSON.parse(r.conditions_json || '[]'),
    is_preset: !!r.is_preset,
  }))
}

async function save(dbOrData, maybeData) {
  const runner = isRunner(dbOrData) ? dbOrData : getPool()
  const data = isRunner(dbOrData) ? maybeData : dbOrData

  const id = randomUUID()
  const now = new Date().toISOString()
  await runner.query(
    `INSERT INTO segments (id, name, description, logic, conditions_json, created_by, created_at, updated_at, last_used_at, is_preset)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0)`,
    [
      id, data.name, data.description || '', data.logic || 'AND',
      JSON.stringify(data.conditions || []), data.created_by || null, now, now, now,
    ]
  )
  return { id }
}

async function update(dbOrId, idOrData, maybeData) {
  const hasRunner = isRunner(dbOrId)
  const runner = hasRunner ? dbOrId : getPool()
  const id = hasRunner ? idOrData : dbOrId
  const data = hasRunner ? maybeData : idOrData

  const now = new Date().toISOString()
  await runner.query(
    `UPDATE segments
     SET name = $1, description = $2, logic = $3, conditions_json = $4, updated_at = $5
     WHERE id = $6`,
    [
      data.name, data.description || '', data.logic || 'AND',
      JSON.stringify(data.conditions || []), now, id,
    ]
  )
  return { ok: true }
}

async function remove(dbOrId, maybeId) {
  const runner = isRunner(dbOrId) ? dbOrId : getPool()
  const id = isRunner(dbOrId) ? maybeId : dbOrId

  const seg = (await runner.query('SELECT is_preset FROM segments WHERE id = $1', [id])).rows[0]
  if (seg?.is_preset) return { error: 'Segmen bawaan tidak bisa dihapus.' }
  await runner.query('DELETE FROM segments WHERE id = $1', [id])
  return { ok: true }
}

// ── Preview ──────────────────────────────────────────────────────────────────

async function preview(dbOrConds, condsOrLogic, maybeLogic) {
  const hasRunner = isRunner(dbOrConds)
  const runner = hasRunner ? dbOrConds : getPool()
  const conditions = hasRunner ? condsOrLogic : dbOrConds
  const logic = hasRunner ? maybeLogic : condsOrLogic

  const { sql, params } = buildWhereClause(conditions, logic)
  const where = sql ? `WHERE ${sql}` : ''

  const total = (await runner.query('SELECT COUNT(*) AS n FROM customers c')).rows[0].n
  const count = (await runner.query(`SELECT COUNT(*) AS n FROM customers c ${where}`, params)).rows[0].n

  const { rows: byBrand } = await runner.query(
    `SELECT brand, COUNT(*) AS n FROM customers c ${where} GROUP BY brand`,
    params
  )

  const { rows: bySegment } = await runner.query(
    `SELECT COALESCE(r.segment, 'At-risk') AS segment, COUNT(*) AS n
     FROM customers c LEFT JOIN rfm_scores r ON r.customer_id = c.id
     ${where}
     GROUP BY COALESCE(r.segment, 'At-risk')`,
    params
  )

  const stageWhere = sql ? `WHERE c.id IN (SELECT id FROM customers WHERE ${sql})` : ''
  const { rows: byStage } = await runner.query(
    `SELECT COALESCE(${STAGE_CASE_SQL}, 'Belum Onboarding') AS stage, COUNT(*) AS n
     FROM customers c
     ${CURRENT_ONBOARDING_JOIN_SQL}
     ${stageWhere}
     GROUP BY stage`,
    params
  )

  const { rows: sample } = await runner.query(
    `SELECT c.id, c.username, c.city, c.brand,
            COALESCE(r.segment, 'At-risk') AS segment
     FROM customers c LEFT JOIN rfm_scores r ON r.customer_id = c.id
     ${where}
     LIMIT 5`,
    params
  )

  return { count, total, byBrand, bySegment, byStage, sample }
}

async function getMatchingCustomers(dbOrConds, condsOrLogic, maybeLogic) {
  const hasRunner = isRunner(dbOrConds)
  const runner = hasRunner ? dbOrConds : getPool()
  const conditions = hasRunner ? condsOrLogic : dbOrConds
  const logic = hasRunner ? maybeLogic : condsOrLogic

  const { sql, params } = buildWhereClause(conditions, logic)
  const where = sql ? `WHERE ${sql}` : ''
  const { rows } = await runner.query(
    `SELECT customers.id, customers.username, customers.recipient_name, customers.phone,
            customers.city, customers.province, customers.marketplace, customers.brand,
            customers.total_orders, customers.total_spend, customers.last_order_date,
            COALESCE(r.segment, 'At-risk') AS segment,
            ccl.cltv_12m, ccl.cltv_to_date, ccl.status AS cltv_status,
            ccl.peer_gap, ccl.first_order_value, ccl.days_since_last
     FROM customers
     LEFT JOIN rfm_scores r ON r.customer_id = customers.id
     LEFT JOIN customer_cltv ccl ON ccl.customer_id = customers.id
     ${where}
     ORDER BY customers.last_order_date DESC NULLS LAST`,
    params
  )
  return rows
}

// ── Field options (multi-select value lists) ──────────────────────────────────

const _fieldOptionsCache = new Map()

function clearFieldOptionsCache() {
  _fieldOptionsCache.clear()
}

async function getFieldOptions(dbOrFieldId, maybeFieldId) {
  const runner = isRunner(dbOrFieldId) ? dbOrFieldId : getPool()
  const fieldId = isRunner(dbOrFieldId) ? maybeFieldId : dbOrFieldId

  if (_fieldOptionsCache.has(fieldId)) return _fieldOptionsCache.get(fieldId)
  const options = await computeFieldOptions(runner, fieldId)
  _fieldOptionsCache.set(fieldId, options)
  return options
}

async function computeFieldOptions(runner, fieldId) {
  const distinctCol = async (table, col) => {
    const { rows } = await runner.query(
      `SELECT DISTINCT ${col} AS v FROM ${table} WHERE ${col} IS NOT NULL AND ${col} != '' ORDER BY ${col}`
    )
    return rows.map(r => ({ value: r.v, label: r.v }))
  }

  switch (fieldId) {
    case 'brand_bought':
    case 'brand_not_bought':
      return distinctCol('customers', 'brand')
    case 'marketplace':
      return distinctCol('customers', 'marketplace')
    case 'kota':
      return distinctCol('customers', 'city')
    case 'provinsi':
      return distinctCol('customers', 'province')
    case 'rfm':
      return RFM_SEGMENTS.map(s => ({ value: s, label: s }))
    case 'status_followup':
      return FOLLOWUP_STATUSES.map(s => ({ value: s, label: s }))
    case 'sales_initiative':
      return SALES_INITIATIVE_VALUES.map(s => ({ value: s, label: s }))
    case 'cltv_status':
      return CLTV_STATUSES.map(s => ({ value: s, label: s }))
    case 'sku_not_bought':
      return distinctCol('orders', 'sku')
    case 'product_bought': {
      const { rows } = await runner.query(
        `SELECT DISTINCT p.name AS product_name
         FROM orders o
         JOIN products_dim p ON p.id = o.product_id
         WHERE p.name != ''`
      )
      const names = new Set()
      for (const row of rows) {
        for (const part of String(row.product_name).split('+')) {
          const t = part.trim()
          if (t) names.add(t)
        }
      }
      return [...names].sort().map(v => ({ value: v, label: v }))
    }
    default:
      return []
  }
}

// ── Condition → SQL translation ───────────────────────────────────────────────

function buildWhereClause(conditions, logic, startIdx = 1) {
  if (!conditions || !conditions.length) return { sql: '', params: [], nextIdx: startIdx }
  const parts = []
  const params = []
  const joiner = logic === 'OR' ? ' OR ' : ' AND '
  let idx = startIdx

  for (const c of conditions) {
    const result = conditionToSql(c, idx)
    if (result) {
      parts.push(result.sql)
      params.push(...result.params)
      idx = result.nextIdx ?? (idx + result.params.length)
    }
  }
  return { sql: parts.join(joiner), params, nextIdx: idx }
}

function conditionToSql(c, startIdx = 1) {
  const v = c.value
  const idx = startIdx
  switch (c.field) {
    case 'brand_bought':
      return inClause('brand', v, c.operator === 'nin', idx)
    case 'brand_not_bought':
      return orderColClause('brand', v, true, idx)
    case 'rfm':
      return rfmClause(v, c.operator === 'nin', idx)
    case 'marketplace':
      return inClause('marketplace', v, c.operator === 'nin', idx)
    case 'kota':
      return inClause('city', v, c.operator === 'nin', idx)
    case 'provinsi':
      return inClause('province', v, c.operator === 'nin', idx)
    case 'product_bought':
      return productLikeClause(v, false, idx)
    case 'sku_not_bought':
      return orderColClause('sku', v, true, idx)
    case 'jumlah_beli_min':
      return numericClause('total_orders', c.operator, v, idx)
    case 'spend_min':
      return numericClause('total_spend', c.operator, v, idx)
    case 'periode_beli':
      return periodClause('last_order_date', c.operator, v, idx)
    case 'periode_kontak':
      return periodClause('last_contacted', c.operator, v, idx)
    case 'status_followup':
      return inClause('followup_status', v, c.operator === 'nin', idx)
    case 'batas_kontak_shopee':
      return shopeeWindowClause('marketplace', 'last_order_date', v, idx)
    case 'sales_initiative':
      return inClause('sales_initiative', v, c.operator === 'nin', idx)
    case 'cltv_status': {
      const statuses = (Array.isArray(v) ? v : [v]).filter(Boolean)
      if (statuses.length === 0) return { sql: '0=1', params: [], nextIdx: idx }
      const placeholders = statuses.map((_, i) => `$${idx + i}`).join(',')
      return {
        ...cltvExists(`cl.status IN (${placeholders})`, statuses),
        nextIdx: idx + statuses.length,
      }
    }
    case 'cltv_12m':
      return cltvExists(numericCompare('cl.cltv_12m', c.operator, v, idx))
    case 'cltv_to_date':
      return cltvExists(numericCompare('cl.cltv_to_date', c.operator, v, idx))
    case 'cltv_below_peer_pct':
      return cltvExists(numericCompare('(-cl.peer_gap_pct)', c.operator, v, idx))
    case 'cltv_upside': {
      if (!isUpsideKind(v)) return { sql: '0=1', params: [], nextIdx: idx }
      // Normalize any SQLite julianday(a) - julianday(b) in shared cltvUpside predicates.
      const pgPred = UPSIDE_LISTS[v].predicate.replace(
        /julianday\(([^)]+)\)\s*-\s*julianday\(([^)]+)\)/gi,
        '($1::date - $2::date)'
      )
      return { ...cltvExists(`(${pgPred})`, []), nextIdx: idx }
    }
    case 'customer_ids': {
      const ids = (Array.isArray(v) ? v : []).map(Number).filter(Number.isInteger)
      if (ids.length === 0) return { sql: '0=1', params: [], nextIdx: idx }
      return { sql: `id = ANY($${idx}::int[])`, params: [ids], nextIdx: idx + 1 }
    }
    default:
      return null
  }
}

function inClause(col, values, negate, idx) {
  if (!values || !values.length) return null
  const placeholders = values.map((_, i) => `$${idx + i}`).join(',')
  const op = negate ? 'NOT IN' : 'IN'
  return { sql: `${col} ${op} (${placeholders})`, params: values, nextIdx: idx + values.length }
}

function rfmClause(values, negate, idx) {
  if (!values || !values.length) return null
  const placeholders = values.map((_, i) => `$${idx + i}`).join(',')
  const op = negate ? 'NOT IN' : 'IN'
  return {
    sql: `COALESCE((SELECT segment FROM rfm_scores WHERE customer_id = id), 'At-risk') ${op} (${placeholders})`,
    params: values,
    nextIdx: idx + values.length,
  }
}

function orderColClause(col, values, negate, idx) {
  const clean = (Array.isArray(values) ? values : (values ? [values] : []))
    .map(v => String(v).trim()).filter(Boolean)
  if (!clean.length) return null
  const placeholders = clean.map((_, i) => `$${idx + i}`).join(',')
  const op = negate ? 'NOT IN' : 'IN'
  return {
    sql: `id ${op} (SELECT o.customer_id FROM orders o WHERE o.${col} IN (${placeholders}) AND o.status = 'Selesai')`,
    params: clean,
    nextIdx: idx + clean.length,
  }
}

function productLikeClause(values, negate, idx) {
  const clean = (Array.isArray(values) ? values : (values ? [values] : []))
    .map(v => String(v).trim()).filter(Boolean)
  if (!clean.length) return null
  const likeExprs = clean.map((_, i) => `name ILIKE $${idx + i}`).join(' OR ')
  const op = negate ? 'NOT IN' : 'IN'
  return {
    sql: `id ${op} (SELECT o.customer_id FROM orders o WHERE o.product_id IN (SELECT id FROM products_dim WHERE ${likeExprs}) AND o.status = 'Selesai')`,
    params: clean.map(v => `%${v}%`),
    nextIdx: idx + clean.length,
  }
}

function numericClause(col, op, value, idx) {
  if (op === 'between' && Array.isArray(value)) {
    return { sql: `${col} BETWEEN $${idx} AND $${idx + 1}`, params: [value[0], value[1]], nextIdx: idx + 2 }
  }
  const sqlOp = op === 'gt' ? '>' : op === 'gte' ? '>=' : op === 'lt' ? '<' : op === 'lte' ? '<=' : '<'
  return { sql: `${col} ${sqlOp} $${idx}`, params: [value], nextIdx: idx + 1 }
}

// Shopee chat closes 14 days after the last order, so a Shopee customer is
// reachable only inside that window. Other marketplaces pass through.
const SHOPEE_WINDOW_DEFAULT_DAYS = 14

function shopeeWindowDays(value) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && n > 0 ? n : SHOPEE_WINDOW_DEFAULT_DAYS
}

function shopeeWindowClause(marketplaceCol, lastOrderCol, value, idx) {
  return {
    sql: `(${marketplaceCol} IS DISTINCT FROM 'Shopee' OR ${lastOrderCol} >= to_char((NOW() AT TIME ZONE 'Asia/Jakarta')::date - ($${idx}::int * INTERVAL '1 day'), 'YYYY-MM-DD'))`,
    params: [shopeeWindowDays(value)],
    nextIdx: idx + 1,
  }
}

function periodClause(col, op, value, idx) {
  if (op === 'never') return { sql: `${col} IS NULL`, params: [], nextIdx: idx }
  if (op === 'last_n') {
    return {
      sql: `${col} >= to_char((NOW() AT TIME ZONE 'UTC')::date - ($${idx}::int * INTERVAL '1 day'), 'YYYY-MM-DD')`,
      params: [Number(value)],
      nextIdx: idx + 1,
    }
  }
  if (op === 'older_n') {
    return {
      sql: `${col} < to_char((NOW() AT TIME ZONE 'UTC')::date - ($${idx}::int * INTERVAL '1 day'), 'YYYY-MM-DD')`,
      params: [Number(value)],
      nextIdx: idx + 1,
    }
  }
  if (op === 'between' && Array.isArray(value)) {
    return { sql: `${col} BETWEEN $${idx} AND $${idx + 1}`, params: [value[0], value[1]], nextIdx: idx + 2 }
  }
  return null
}

module.exports = {
  shopeeWindowClause,
  SHOPEE_WINDOW_DEFAULT_DAYS,
  list,
  save,
  update,
  remove,
  preview,
  getFieldOptions,
  clearFieldOptionsCache,
  getMatchingCustomers,
  buildWhereClause,
  conditionToSql,
}
