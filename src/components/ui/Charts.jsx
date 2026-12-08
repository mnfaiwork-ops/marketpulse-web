import React from 'react'
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, BarChart, Bar, Cell, ReferenceLine } from 'recharts'
import { MP, idr, idrShort } from './index.jsx'

export function RevenueTrendChart({ data, xKey, series, height = 240 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={{ stroke: MP.border }} tickLine={false} />
        <YAxis tickFormatter={idrShort} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} width={64} />
        <Tooltip formatter={(v) => idr(v)} contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid ' + MP.border, fontFamily: MP.sans }} labelStyle={{ fontWeight: 600 }} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11.5, fontFamily: MP.sans }} />}
        {series.map(s => (
          <Line key={s.dataKey} type="monotone" dataKey={s.dataKey} name={s.name} stroke={s.color} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  )
}

export function DeltaBarChart({ data, xKey, dataKey, height = 160 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={{ stroke: MP.border }} tickLine={false} />
        <YAxis tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} width={36} />
        <ReferenceLine y={0} stroke={MP.border} />
        <Tooltip
          formatter={(v) => (v === null || v === undefined ? '—' : (v >= 0 ? '+' : '') + v)}
          contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid ' + MP.border, fontFamily: MP.sans }}
          labelStyle={{ fontWeight: 600 }}
        />
        <Bar dataKey={dataKey} radius={[3, 3, 3, 3]}>
          {data.map((d, i) => (
            <Cell key={i} fill={d[dataKey] === null || d[dataKey] === undefined ? '#E5E7EB' : (d[dataKey] >= 0 ? MP.accent : '#DC2626')} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

// Two months on one day-of-month axis. Both lines are full weight — the
// previous month is a comparison, not a faint backdrop — and the dash carries
// the "this is the reference" reading so identity never rests on hue alone.
//
// The teal/blue pair is validated, not chosen by eye: greens against a muted
// grey failed the CVD and contrast checks (a grey dark enough to read at 3:1
// landed at ΔE 12.5 against the accent, below the normal-vision floor).
const CURRENT_COLOR = MP.accent          // #0D9373
const PREVIOUS_COLOR = MP.seg.Active.fg  // #1D4ED8 — ΔE 27.3 normal, 24.4 deutan

export function MonthCompareChart({
  data,
  height = 240,
  valueFormatter = (v) => v,
  currentLabel = 'Bulan ini',
  previousLabel = 'Bulan lalu',
  dayLabel = (d) => `Tanggal ${d}`,
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="day" tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={{ stroke: MP.border }} tickLine={false} />
        <YAxis tickFormatter={valueFormatter} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} width={64} />
        <Tooltip
          formatter={(v) => (v === null || v === undefined ? '—' : valueFormatter(v))}
          labelFormatter={dayLabel}
          cursor={{ stroke: MP.borderStrong, strokeWidth: 1 }}
          contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid ' + MP.border, fontFamily: MP.sans }}
          labelStyle={{ fontWeight: 600 }}
        />
        <Legend wrapperStyle={{ fontSize: 11.5, fontFamily: MP.sans }} />
        {/* linear, not monotone: these are discrete daily figures. A spline
            draws values between two days that were never recorded, and it
            turns a two-day gap into a smooth valley instead of the sharp
            drop it actually is. */}
        <Line type="linear" dataKey="previous" name={previousLabel} stroke={PREVIOUS_COLOR} strokeWidth={2} strokeDasharray="5 3" dot={false} activeDot={{ r: 4 }} connectNulls={false} />
        <Line type="linear" dataKey="current"  name={currentLabel}  stroke={CURRENT_COLOR}  strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}
