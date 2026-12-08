// Pure RFM calculation — no DB dependency. Used by db/rfm.js (main) and renderer for display.

// ── Quintile scoring ────────────────────────────────────────────────────────

/**
 * Builds a Map<value, score 1-5> from an array of raw numeric values.
 * Ties always get the same score. Works on unique values so equal inputs
 * are not penalized by position in the sorted array.
 * @param {number[]} values
 * @param {boolean} reversed  true for Recency (lower days = higher score)
 */
function buildQuintileMap(values, reversed = false) {
  if (values.length === 0) return new Map()

  const unique = [...new Set(values)].sort((a, b) => a - b)
  const n = unique.length
  const map = new Map()

  unique.forEach((v, i) => {
    // Scale i (0-based rank) to 1-5
    const score = Math.min(Math.ceil(((i + 1) / n) * 5), 5)
    map.set(v, reversed ? 6 - score : score)
  })

  return map
}

// ── Segment classification ──────────────────────────────────────────────────

// Applied in order — first match wins.
function classifySegment(r, f, m) {
  if (r >= 4 && f >= 4 && m >= 4) return 'Loyal'
  if (f >= 3 && r >= 3)           return 'Active'
  if (f >= 2 && r >= 3)           return 'Developing'
  if (f <= 1 && r >= 3)           return 'New'
  return 'At-risk'
}

// ── Batch score computation ─────────────────────────────────────────────────

/**
 * @param {{ customer_id: number, recency_days: number, frequency: number, monetary: number }[]} customers
 * @returns {{ customer_id, recency, frequency, monetary, segment }[]}
 */
function computeRfmScores(customers) {
  if (customers.length === 0) return []

  const rMap = buildQuintileMap(customers.map(c => c.recency_days), true)
  const mMap = buildQuintileMap(customers.map(c => c.monetary))

  return customers.map(c => {
    const r = rMap.get(c.recency_days) ?? 1
    // Frequency uses the raw order count (capped at 5), not a population
    // quintile: classifySegment's f thresholds have absolute meaning ("1
    // order" always means first-time buyer) regardless of how many other
    // customers share that count. Quintile-scoring it broke New/Developing
    // entirely on any dataset where most customers share one low frequency
    // value (e.g. a fresh import with few repeat buyers yet) — with only
    // 2 distinct frequency values in the population, frequency=1 could
    // quantile-score as high as 3, which alone satisfies Active's f>=3.
    const f = Math.min(c.frequency, 5)
    const m = mMap.get(c.monetary) ?? 1
    return {
      customer_id: c.customer_id,
      recency:     r,
      frequency:   f,
      monetary:    m,
      segment:     classifySegment(r, f, m),
    }
  })
}

// ── Segment metadata (used in renderer for colors / labels) ────────────────

const SEGMENT_META = {
  Loyal:      { fg: '#0D9373', bg: '#E6F4EF' },
  Active:     { fg: '#1D4ED8', bg: '#DBEAFE' },
  Developing: { fg: '#4338CA', bg: '#E0E7FF' },
  New:        { fg: '#047857', bg: '#D1FAE5' },
  'At-risk':  { fg: '#C2410C', bg: '#FFEDD5' },
}

const SEGMENT_ORDER = ['Loyal', 'Active', 'Developing', 'New', 'At-risk']

module.exports = { buildQuintileMap, classifySegment, computeRfmScores, SEGMENT_META, SEGMENT_ORDER }
