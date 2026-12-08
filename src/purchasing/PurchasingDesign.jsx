import React from 'react'
import { ResponsiveContainer, BarChart, LineChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Cell, ReferenceLine } from 'recharts'
import { MP, idrShort } from '../components/ui/index.jsx'
import { purchasingBrandColor } from './chartData.mjs'

// Icons use the same 16px grid, 1.4 stroke and currentColor as the CRM sidebar.
const svg = (d, s = 15) => (
  <svg width={s} height={s} viewBox="0 0 16 16" fill="none" aria-hidden="true">{d}</svg>
)
const stroke = { stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }

export const PURCHASING_ICONS = {
  ringkasan: svg(<>
    <rect x="2" y="2" width="5.5" height="5.5" rx="1.2" {...stroke} />
    <rect x="8.5" y="2" width="5.5" height="5.5" rx="1.2" {...stroke} />
    <rect x="2" y="8.5" width="5.5" height="5.5" rx="1.2" {...stroke} />
    <rect x="8.5" y="8.5" width="5.5" height="5.5" rx="1.2" {...stroke} />
  </>),
  'analisis-produk': svg(<>
    <rect x="2" y="9" width="3" height="5" rx="1" {...stroke} />
    <rect x="6.5" y="6" width="3" height="8" rx="1" {...stroke} />
    <rect x="11" y="3" width="3" height="11" rx="1" {...stroke} />
  </>),
  'fast-moving': svg(<path d="M2 11l4-4 3 3 5-6M10.5 4H14v3.5" {...stroke} />),
  'slow-moving': svg(<>
    <path d="M2 5l4 4 3-3 5 6M10.5 12H14V8.5" {...stroke} />
  </>),
  pergerakan: svg(<>
    <path d="M2 13h12" {...stroke} />
    <path d="M3 10l3-3 3 2 4-5" {...stroke} />
  </>),
  'performa-sku': svg(<>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" {...stroke} />
    <path d="M6 2.5v11" {...stroke} />
  </>),
  'forecast-brand': svg(<>
    <path d="M2 12V4M6 12V7M10 12V5" {...stroke} />
    <path d="M2 13.5h12M11 2.5l2.5 2.5-2.5 2.5" {...stroke} strokeDasharray="2 2" />
  </>),
  'forecast-sku': svg(<>
    <path d="M2 12l3-4 3 2 3-5" {...stroke} />
    <path d="M10 5h4v4" {...stroke} strokeDasharray="2 2" />
  </>),
  'spike-alert': svg(<>
    <path d="M8 2.5l6 10.5H2L8 2.5z" {...stroke} />
    <path d="M8 6.5v3M8 11.3v.2" {...stroke} />
  </>),
  stok: svg(<>
    <path d="M2.5 5.5L8 2.5l5.5 3v5L8 13.5l-5.5-3v-5z" {...stroke} />
    <path d="M2.5 5.5L8 8.5l5.5-3M8 8.5v5" {...stroke} />
  </>),
  import: svg(<path d="M8 10V3M8 3l-2.5 2.5M8 3l2.5 2.5M3 12v1.5A1.5 1.5 0 0 0 4.5 15h7a1.5 1.5 0 0 0 1.5-1.5V12" {...stroke} />),
}

// Purchasing brand colours (Amura green, Reglow yellow) live in chartData.mjs,
// separate from the CRM palette, so CRM charts are unchanged.
export const brandColor = purchasingBrandColor

export const MOVEMENT_TONE = { fast: 'teal', medium: 'blue', slow: 'amber', dead: 'red' }
export const SPIKE_COLOR = { up: MP.accent, down: '#B91C1C' }

const axisTick = { fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }
const tooltipStyle = { fontSize: 12, borderRadius: 8, border: '1px solid ' + MP.border, fontFamily: MP.sans }

