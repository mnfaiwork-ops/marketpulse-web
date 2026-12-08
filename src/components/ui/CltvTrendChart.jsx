import React from 'react'
import { MP } from './index.jsx'

// Grafik CLTV per bulan order pertama. Bar sederhana: tiap cohort satu batang
// (nilai CLTV 12 bulan), bulan yang belum matang digambar pudar. Port dari
// CltvTrendChart FT Lead, gaya disesuaikan ke SVG ringan ala MarketPulse.
export default function CltvTrendChart({ rows, height = 180 }) {
  const data = rows.filter(r => r.cltv_12m != null)
  if (!rows || rows.length === 0) {
    return <div style={{ fontSize: 12, color: MP.textMuted, padding: '24px 0', textAlign: 'center' }}>Belum ada data.</div>
  }
  const max = Math.max(...rows.map(r => r.cltv_12m || 0), 1)
  const w = Math.max(460, rows.length * 26)
  const barW = Math.max(6, Math.floor((w - 40) / rows.length) - 6)
  const chartH = height - 40

  return (
    <div style={{ overflowX: 'auto' }}>
      <svg width={w} height={height} style={{ display: 'block' }}>
        {/* baseline */}
        <line x1={30} y1={chartH} x2={w - 10} y2={chartH} stroke={MP.border} strokeWidth={1} />
        {rows.map((r, i) => {
          const x = 30 + i * ((w - 40) / rows.length)
          const v = r.cltv_12m
          const mature = v != null
          const h = mature ? Math.max(1, (v / max) * (chartH - 12)) : 4
          const y = chartH - h
          return (
            <g key={r.month}>
              <rect
                x={x} y={y} width={barW} height={h} rx={2}
                fill={mature ? MP.accent : '#E5E7EB'}
                opacity={mature ? 0.85 : 0.6}
              >
                <title>{r.month}: {mature ? 'Rp ' + Math.round(v).toLocaleString('id-ID') : 'belum matang'}</title>
              </rect>
              {i % Math.ceil(rows.length / 12) === 0 && (
                <text x={x + barW / 2} y={height - 6} textAnchor="middle" fontSize={9} fill={MP.textSubtle} fontFamily={MP.sans}>
                  {r.month.slice(2)}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      <div style={{ fontSize: 11, color: MP.textMuted, marginTop: 4 }}>
        Bulan yang belum genap 12 bulan digambar pudar. Nilai tertinggi: Rp {Math.round(max).toLocaleString('id-ID')}.
      </div>
    </div>
  )
}
