// ESM, and the extension is load-bearing: the Voucher screen imports this, and
// Vite serves files under src/ untransformed, so a CommonJS module here would
// render that screen blank in dev. The test and the measurement script are
// CommonJS and reach it through a dynamic import().
//
// Two different reasons the newest days in a chart look bad. They are not the
// same problem and they are not fixed the same way, so they are two constants.
//
// 1. REPORTING_LAG_DAYS — the marketplace has not published the figures yet.
//    TikTok Shop exposes data only up to H-2; Shopee is same-day. Nothing can
//    be done about it, so those days are drawn as "belum ada data" rather than
//    as a zero, which would read as an operator who stopped working.
//
// 2. MATURATION_DAYS — the figures exist but are still growing. A voucher
//    claimed on the 15th can still produce an order on the 20th, so a
//    redemption ratio read too early understates the operator. Measured by
//    scripts/measure-maturation.js, not assumed.
export const REPORTING_LAG_DAYS = {
  'TikTok Shop': 2,
  Shopee: 0,
}

// An unknown marketplace gets the cautious value rather than 0: drawing a day
// as complete when it is not is the more misleading of the two errors.
export const CAUTIOUS_REPORTING_LAG = 2

export const MATURATION_DAYS = 7

/**
 * @param {string} marketplace a marketplace name, or 'All' for a combined view
 * @returns {number} days to back off before a day is fully published
 */
export function reportingLagFor(marketplace) {
  if (!marketplace || marketplace === 'All' || marketplace === 'Semua Marketplace') {
    // A combined series is only as complete as its slowest source: the last
    // two days hold Shopee rows and no TikTok rows, which is not a whole day.
    return Math.max(...Object.values(REPORTING_LAG_DAYS))
  }
  const lag = REPORTING_LAG_DAYS[marketplace]
  return lag === undefined ? CAUTIOUS_REPORTING_LAG : lag
}

// UTC throughout: these are calendar dates, never instants, and shifting them
// through a local-time Date would move a day across a DST or timezone edge.
function shiftDays(date, days) {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The newest date this marketplace has actually published. */
export function lastCompleteDate(today, marketplace) {
  return shiftDays(today, -reportingLagFor(marketplace))
}

/**
 * Which of the three zones a date falls in.
 *
 * 'missing'  — the marketplace has not published it
 * 'immature' — published, but still collecting orders
 * 'mature'   — safe to read as final
 */
export function zoneFor(date, today, marketplace) {
  const lastComplete = lastCompleteDate(today, marketplace)
  if (date > lastComplete) return 'missing'
  if (date > shiftDays(lastComplete, -(MATURATION_DAYS - 1))) return 'immature'
  return 'mature'
}
