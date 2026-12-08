import React from 'react'
import { ResponsiveContainer, ComposedChart, Bar, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts'
import { MP } from './index.jsx'

// Units per day with the forecast appended. Actual and forecast share one
// hue because they are one measure; the forecast is told apart by its pale
// fill and dashed outline, and named in the legend and tooltip, never by
// colour alone. The shaded band is the forecast's likely range.
const ACTUAL = MP.accent
const FORECAST_FILL = MP.accentSoftBg
const MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']

const shortDate = iso => {
  const [, m, d] = iso.split('-')
  return `${parseInt(d, 10)} ${MONTHS[parseInt(m, 10) - 1]}`
}
const num = v => (v == null ? '—' : Math.round(v).toLocaleString('id-ID'))

function UnitsTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null
  const d = payload[0].payload
  return (
    <div style={{ background: '#fff', border: '1px solid ' + MP.border, borderRadius: 8, padding: '8px 10px', fontSize: 12, fontFamily: MP.sans, color: MP.textPrimary }}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{shortDate(d.date)}</div>
      {d.forecast != null ? (
        <>
          <div>Forecast: <b>{num(d.forecast)}</b> unit</div>
          <div style={{ color: MP.textMuted }}>Kisaran {num(d.range[0])}–{num(d.range[1])}</div>
        </>
      ) : d.units == null ? (
        <div style={{ color: MP.textMuted }}>Belum ada data upload</div>
      ) : (
        <>
          <div><b>{num(d.units)}</b> unit</div>
          <div style={{ color: MP.textMuted }}>{num(d.orders)} order</div>
        </>
      )}
    </div>
  )
}

// Recharts draws the forecast key from its fill alone, which is nearly white;
// this key repeats the dashed outline so the swatch matches the bars.
function UnitsLegend() {
  const item = (swatch, label) => (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{swatch}{label}</span>
  )
  const box = style => <span style={{ width: 12, height: 12, borderRadius: 3, display: 'inline-block', boxSizing: 'border-box', ...style }} />
  return (
    <div style={{ display: 'flex', justifyContent: 'center', gap: 16, fontSize: 11.5, fontFamily: MP.sans, color: MP.textMuted, paddingTop: 6 }}>
      {item(box({ background: ACTUAL }), 'Unit keluar')}
      {item(box({ background: FORECAST_FILL, border: '1px dashed ' + ACTUAL }), 'Forecast')}
      {item(box({ background: 'rgba(13,147,115,0.12)' }), 'Kisaran forecast')}
    </div>
  )
}

export function UnitsForecastChart({ days, forecast, height = 260 }) {
  // Forecast days that fall inside the range on screen (after the last
  // upload) sit on their own dates; only the ones past its end are appended.
  const byDate = new Map(days.map(d => [d.date, { date: d.date, units: d.units, orders: d.orders }]))
  for (const f of forecast ? forecast.days : []) {
    const row = byDate.get(f.date) || { date: f.date }
    byDate.set(f.date, { ...row, units: null, forecast: f.units, range: [f.low, f.high] })
  }
  const data = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
  const tick = { fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap={2}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="date" tickFormatter={shortDate} tick={tick} axisLine={{ stroke: MP.border }} tickLine={false} minTickGap={24} />
        <YAxis tick={tick} axisLine={false} tickLine={false} width={44} allowDecimals={false} />
        <Tooltip content={<UnitsTooltip />} cursor={{ fill: 'rgba(15,23,42,0.04)' }} />
        <Legend content={<UnitsLegend />} />
        <Area dataKey="range" name="Kisaran forecast" stroke="none" fill={ACTUAL} fillOpacity={0.1} isAnimationActive={false} legendType="square" />
        <Bar dataKey="units" name="Unit keluar" stackId="u" fill={ACTUAL} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
        <Bar dataKey="forecast" name="Forecast" stackId="u" fill={FORECAST_FILL} stroke={ACTUAL} strokeDasharray="3 2" strokeWidth={1}
          radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
