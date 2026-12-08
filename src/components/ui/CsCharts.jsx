import React from 'react'
import {
  ResponsiveContainer, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip,
  ScatterChart, Scatter, ReferenceLine, LabelList,
} from 'recharts'
import { MP } from './index.jsx'

const TOOLTIP_STYLE = {
  fontSize: 12, borderRadius: 8, border: '1px solid ' + MP.border, fontFamily: MP.sans,
}

// A number sitting beside a coloured mark wears ink, never the series colour —
// the mark already carries identity.
const VALUE_LABEL = { fontSize: 11, fill: MP.textPrimary, fontFamily: MP.mono }

/** Ranked magnitude: one bar per operator, sorted, directly labelled. */
export function HBarChart({ data, valueFormatter = (v) => v, height = 200 }) {
  const rows = [...data].sort((a, b) => b.value - a.value)
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 56, bottom: 4, left: 8 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} tickFormatter={valueFormatter} />
        <YAxis type="category" dataKey="label" width={96} tick={{ fontSize: 11.5, fill: MP.textPrimary, fontFamily: MP.sans }} axisLine={false} tickLine={false} />
        <Tooltip formatter={(v) => valueFormatter(v)} contentStyle={TOOLTIP_STYLE} labelStyle={{ fontWeight: 600 }} cursor={{ fill: MP.mainBg }} />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={18} isAnimationActive={false}>
          {rows.map((d, i) => <Cell key={i} fill={d.color} />)}
          <LabelList dataKey="value" position="right" formatter={valueFormatter} style={VALUE_LABEL} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/**
 * Composition, normalised to 100% per row, so operators with very different
 * volumes are still comparable on mix. The 2px surface gap between segments is
 * the secondary encoding that keeps adjacent fills separable.
 *
 * This component takes its segment colours from the data and deliberately
 * draws no legend of its own — the caller MUST render one beside it (the
 * screen's own legend helper, so segment labels wear ink tokens rather than
 * the series colour). Drop this in without that legend and the colours have
 * no key; nothing here will warn you.
 */
