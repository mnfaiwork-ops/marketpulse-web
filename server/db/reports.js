// server/db/reports.js
const { getPool } = require('./pool')

function isRunner(x) {
  return x && typeof x.query === 'function'
}

// Convert stored UTC timestamp string to Asia/Jakarta calendar date ('YYYY-MM-DD').
function localDateSql(col) {
  const ts = `CASE WHEN ${col} ~ '(Z|z|[+-][0-9]{2}:?[0-9]{2})$' THEN ${col}::timestamptz ELSE (${col}::timestamp AT TIME ZONE 'UTC') END`
  return `to_char((${ts}) AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')`
}

// Per-checkpoint stats for the onboarding_journey table, filtered by isNew
// (true = onboarding/new-customer journey, false = repeat-buyer journey).
async function getJourneyCpStats(runner, isNew, { startDate, endDate, brand, marketplace }) {
  const FROM = `FROM onboarding_journey j JOIN customers c ON c.id = j.customer_id`
  const isNewInt = isNew ? 1 : 0
  const cpStats = {}

  for (const cp of [1, 2, 3]) {
    const field = `cp${cp}`
    const col = `j.${field}_contacted_at`
    const dateCond = `${col} IS NOT NULL AND ${col} != '' AND ${localDateSql(col)} BETWEEN $4 AND $5`

    const { rows: activityRows } = await runner.query(
      `SELECT j.${field}_status AS status, COUNT(*) AS count
       ${FROM}
       WHERE ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
         AND j.is_new = $3
         AND ${dateCond}
       GROUP BY j.${field}_status`,
      [brand, marketplace, isNewInt, startDate, endDate]
    )
    const byStatus = { Sent: 0, Responded: 0, Skip: 0, Done: 0 }
    for (const r of activityRows) if (r.status in byStatus) byStatus[r.status] = r.count

    const manualRow = (await runner.query(
      `SELECT COUNT(*) AS c ${FROM}
       WHERE ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
         AND j.is_new = $3
         AND ${dateCond}
         AND j.${field}_updated_by IS NOT NULL AND j.${field}_updated_by != ''`,
      [brand, marketplace, isNewInt, startDate, endDate]
    )).rows[0]
    const manual = manualRow ? manualRow.c : 0

    const autoSkipRow = (await runner.query(
      `SELECT COUNT(*) AS c ${FROM}
       WHERE ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
         AND j.is_new = $3
         AND ${dateCond}
         AND (j.${field}_updated_by IS NULL OR j.${field}_updated_by = '')`,
      [brand, marketplace, isNewInt, startDate, endDate]
    )).rows[0]
    const autoSkip = autoSkipRow ? autoSkipRow.c : 0

    const coverageDenom = manual + autoSkip
    const coverageRate = coverageDenom > 0 ? Math.round((manual / coverageDenom) * 1000) / 10 : null

    const pendingRow = (await runner.query(
      `SELECT COUNT(*) AS c ${FROM}
       WHERE ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
         AND j.is_new = $3
         AND j.journey_status = 'Active'
         AND j.${field}_status NOT IN ('Done','Skip','Responded')`,
      [brand, marketplace, isNewInt]
    )).rows[0]
    const pending = pendingRow ? pendingRow.c : 0

    const { rows: agents } = await runner.query(
      `SELECT j.${field}_updated_by AS agent, COUNT(*) AS count
       ${FROM}
       WHERE ($1 = 'All' OR c.brand = $1)
         AND ($2 = 'All' OR c.marketplace = $2)
         AND j.is_new = $3
         AND ${dateCond}
         AND j.${field}_updated_by IS NOT NULL AND j.${field}_updated_by != ''
       GROUP BY j.${field}_updated_by
       ORDER BY count DESC`,
      [brand, marketplace, isNewInt, startDate, endDate]
    )

    cpStats[`cp${cp}`] = { ...byStatus, pending, manual, autoSkip, coverageRate, agents }
  }

  return cpStats
}

