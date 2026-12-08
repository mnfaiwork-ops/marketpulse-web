// Aritmetika CLTV untuk renderer (ESM). Cermin dari db/cltvMath.js (CommonJS,
// yang diuji). test/cltvMath.test.js menjaga keduanya tetap sama.

export function summarizeTrend(rows) {
  const mature = rows.filter(r => r.cltv_12m != null && r.freq_12m != null && r.aov_12m != null)
  const last = mature[mature.length - 1]
  const prev = mature.slice(-4, -1)
  const repeat = rows.filter(r => r.repeat_3m != null)
  const lastRepeat = repeat[repeat.length - 1]
  return {
    latest12m: last ? { month: last.month, cltv: last.cltv_12m, freq: last.freq_12m, aov: last.aov_12m } : null,
    prev12mAvg: prev.length > 0 ? prev.reduce((s, r) => s + r.cltv_12m, 0) / prev.length : null,
    latestRepeat3m: lastRepeat ? { month: lastRepeat.month, rate: lastRepeat.repeat_3m } : null,
  }
}

export function poolMonths(rows) {
  let customers = 0, purchases = 0, value = 0
  for (const r of rows) {
    if (r.cltv_12m == null || r.freq_12m == null || r.aov_12m == null) continue
    customers += r.customers
    const p = r.freq_12m * r.customers
    purchases += p
    value += r.aov_12m * p
  }
  if (customers === 0 || purchases === 0) return null
  return { customers, freq: purchases / customers, aov: value / purchases, cltv: value / customers }
}

export function decomposeCltvChange(base, recent) {
  const fromFrequency = (recent.freq - base.freq) * base.aov
  const fromAov = (recent.aov - base.aov) * recent.freq
  return { total: recent.freq * recent.aov - base.freq * base.aov, fromFrequency, fromAov }
}

const MIN_GAP_DAYS = 7

export function simulateCltv(inp, change) {
  const baseline = (1 - inp.p2) * inp.v1 + inp.p2 * inp.v2
  const p2 = Math.min(1, Math.max(0, inp.p2 + change.repeatPts / 100))
  const newGap = Math.max(MIN_GAP_DAYS, inp.gapDays - change.gapDaysShorter)
  const factor = inp.gapDays > 0 ? inp.gapDays / newGap : 1
  const v2 = inp.v2 + inp.repeatAov * Math.max(0, inp.repeatPurchases - 1) * (factor - 1)
  const projected = (1 - p2) * inp.v1 + p2 * v2
  return { baseline, projected, delta: projected - baseline }
}

export const MIN_GROUP_N = 30

export function rankQualityGroups(rows) {
  return rows
    .map(r => ({ ...r, small: r.customers < MIN_GROUP_N }))
    .sort((a, b) => {
      if (a.small !== b.small) return a.small ? 1 : -1
      if (a.sort_key != null && b.sort_key != null && a.sort_key !== b.sort_key) return a.sort_key - b.sort_key
      if (a.customers !== b.customers) return b.customers - a.customers
      return String(a.grp).localeCompare(String(b.grp))
    })
}
