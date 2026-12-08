const { queryOne, withTransaction } = require('./pool')

const MONTH_RE = /^\d{4}-\d{2}$/

/**
 * Store one brand-month. created_by is written on insert and, on conflict,
 * only ever healed from NULL — the same rule db/vouchers.js follows, for the
 * same reason: the person who keyed a figure is part of the record.
 */
async function upsertMembership({ month, brand, memberBase, buyingMembers, orders, gmv, updatedBy }) {
  if (!MONTH_RE.test(month || '')) throw new Error('month must be YYYY-MM')
  if (!brand) throw new Error('brand is required')

  const mBase = Math.round(Number(memberBase) || 0)
  const bMembers = Math.round(Number(buyingMembers) || 0)
  const ord = Math.round(Number(orders) || 0)
  const gmvVal = Math.round(Number(gmv) || 0)
  const agent = updatedBy || null

  await withTransaction(async (client) => {
    const { rows } = await client.query(`
      INSERT INTO membership_entries
        (month, brand, member_base, buying_members, orders, gmv, created_by, updated_by, updated_at)
      VALUES
        ($1, $2, $3, $4, $5, $6, $7, $7, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
      ON CONFLICT(month, brand) DO UPDATE SET
        member_base    = EXCLUDED.member_base,
        buying_members = EXCLUDED.buying_members,
        orders         = EXCLUDED.orders,
        gmv            = EXCLUDED.gmv,
        created_by     = COALESCE(membership_entries.created_by, EXCLUDED.created_by),
        updated_by     = EXCLUDED.updated_by,
        updated_at     = EXCLUDED.updated_at
      RETURNING id
    `, [month, brand, mBase, bMembers, ord, gmvVal, agent])

    const entryId = rows[0].id

    await client.query(`
      INSERT INTO membership_entry_log
        (entry_id, month, brand, member_base, buying_members, orders, gmv, agent, written_at)
      VALUES
        ($1, $2, $3, $4, $5, $6, $7, $8, to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'))
    `, [entryId, month, brand, mBase, bMembers, ord, gmvVal, agent])
  })

  return { ok: true }
}

/**
 * The keyed figures, plus one number that is not keyed: brand GMV for the same
 * month, straight out of orders.
 */
async function getMembershipMonthly({ brand, months }) {
  const entrySql = `
    SELECT member_base AS "memberBase", buying_members AS "buyingMembers",
           orders, gmv, created_by AS "createdBy", updated_by AS "updatedBy"
    FROM membership_entries WHERE month = $1 AND brand = $2
  `

  const brandGmvSql = `
    SELECT COALESCE(SUM(amount), 0) AS gmv
    FROM orders
    WHERE brand = $1 AND substr(order_date, 1, 7) = $2
  `

  const validMonths = (months || []).filter(m => MONTH_RE.test(m))
  const out = []
  for (const month of validMonths) {
    const [e, gmvRow] = await Promise.all([
      queryOne(entrySql, [month, brand]),
      queryOne(brandGmvSql, [brand, month]),
    ])
    const brandGmv = gmvRow.gmv

    if (!e) {
      out.push({
        month, brand,
        memberBase: null, buyingMembers: null, orders: null, gmv: null,
        brandGmv, gmvShare: null, createdBy: null, updatedBy: null,
      })
      continue
    }
    out.push({
      month, brand,
      memberBase: e.memberBase,
      buyingMembers: e.buyingMembers,
      orders: e.orders,
      gmv: e.gmv,
      brandGmv,
      gmvShare: brandGmv > 0 ? Math.round((e.gmv / brandGmv) * 1000) / 10 : null,
      createdBy: e.createdBy,
      updatedBy: e.updatedBy,
    })
  }
  return out
}

module.exports = { upsertMembership, getMembershipMonthly }