// colorKey: when set, each bar takes the colour of its brand (brandColor), so
// one-series charts still tell brands apart. Otherwise the series colour is used.
export function BrandBarChart({ data, xKey, series, height = 240, money = false, colorKey }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey={xKey} tick={axisTick} axisLine={{ stroke: MP.border }} tickLine={false} />
        <YAxis tick={axisTick} axisLine={false} tickLine={false} width={money ? 64 : 48}
          tickFormatter={money ? idrShort : v => Number(v).toLocaleString('id-ID')} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ fontWeight: 600 }}
          formatter={v => (money ? idrShort(v) : Number(v).toLocaleString('id-ID'))} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11.5, fontFamily: MP.sans }} />}
        {series.map(s => (
          <Bar key={s.dataKey} dataKey={s.dataKey} name={s.name} fill={s.color} radius={[3, 3, 0, 0]}>
            {colorKey && data.map((d, i) => (
              <Cell key={i} fill={brandColor(d[colorKey], i)} />
            ))}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}

export function BrandLineChart({ data, xKey, series, height = 260 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey={xKey} tick={axisTick} axisLine={{ stroke: MP.border }} tickLine={false} />
        <YAxis tick={axisTick} axisLine={false} tickLine={false} width={48}
          tickFormatter={v => Number(v).toLocaleString('id-ID')} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ fontWeight: 600 }}
          formatter={v => Number(v).toLocaleString('id-ID')} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11.5, fontFamily: MP.sans }} />}
        {series.map(s => (
          <Line key={s.dataKey} type="monotone" dataKey={s.dataKey} name={s.name} stroke={s.color}
            strokeWidth={2} dot={{ r: 2.5 }} activeDot={{ r: 4 }} />
        ))}
      </LineChart>
    </ResponsiveContainer>
  )
}

// Spike ratio per SKU: 1 is normal, bars above it are up, below it are down.
// The line at 1 is the baseline. A SKU with no baseline is drawn at the top
// of the scale and labelled "Baru" in the tooltip.
export function SpikeBarChart({ data, height = 260 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="sku" tick={axisTick} axisLine={{ stroke: MP.border }} tickLine={false} interval={0} angle={-30} textAnchor="end" height={60} />
        <YAxis tick={axisTick} axisLine={false} tickLine={false} width={44}
          tickFormatter={v => Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + 'x'} />
        <ReferenceLine y={1} stroke={MP.textSubtle} strokeDasharray="4 3" />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ fontWeight: 600 }}
          formatter={(v, _n, p) => (p && p.payload && p.payload.isNew ? 'Baru (tanpa data 28 hari sebelumnya)' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + 'x')} />
        <Bar dataKey="ratio" radius={[3, 3, 0, 0]}>
          {data.map(d => (
            <Cell key={d.sku} fill={SPIKE_COLOR[d.direction] || MP.textSubtle} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

// Horizontal top-N SKU bar chart shared by Analisis Produk, Fast/Slow Moving,
// Performa per SKU, and Forecast per SKU. Supports single-series brand colouring
// via `colorKey` or multi-series stacked/grouped bars.
export function HorizontalSkuBarChart({ data, series, height = 260, colorKey, stackId }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 20, bottom: 0, left: 8 }}>
        <CartesianGrid stroke={MP.border} strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={axisTick} axisLine={{ stroke: MP.border }} tickLine={false}
          tickFormatter={v => Number(v).toLocaleString('id-ID')} />
        <YAxis type="category" dataKey="label" width={120}
          tick={{ fontSize: 11, fill: MP.textPrimary, fontFamily: MP.mono }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} labelStyle={{ fontWeight: 600 }}
          formatter={(v, name) => [Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }), name]} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11.5, fontFamily: MP.sans }} />}
        {series.map((s, si) => (
          <Bar key={s.dataKey} dataKey={s.dataKey} name={s.name} fill={s.color}
            stackId={stackId} radius={stackId && si < series.length - 1 ? [0, 0, 0, 0] : [0, 4, 4, 0]}
            maxBarSize={series.length > 1 && !stackId ? 11 : 18} isAnimationActive={false}>
            {colorKey && data.map((d, i) => (
              <Cell key={i} fill={brandColor(d[colorKey], i)} />
            ))}
          </Bar>
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
