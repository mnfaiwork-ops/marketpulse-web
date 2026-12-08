const { query, queryRows, queryOne, withTransaction } = require('./pool')

const METRICS = [
  'onboarding_contacts',
  'followup_contacts',
  'redemption_rate',
  'voucher_floor',
]

const UNIT_BY_METRIC = {
  onboarding_contacts: 'count',
  followup_contacts: 'count',
  redemption_rate: 'percent',
  voucher_floor: 'count',
}

const UNITS = ['count', 'percent']
const MONTH_RE = /^\d{4}-\d{2}$/

function validateTarget({
  username, metric, periodStart, periodEnd, targetValue, unit,
}) {
  if (!username) throw new Error('username is required (use "*" for a team target)')
  if (!METRICS.includes(metric)) throw new Error(`unknown metric: ${metric}`)
  if (!UNITS.includes(unit)) throw new Error(`unknown unit: ${unit}`)
  if (UNIT_BY_METRIC[metric] !== unit) throw new Error(`metric ${metric} takes unit ${UNIT_BY_METRIC[metric]}, got ${unit}`)
  if (!MONTH_RE.test(periodStart || '')) throw new Error('periodStart must be YYYY-MM')
  if (!MONTH_RE.test(periodEnd || '')) throw new Error('periodEnd must be YYYY-MM')
  if (periodStart > periodEnd) throw new Error('periodStart is after periodEnd')
  if (!Number.isFinite(Number(targetValue))) throw new Error('targetValue must be a number')
}

const INSERT_TARGET_SQL = `
  INSERT INTO kpi_targets
    (username, metric, brand, marketplace, period_start, period_end,
     target_value, unit, created_by)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
  RETURNING id
`

async function addTarget({
  username, metric, brand, marketplace,
  periodStart, periodEnd, targetValue, unit, createdBy,
}) {
  validateTarget({ username, metric, periodStart, periodEnd, targetValue, unit })

  const row = await queryOne(INSERT_TARGET_SQL, [
    username, metric, brand || 'All', marketplace || 'All',
    periodStart, periodEnd, Number(targetValue), unit, createdBy || null,
  ])
  return { id: row.id }
}

async function listTargets({ periodStart } = {}) {
  if (periodStart) {
    return queryRows(`
      SELECT * FROM kpi_targets WHERE period_start = $1
      ORDER BY metric ASC, username ASC
    `, [periodStart])
  }
  return queryRows(`
    SELECT * FROM kpi_targets
    ORDER BY period_start DESC, metric ASC, username ASC
  `)
}

/**
 * The targets in force for one operator in one month.
 *
 * A row for the operator beats the team row ('*'). Where two rows of the same
 * specificity overlap a month — which happens when a period is re-issued — the
 * one inserted later wins, because that is the correction.
 */
async function resolveTargets({ username, month }) {
  if (!MONTH_RE.test(month || '')) return {}

  const rows = await queryRows(`
    SELECT username, metric, target_value, unit
    FROM kpi_targets
    WHERE (username = $1 OR username = '*')
      AND $2 BETWEEN period_start AND period_end
    ORDER BY id ASC
  `, [username || '', month])

  const out = {}
  for (const r of rows) {
    const source = r.username === '*' ? 'team' : 'user'
    const existing = out[r.metric]
    if (existing && existing.source === 'user' && source === 'team') continue
    out[r.metric] = { value: r.target_value, unit: r.unit, source }
  }
  return out
}

const TEMPLATES = [
  {
    id: 'cro-marketplace-smt2-2026',
    label: 'CRO Marketplace SMT II 2026',
    periodStart: '2026-07',
    periodEnd: '2026-12',
    rows: [
      { username: '*',    metric: 'onboarding_contacts', targetValue: 2500 },
      { username: '*',    metric: 'followup_contacts',   targetValue: 1500 },
      { username: 'kiki', metric: 'redemption_rate',     targetValue: 18,    brand: 'Amura' },
      { username: 'aeni', metric: 'redemption_rate',     targetValue: 11,    brand: 'Reglow' },
      { username: 'kiki', metric: 'voucher_floor',       targetValue: 4000,  brand: 'Amura' },
      { username: 'aeni', metric: 'voucher_floor',       targetValue: 14000, brand: 'Reglow' },
    ],
  },
]

function listTemplates() {
  return TEMPLATES.map(t => ({ id: t.id, label: t.label, periodStart: t.periodStart, periodEnd: t.periodEnd, rows: t.rows.length }))
}

async function applyTemplate({ id, createdBy } = {}) {
  const t = TEMPLATES.find(x => x.id === id)
  if (!t) throw new Error(`unknown template: ${id}`)

  let added = 0
  let skipped = 0
  await withTransaction(async (client) => {
    for (const r of t.rows) {
      const existing = await client.query(`
        SELECT 1 FROM kpi_targets
        WHERE username = $1 AND metric = $2 AND period_start = $3 AND period_end = $4
      `, [r.username, r.metric, t.periodStart, t.periodEnd])
      if (existing.rows.length > 0) { skipped++; continue }

      const unit = UNIT_BY_METRIC[r.metric]
      validateTarget({
        username: r.username, metric: r.metric,
        periodStart: t.periodStart, periodEnd: t.periodEnd,
        targetValue: r.targetValue, unit,
      })
      await client.query(INSERT_TARGET_SQL, [
        r.username, r.metric, r.brand || 'All', 'All',
        t.periodStart, t.periodEnd, Number(r.targetValue), unit, createdBy || 'template',
      ])
      added++
    }
  })
  return { added, skipped }
}

const DEFAULT_TEMPLATE = 'cro-marketplace-smt2-2026'

async function ensureDefaultTargets() {
  const flag = await queryOne("SELECT value FROM app_settings WHERE key = 'kpi_default_targets'")
  if (flag) return { added: 0, skipped: 0, already: true }
  const countRow = await queryOne('SELECT COUNT(*) AS n FROM kpi_targets')
  const empty = countRow.n === 0
  const result = empty ? await applyTemplate({ id: DEFAULT_TEMPLATE }) : { added: 0, skipped: 0 }
  await query(`
    INSERT INTO app_settings (key, value) VALUES ('kpi_default_targets', $1)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `, [DEFAULT_TEMPLATE])
  return result
}

module.exports = { METRICS, UNIT_BY_METRIC, TEMPLATES, addTarget, listTargets, resolveTargets, listTemplates, applyTemplate, ensureDefaultTargets }