export function CompositionBar({ data, height = 180 }) {
  const keys = data.length ? data[0].segments.map(s => s.key) : []
  const colorOf = {}
  if (data.length) for (const s of data[0].segments) colorOf[s.key] = s.color

  const rows = data.map(row => {
    const total = row.segments.reduce((sum, s) => sum + s.value, 0)
    const out = { label: row.label, __total: total }
    for (const s of row.segments) {
      out[s.key] = total > 0 ? (s.value / total) * 100 : 0
      out['raw_' + s.key] = s.value
    }
    return out
  })

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={rows} layout="vertical" stackOffset="expand" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
        <XAxis type="number" domain={[0, 1]} tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="label" width={96} tick={{ fontSize: 11.5, fill: MP.textPrimary, fontFamily: MP.sans }} axisLine={false} tickLine={false} />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          labelStyle={{ fontWeight: 600 }}
          formatter={(v, key, entry) => [`${v.toFixed(1)}% (${entry.payload['raw_' + key].toLocaleString('id-ID')})`, key]}
        />
        {keys.map(k => (
          <Bar key={k} dataKey={k} stackId="mix" fill={colorOf[k]} isAnimationActive={false}
               stroke={MP.surface} strokeWidth={2} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Two measures against each other, one dot per operator, each dot labelled. */
export function CsScatter({ points, xLabel, yLabel, xFormatter = (v) => v, yFormatter = (v) => v, height = 260 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ScatterChart margin={{ top: 12, right: 24, bottom: 28, left: 8 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" />
        <XAxis type="number" dataKey="x" name={xLabel} tickFormatter={xFormatter}
               tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false}
               label={{ value: xLabel, position: 'insideBottom', offset: -14, fontSize: 11, fill: MP.textMuted }} />
        <YAxis type="number" dataKey="y" name={yLabel} tickFormatter={yFormatter}
               tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false}
               label={{ value: yLabel, angle: -90, position: 'insideLeft', fontSize: 11, fill: MP.textMuted }} />
        <Tooltip
          contentStyle={TOOLTIP_STYLE}
          cursor={{ strokeDasharray: '3 3' }}
          formatter={(v, key) => (key === 'x' ? xFormatter(v) : yFormatter(v))}
          labelFormatter={() => ''}
          content={({ payload }) => {
            if (!payload || !payload.length) return null
            const p = payload[0].payload
            return (
              <div style={{ ...TOOLTIP_STYLE, background: MP.surface, padding: '7px 9px' }}>
                <div style={{ fontWeight: 600, color: MP.textPrimary }}>{p.label}</div>
                <div style={{ color: MP.textMuted }}>{xLabel}: {xFormatter(p.x)}</div>
                <div style={{ color: MP.textMuted }}>{yLabel}: {yFormatter(p.y)}</div>
              </div>
            )
          }}
        />
        <Scatter data={points} isAnimationActive={false}>
          {points.map((p, i) => <Cell key={i} fill={p.color} />)}
          <LabelList dataKey="label" position="top" style={{ fontSize: 11, fill: MP.textPrimary, fontFamily: MP.sans }} />
        </Scatter>
      </ScatterChart>
    </ResponsiveContainer>
  )
}

/** One value per operator against a fixed threshold line. */
export function StripThreshold({ data, threshold, thresholdLabel, valueFormatter = (v) => v, height = 170 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 64, bottom: 4, left: 8 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} tickFormatter={valueFormatter} />
        <YAxis type="category" dataKey="label" width={96} tick={{ fontSize: 11.5, fill: MP.textPrimary, fontFamily: MP.sans }} axisLine={false} tickLine={false} />
        <Tooltip formatter={(v) => valueFormatter(v)} contentStyle={TOOLTIP_STYLE} labelStyle={{ fontWeight: 600 }} cursor={{ fill: MP.mainBg }} />
        <ReferenceLine x={threshold} stroke="#B91C1C" strokeDasharray="4 3"
                       label={{ value: thresholdLabel, position: 'top', fontSize: 10.5, fill: '#B91C1C' }} />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false}>
          {data.map((d, i) => <Cell key={i} fill={d.color} />)}
          <LabelList dataKey="value" position="right" formatter={valueFormatter} style={VALUE_LABEL} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/**
 * Contacts per operator per hour. A heatmap rather than a set of lines: the
 * question is where the work sits in the day, and a sequential ramp answers
 * that at a glance where nine overlapping lines would not.
 *
 * One hue, light to dark — never a rainbow. The scale is shared across
 * operators so two rows are directly comparable.
 *
 * The columns cover the working day, widened to include any hour the data
 * actually holds. A fixed 07–18 window would drop a 05:00 or 21:00 contact
 * silently, and a row that does not sum to the volume chart's total is worse
 * than a wider table.
 */
export function HourHeatmap({ rows, nameOf = {}, coreHours = Array.from({ length: 12 }, (_, i) => i + 7) }) {
  const agents = [...new Set(rows.map(r => r.agent))].sort((a, b) => a.localeCompare(b))
  const max = rows.reduce((m, r) => Math.max(m, r.count), 0)
  const at = {}
  for (const r of rows) at[`${r.agent}|${r.hour}`] = r.count

  const lo = rows.reduce((m, r) => Math.min(m, r.hour), coreHours[0])
  const hi = rows.reduce((m, r) => Math.max(m, r.hour), coreHours[coreHours.length - 1])
  const hours = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)

  // MP.accent stepped toward the surface: five steps, light to dark.
  const RAMP = ['#F1F8F5', '#D3EAE1', '#A5D5C6', '#5FB69B', '#0D9373']
  const stepFor = (v) => {
    if (!v) return -1
    const ratio = max > 0 ? v / max : 0
    return Math.min(RAMP.length - 1, Math.floor(ratio * RAMP.length))
  }

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 2, fontFamily: MP.sans }}>
        <thead>
          <tr>
            <th />
            {hours.map(h => (
              <th key={h} style={{ fontSize: 10, fontWeight: 400, color: MP.textMuted, padding: '0 0 4px' }}>
                {String(h).padStart(2, '0')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {agents.map(agent => (
            <tr key={agent}>
              <td style={{ fontSize: 11.5, color: MP.textPrimary, paddingRight: 10, whiteSpace: 'nowrap' }}>
                {nameOf[agent] || agent}
              </td>
              {hours.map(h => {
                const v = at[`${agent}|${h}`] || 0
                const step = stepFor(v)
                const bg = step >= 0 ? RAMP[step] : null
                return (
                  <td key={h}
                      title={`${nameOf[agent] || agent} · ${String(h).padStart(2, '0')}:00 — ${v.toLocaleString('id-ID')} kontak`}
                      style={{
                        width: 26, height: 22, borderRadius: 3,
                        background: bg || MP.mainBg,
                        border: bg ? 'none' : '1px solid ' + MP.border,
                        textAlign: 'center', fontSize: 10,
                        // The darkest two steps need light text to stay legible.
                        color: step >= 3 ? '#FFFFFF' : MP.textMuted,
                        fontFamily: MP.mono,
                      }}>
                    {v || ''}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