async function getJourneySectionData(runner, isNew, baseParams) {
  const { startDate, endDate, brand, marketplace } = baseParams
  const FROM = `FROM onboarding_journey j JOIN customers c ON c.id = j.customer_id`
  const isNewInt = isNew ? 1 : 0

  const activeRow = (await runner.query(
    `SELECT COUNT(*) AS total ${FROM}
     WHERE ($1 = 'All' OR c.brand = $1)
       AND ($2 = 'All' OR c.marketplace = $2)
       AND j.is_new = $3
       AND j.journey_status = 'Active'`,
    [brand, marketplace, isNewInt]
  )).rows[0]
  const totalActive = activeRow ? activeRow.total : 0

  const gradRow = (await runner.query(
    `SELECT COUNT(*) AS total ${FROM}
     WHERE ($1 = 'All' OR c.brand = $1)
       AND ($2 = 'All' OR c.marketplace = $2)
       AND j.is_new = $3
       AND j.journey_status = 'Graduated'
       AND j.graduated_at IS NOT NULL AND j.graduated_at != ''
       AND ${localDateSql('j.graduated_at')} BETWEEN $4 AND $5`,
    [brand, marketplace, isNewInt, startDate, endDate]
  )).rows[0]
  const graduatedInPeriod = gradRow ? gradRow.total : 0

  const cp = await getJourneyCpStats(runner, isNew, baseParams)

  return { totalActive, graduatedInPeriod, cp }
}

async function getFollowUpSectionData(runner, { startDate, endDate, brand, marketplace }) {
  const dateCond = `c.followup_updated_at IS NOT NULL AND c.followup_updated_at != '' AND ${localDateSql('c.followup_updated_at')} BETWEEN $3 AND $4`

  const { rows: statusRows } = await runner.query(
    `SELECT COALESCE(NULLIF(followup_status, ''), 'Belum Di Follow Up') AS status, COUNT(*) AS count
     FROM customers c
     WHERE ($1 = 'All' OR c.brand = $1)
       AND ($2 = 'All' OR c.marketplace = $2)
       AND ${dateCond}
     GROUP BY status`,
    [brand, marketplace, startDate, endDate]
  )

  const { rows: agents } = await runner.query(
    `SELECT followup_updated_by AS agent, COUNT(*) AS count
     FROM customers c
     WHERE ($1 = 'All' OR c.brand = $1)
       AND ($2 = 'All' OR c.marketplace = $2)
       AND ${dateCond}
       AND followup_updated_by IS NOT NULL AND followup_updated_by != ''
     GROUP BY followup_updated_by
     ORDER BY count DESC`,
    [brand, marketplace, startDate, endDate]
  )

  const belumRow = (await runner.query(
    `SELECT COUNT(*) AS c FROM customers c
     WHERE ($1 = 'All' OR c.brand = $1)
       AND ($2 = 'All' OR c.marketplace = $2)
       AND (followup_status IS NULL OR followup_status = '' OR followup_status = 'Belum Di Follow Up')`,
    [brand, marketplace]
  )).rows[0]
  const belumTotal = belumRow ? belumRow.c : 0

  const touchedRow = (await runner.query(
    `SELECT COUNT(*) AS c FROM customers c
     WHERE ($1 = 'All' OR c.brand = $1)
       AND ($2 = 'All' OR c.marketplace = $2)
       AND ${dateCond}`,
    [brand, marketplace, startDate, endDate]
  )).rows[0]
  const touchedInPeriod = touchedRow ? touchedRow.c : 0

  return { statusRows, agents, belumTotal, touchedInPeriod }
}

async function getOnboardingReportData(dbOrOpts, maybeOpts) {
  const runner = isRunner(dbOrOpts) ? dbOrOpts : getPool()
  const { startDate, endDate, brand, marketplace } = (isRunner(dbOrOpts) ? maybeOpts : dbOrOpts) || {}

  const normalizedBrand = (!brand || brand === 'All' || brand === 'Semua Brand') ? 'All' : brand
  const normalizedMarketplace = (!marketplace || marketplace === 'All' || marketplace === 'Semua Marketplace') ? 'All' : marketplace

  const start = startDate ? new Date(startDate).toISOString().slice(0, 10) : null
  const end = endDate ? new Date(endDate).toISOString().slice(0, 10) : null
  if (!start || !end) {
    const empty = { totalActive: 0, graduatedInPeriod: 0, cp: {} }
    return {
      onboarding: empty,
      repeatBuyer: empty,
      followUp: { statusRows: [], agents: [], belumTotal: 0, touchedInPeriod: 0 },
    }
  }

  const baseParams = { startDate: start, endDate: end, brand: normalizedBrand, marketplace: normalizedMarketplace }

  const onboarding = await getJourneySectionData(runner, true, baseParams)
  const repeatBuyer = await getJourneySectionData(runner, false, baseParams)
  const followUp = await getFollowUpSectionData(runner, baseParams)

  return { onboarding, repeatBuyer, followUp }
}

module.exports = { getOnboardingReportData }
