// db/purchasingAnalytics.js
//
// Pure functions over the daily unit series that db/products.js getSkuUnits()
// already returns. No database access here, so every rule can be tested on
// hand-made numbers.
//
// Series convention: an array of daily units, oldest first. null means the
// day is not known yet (after the last upload) and is skipped, never read as
// zero.
//
// Rules, all deliberately simple enough to explain to Purchasing:
//   velocity   average units per day over the last 28 known days
//   movement   fast / medium / slow / dead, by velocity rank among SKUs that
//              sold at all. dead = no sales in the last 56 known days
//   spike      last 7 days' average against the 28 days before them. Up at
//              or above SPIKE_UP, down at or below SPIKE_DOWN, only if the
//              SKU moved at least MIN_UNITS in the recent window
//   batch      several SKUs spiking in the same direction at once, so one
//              campaign or one stock-out does not read as a dozen separate
//              problems. Raised when at least BATCH_MIN SKUs, or BATCH_SHARE
//              of active SKUs, move the same way
const SPIKE_UP = 2
const SPIKE_DOWN = 0.5
const MIN_UNITS = 10
const BATCH_MIN = 3
const BATCH_SHARE = 0.1

const known = series => series.filter(x => x !== null && x !== undefined)

function lastKnown(series, n) {
  const k = known(series)
  return k.slice(Math.max(0, k.length - n))
}

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const sum = xs => xs.reduce((a, b) => a + b, 0)

function velocity(series, n = 28) {
  return mean(lastKnown(series, n))
}

function spikeRatio(series) {
  const recent = lastKnown(series, 7)
  const k = known(series)
  const base = k.slice(Math.max(0, k.length - 35), Math.max(0, k.length - 7))
  const recentMean = mean(recent)
  const baseMean = mean(base)
  if (sum(recent) < MIN_UNITS) return { ratio: null, recentUnits: sum(recent) }
  if (baseMean === 0) return { ratio: recentMean > 0 ? Infinity : null, recentUnits: sum(recent) }
  return { ratio: recentMean / baseMean, recentUnits: sum(recent) }
}

// Among SKUs that sold at all: top third fast, bottom third slow, rest medium.
// Dead SKUs are reported separately because they have no velocity to rank.
function classifyMovement(skus) {
  const withVel = skus.map(s => ({ sku: s.sku, dead: sum(lastKnown(s.days, 56)) === 0, v: velocity(s.days) }))
  const live = withVel.filter(x => !x.dead).sort((a, b) => b.v - a.v)
  const third = Math.ceil(live.length / 3)
  const out = new Map()
  live.forEach((x, i) => out.set(x.sku, i < third ? 'fast' : i >= live.length - third ? 'slow' : 'medium'))
  for (const x of withVel) if (x.dead) out.set(x.sku, 'dead')
  return out
}

function flagSpikes(skus) {
  const flags = []
  for (const s of skus) {
    const { ratio, recentUnits } = spikeRatio(s.days)
    if (ratio === null) continue
    if (ratio >= SPIKE_UP) flags.push({ sku: s.sku, direction: 'up', ratio, recentUnits })
    else if (ratio <= SPIKE_DOWN) flags.push({ sku: s.sku, direction: 'down', ratio, recentUnits })
  }
  return flags
}

// Groups the single-SKU flags into one batch alert per direction when the
// same direction shows up across several SKUs at once.
function batchAlerts(flags, activeSkuCount) {
  const threshold = Math.max(BATCH_MIN, Math.ceil(activeSkuCount * BATCH_SHARE))
  const alerts = []
  for (const direction of ['up', 'down']) {
    const hit = flags.filter(f => f.direction === direction)
    if (hit.length >= threshold) alerts.push({ direction, count: hit.length, skus: hit.map(h => h.sku), threshold })
  }
  return alerts
}

// One call that gives the Purchasing screen everything in this module.
function analyse(skus) {
  const movement = classifyMovement(skus)
  const flags = flagSpikes(skus)
  const active = skus.filter(s => movement.get(s.sku) !== 'dead').length
  return {
    rows: skus.map(s => ({
      sku: s.sku,
      productName: s.productName,
      movement: movement.get(s.sku),
      velocity: velocity(s.days),
      spike: flags.find(f => f.sku === s.sku) || null,
    })),
    spikes: flags,
    batchAlerts: batchAlerts(flags, active),
  }
}

module.exports = {
  velocity, spikeRatio, classifyMovement, flagSpikes, batchAlerts, analyse,
  SPIKE_UP, SPIKE_DOWN, MIN_UNITS, BATCH_MIN, BATCH_SHARE,
}
