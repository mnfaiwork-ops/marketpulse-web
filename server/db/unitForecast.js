// Forecast of units per day, kept simple enough to explain to the team:
//
//   level     average units per day over the last 28 days, with campaign
//             spikes (more than 2.5x the median day, e.g. 9.9 or 10.10)
//             replaced by the median so one sale day does not lift every
//             day after it
//   weekday   how much each day of the week runs above or below the average,
//             from the last 8 weeks
//   forecast  level x weekday factor
//   range     the 20th to 80th percentile of actual/model over the last 28
//             days, applied to the forecast
//
// Campaign days themselves are not predicted; the range says so by staying
// narrow. Fewer than 14 days of history gives no forecast at all.
const LEVEL_DAYS = 28
const WEEKDAY_DAYS = 56
const MIN_DAYS = 14
const SPIKE_FACTOR = 2.5

function median(xs) {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function percentile(xs, p) {
  if (!xs.length) return 1
  const s = [...xs].sort((a, b) => a - b)
  const i = (s.length - 1) * p
  const lo = Math.floor(i)
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)
}

const mean = xs => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const weekday = iso => new Date(iso + 'T00:00:00Z').getUTCDay()

function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

// history: consecutive days [{ date: 'YYYY-MM-DD', units }], oldest first,
// ending on the last day that has data. Returns null when it is too short.
function forecastUnits(history, horizon = 14) {
  const hist = history.slice(-WEEKDAY_DAYS)
  if (hist.length < MIN_DAYS) return null

  const recent = hist.slice(-LEVEL_DAYS)
  const med = median(recent.map(d => d.units))
  const isSpike = d => med > 0 && d.units > SPIKE_FACTOR * med
  const clean = hist.map(d => ({ ...d, units: isSpike(d) ? med : d.units, spike: isSpike(d) }))

  const level = mean(clean.slice(-LEVEL_DAYS).map(d => d.units))
  const overall = mean(clean.map(d => d.units))
  const factor = Array.from({ length: 7 }, (_, wd) => {
    const same = clean.filter(d => weekday(d.date) === wd).map(d => d.units)
    return overall > 0 && same.length ? mean(same) / overall : 1
  })

  const ratios = clean.slice(-LEVEL_DAYS)
    .map(d => ({ fit: level * factor[weekday(d.date)], units: d.units }))
    .filter(r => r.fit > 0)
    .map(r => r.units / r.fit)
  const lowR = Math.min(1, percentile(ratios, 0.2))
  const highR = Math.max(1, percentile(ratios, 0.8))

  const last = hist[hist.length - 1].date
  const days = []
  for (let i = 1; i <= horizon; i++) {
    const date = addDays(last, i)
    const units = level * factor[weekday(date)]
    days.push({ date, units: Math.round(units), low: Math.round(units * lowR), high: Math.round(units * highR) })
  }

  return {
    days,
    level: Math.round(level * 10) / 10,
    spikeDays: clean.filter(d => d.spike).map(d => d.date),
    basedOnDays: hist.length,
  }
}

module.exports = { forecastUnits, addDays }
