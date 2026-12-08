const { queryOne, queryRows } = require('./pool')

const CUSTOMER_SORT_MAP = {
  username:        'c.username',
  city:            'c.city',
  province:        'c.province',
  marketplace:     'c.marketplace',
  segment:         "COALESCE(r.segment, 'At-risk')",
  last_order_date: 'c.last_order_date',
  total_orders:    'c.total_orders',
  total_spend:     'c.total_spend',
}

function buildCustomerWhere(filters) {
  const { brand, marketplace, segment, search, lastOrderDays } = filters
  const conditions = []
  const params = []
  const add = (val) => { params.push(val); return `$${params.length}` }

  if (brand)         conditions.push(`c.brand = ${add(brand)}`)
  if (marketplace)   conditions.push(`c.marketplace = ${add(marketplace)}`)
  if (segment)       conditions.push(`COALESCE(r.segment, 'At-risk') = ${add(segment)}`)
  if (search) {
    const p = add(`%${search}%`)
    conditions.push(`(c.username ILIKE ${p} OR c.recipient_name ILIKE ${p})`)
  }
  if (lastOrderDays) {
    const p = add(String(Number(lastOrderDays)))
    conditions.push(`c.last_order_date >= to_char((CURRENT_DATE - ($${params.length} || ' days')::interval), 'YYYY-MM-DD')`)
  }
  return { where: conditions.length ? 'WHERE ' + conditions.join(' AND ') : '', params }
}

async function list(filters = {}) {
  const { sortColumn, sortDirection } = filters
  const page = Math.max(1, Number(filters.page) || 1)
  const pageSize = Math.max(1, Math.min(Number(filters.pageSize) || 50, 500))
  const { where, params } = buildCustomerWhere(filters)
  const sortExpr = CUSTOMER_SORT_MAP[sortColumn]
  const dir = sortDirection === 'desc' ? 'DESC' : 'ASC'
  const orderClause = sortExpr ? `${sortExpr} ${dir} NULLS LAST, c.last_order_date DESC NULLS LAST` : 'c.last_order_date DESC NULLS LAST'
  const offset = (page - 1) * pageSize

  const rows = await queryRows(
    `SELECT
       c.id, c.username, c.recipient_name, c.phone,
       c.city, c.province, c.marketplace, c.brand,
       c.total_orders, c.total_spend, c.last_order_date, c.created_at,
       COALESCE(r.segment, 'At-risk') AS segment,
       r.recency, r.frequency, r.monetary
     FROM customers c
     LEFT JOIN rfm_scores r ON r.customer_id = c.id
     ${where}
     ORDER BY ${orderClause}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, pageSize, offset]
  )

  const stats = await queryOne(
    `SELECT COUNT(*) AS total, COALESCE(SUM(c.total_spend), 0) AS "totalSpend"
     FROM customers c
     LEFT JOIN rfm_scores r ON r.customer_id = c.id
     ${where}`,
    params
  )

  return { rows, total: stats.total, totalSpend: stats.totalSpend, page, pageSize }
}

async function exportList(filters = {}) {
  const { where, params } = buildCustomerWhere(filters)
  return queryRows(
    `SELECT
       c.id, c.username, c.recipient_name, c.phone,
       c.city, c.province, c.marketplace, c.brand,
       c.total_orders, c.total_spend, c.last_order_date,
       COALESCE(r.segment, 'At-risk') AS segment
     FROM customers c
     LEFT JOIN rfm_scores r ON r.customer_id = c.id
     ${where}
     ORDER BY c.last_order_date DESC NULLS LAST`,
    params
  )
}

async function get(id) {
  return queryOne(
    `SELECT
       c.*,
       COALESCE(r.segment, 'At-risk') AS segment,
       r.recency, r.frequency, r.monetary,
       r.calculated_at AS rfm_calculated_at
     FROM customers c
     LEFT JOIN rfm_scores r ON r.customer_id = c.id
     WHERE c.id = $1`,
    [id]
  )
}

module.exports = { list, exportList, get }
