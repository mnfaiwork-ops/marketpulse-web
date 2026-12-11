import React, { useState, useEffect, useCallback } from 'react'
import { MP, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { UnitsForecastChart } from '../components/ui/UnitsChart.jsx'

const PERIODS = [
  { id: '7d',     label: '7 Hari' },
  { id: '30d',    label: '30 Hari' },
  { id: '90d',    label: '90 Hari' },
  { id: '6m',     label: '6 Bulan' },
  { id: '1y',     label: '1 Tahun' },
  { id: 'custom', label: 'Custom' },
]

const BRANDS       = ['All', 'Amura', 'Reglow']
const MARKETPLACES = ['All', 'Shopee', 'TikTok Shop']

function isoToday() {
  return new Date().toISOString().slice(0, 10)
}

function isoNDaysAgo(n) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toISOString().slice(0, 10)
}

function getDateRange(period, customStart, customEnd) {
  if (period === 'custom') return { start: customStart || '', end: customEnd || '' }
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const end = new Date(today)
  const start = new Date(today)
  const fixedDays = { '7d': 6, '30d': 29, '90d': 89 }
  if (fixedDays[period] !== undefined) {
    start.setDate(start.getDate() - fixedDays[period])
  } else if (period === '6m') {
    start.setMonth(start.getMonth() - 6)
  } else if (period === '1y') {
    start.setFullYear(start.getFullYear() - 1)
  }
  const fmt = d => d.toISOString().slice(0, 10)
  return { start: fmt(start), end: fmt(end) }
}

function displayDate(iso) {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1]} ${y}`
}

function fmtNum(n) {
  return (parseInt(n, 10) || 0).toLocaleString('id-ID')
}

function truncate(str, max = 40) {
  if (!str) return '—'
  return str.length > max ? str.slice(0, max) + '…' : str
}

function TrendIcon({ trend }) {
  if (trend === 'up') {
    return <span style={{ color: '#16A34A', fontWeight: 600, fontSize: 14 }}>↑</span>
  }
  if (trend === 'down') {
    return <span style={{ color: '#B91C1C', fontWeight: 600, fontSize: 14 }}>↓</span>
  }
  return <span style={{ color: '#94A3B8', fontWeight: 500, fontSize: 14 }}>→</span>
}

const selectStyle = {
  height: 32,
  border: '1px solid ' + MP.border,
  borderRadius: 6,
  padding: '0 8px',
  fontSize: 12.5,
  fontFamily: MP.sans,
  color: MP.textPrimary,
  background: '#fff',
  outline: 'none',
  cursor: 'pointer',
}

const dateInputStyle = {
  height: 32,
  border: '1px solid ' + MP.border,
  borderRadius: 6,
  padding: '0 8px',
  fontSize: 12.5,
  fontFamily: MP.sans,
  color: MP.textPrimary,
  background: '#fff',
  outline: 'none',
}

function RankCell({ rank }) {
  const isTop = rank <= 3
  return (
    <span style={{
      fontWeight: 700,
      fontSize: 12.5,
      fontFamily: MP.mono,
      color: isTop ? MP.accent : MP.textPrimary,
    }}>
      #{rank}
    </span>
  )
}

function RankingTable({ rows, emptyText }) {
  if (!rows.length) {
    return (
      <div style={{ padding: '32px 0', textAlign: 'center', color: MP.textMuted, fontSize: 12.5 }}>
        {emptyText}
      </div>
    )
  }
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
      <thead>
        <tr style={{ borderBottom: '1px solid ' + MP.border }}>
          {['Rank', 'Produk', 'Orders', 'Trend'].map((h, i) => (
            <th key={h} style={{
              padding: '7px 10px',
              textAlign: i >= 2 ? 'center' : 'left',
              color: MP.textMuted,
              fontWeight: 600,
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: 0.4,
              whiteSpace: 'nowrap',
            }}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, idx) => (
          <tr key={row.rank + '-' + row.product_name}
            style={{ borderBottom: '1px solid ' + MP.border, background: idx % 2 === 0 ? 'transparent' : '#FAFAFA' }}>
            <td style={{ padding: '8px 10px', width: 42 }}>
              <RankCell rank={row.displayRank} />
            </td>
            <td style={{ padding: '8px 10px' }}>
              <span title={row.product_name} style={{ color: MP.textPrimary }}>
                {truncate(row.product_name)}
              </span>
            </td>
            <td style={{ padding: '8px 10px', textAlign: 'center', fontFamily: MP.mono, fontWeight: 500, color: MP.textPrimary }}>
              {fmtNum(row.order_count)}
            </td>
            <td style={{ padding: '8px 10px', textAlign: 'center' }}>
              <TrendIcon trend={row.trend} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function StatTile({ label, value, sub }) {
  return (
    <div style={{ flex: '1 1 160px', border: '1px solid ' + MP.border, borderRadius: 8, padding: '10px 12px' }}>
      <div style={{ fontSize: 11.5, color: MP.textMuted }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600, fontFamily: MP.mono, color: MP.textPrimary, marginTop: 2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: MP.textMuted, marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

// Units per day for the range on screen, and the next 14 days forecast from
// the last day that has data. See db/unitForecast.js for the method.
function DailyUnitsSection({ start, end, brand, marketplace, sku, skuName, onClearSku }) {
  const [product, setProduct] = useState('')
  const [res, setRes] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [showTable, setShowTable] = useState(false)

  useEffect(() => { setProduct('') }, [brand, marketplace])

  useEffect(() => {
    if (!start || !end || start > end) return
    let live = true
    setLoading(true)
    setError(null)
    window.electronAPI.products.getDailyUnits({ startDate: start, endDate: end, brand, marketplace, product: sku ? '' : product, sku: sku || '' })
      .then(r => { if (live) { if (r.error) setError(r.error); else setRes(r) } })
      .catch(e => { if (live) setError(e.message || 'Terjadi kesalahan.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [start, end, brand, marketplace, product, sku])

  const f = res && res.forecast
  const sum = (xs, k) => xs.reduce((a, d) => a + (d[k] || 0), 0)
  const next7 = f ? f.days.slice(0, 7) : []
  const products = res ? res.products : []

  return (
    <div id="daily-units" style={{ background: MP.surface, border: '1px solid ' + MP.border, borderRadius: 10, padding: '14px 16px', scrollMarginTop: 12 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 13.5, color: MP.textPrimary }}>Produk Keluar per Hari</div>
          <div style={{ fontSize: 12, color: MP.textMuted, marginTop: 2 }}>
            Unit dari semua order yang tidak dibatalkan, plus forecast 14 hari setelah data terakhir.
          </div>
        </div>
        {sku ? (
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, maxWidth: 420 }}>
            <span style={{ color: MP.textMuted }}>SKU</span>
            <span style={{ fontFamily: MP.mono, fontWeight: 600, color: MP.textPrimary }}>{sku}</span>
            <span style={{ color: MP.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{truncate(skuName, 40)}</span>
            <button onClick={onClearSku} style={{ ...selectStyle, cursor: 'pointer' }}>Semua produk</button>
          </div>
        ) : (
          <select value={product} onChange={e => setProduct(e.target.value)} style={{ ...selectStyle, marginLeft: 'auto', maxWidth: 320 }}>
            <option value="">Semua produk</option>
            {product && !products.some(p => p.product_name === product) && <option value={product}>{truncate(product, 60)}</option>}
            {products.map(p => <option key={p.product_name} value={p.product_name}>{truncate(p.product_name, 60)}</option>)}
          </select>
        )}
      </div>

      {loading && !res && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 16, color: MP.textMuted, fontSize: 13 }}>
          <Spinner size={16} /> Memuat unit per hari…
        </div>
      )}
      {error && <div style={{ color: '#B91C1C', fontSize: 12.5 }}>{error}</div>}

      {res && !error && (res.lastDataDay ? (
        <div style={{ opacity: loading ? 0.6 : 1 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            <StatTile label="Unit keluar (periode ini)" value={fmtNum(res.totalUnits)} sub={`Data terakhir ${displayDate(res.lastDataDay)}${res.lastDataTime ? ` s/d pukul ${res.lastDataTime}` : ''}`} />
            <StatTile label="Rata-rata per hari" value={f ? fmtNum(f.level) : '—'} sub="28 hari terakhir, tanpa hari kampanye" />
            <StatTile label="Forecast 7 hari ke depan" value={f ? fmtNum(sum(next7, 'units')) : '—'}
              sub={f ? `Kisaran ${fmtNum(sum(next7, 'low'))}–${fmtNum(sum(next7, 'high'))}` : 'Butuh minimal 14 hari data'} />
            <StatTile label="Forecast 14 hari ke depan" value={f ? fmtNum(sum(f.days, 'units')) : '—'}
              sub={f ? `Kisaran ${fmtNum(sum(f.days, 'low'))}–${fmtNum(sum(f.days, 'high'))}` : 'Butuh minimal 14 hari data'} />
          </div>

          <UnitsForecastChart days={res.days} forecast={f} />

          <div style={{ fontSize: 11.5, color: MP.textMuted, lineHeight: 1.6, marginTop: 8 }}>
            Cara hitung forecast: rata-rata unit per hari selama 28 hari terakhir, dikali pola hari dalam seminggu dari 8 minggu terakhir.
            Hari kampanye (lebih dari 2,5× hari biasa) tidak ikut dihitung dan tidak diprediksi
            {f && f.spikeDays.length > 0 && <> — di data ini: {f.spikeDays.map(displayDate).join(', ')}</>}.
            {res.lastDataTime && <> Data {displayDate(res.lastDataDay)} baru sampai pukul {res.lastDataTime}, jadi hari itu tidak dipakai untuk forecast.</>}
            {res.estimatedShare > 0.005 && (
              <div style={{ color: '#B45309', marginTop: 4 }}>
                {Math.round(res.estimatedShare * 100)}% unit di periode ini masih perkiraan: order yang di-upload sebelum versi 1.0.27
                dihitung 1 unit per order. Upload ulang file marketplace periode itu supaya angkanya pasti.
              </div>
            )}
          </div>

          <button onClick={() => setShowTable(v => !v)}
            style={{ marginTop: 8, background: 'none', border: 'none', padding: 0, color: MP.accent, fontSize: 12, cursor: 'pointer', fontFamily: MP.sans }}>
            {showTable ? 'Sembunyikan tabel' : 'Lihat sebagai tabel'}
          </button>
          {showTable && (
            <div style={{ maxHeight: 260, overflow: 'auto', marginTop: 6, border: '1px solid ' + MP.border, borderRadius: 6 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>{['Tanggal', 'Unit', 'Order', 'Keterangan'].map(h => (
                    <th key={h} style={{ textAlign: 'left', padding: '6px 10px', color: MP.textMuted, fontWeight: 600, borderBottom: '1px solid ' + MP.border, position: 'sticky', top: 0, background: '#fff' }}>{h}</th>
                  ))}</tr>
                </thead>
                <tbody>
                  {res.days.map(d => (
                    <tr key={d.date}>
                      <td style={{ padding: '5px 10px' }}>{displayDate(d.date)}</td>
                      <td style={{ padding: '5px 10px', fontFamily: MP.mono }}>{d.units == null ? '—' : fmtNum(d.units)}</td>
                      <td style={{ padding: '5px 10px', fontFamily: MP.mono }}>{d.orders == null ? '—' : fmtNum(d.orders)}</td>
                      <td style={{ padding: '5px 10px', color: MP.textMuted }}>{d.units == null ? 'Belum ada data' : ''}</td>
                    </tr>
                  ))}
                  {f && f.days.map(d => (
                    <tr key={'f' + d.date}>
                      <td style={{ padding: '5px 10px' }}>{displayDate(d.date)}</td>
                      <td style={{ padding: '5px 10px', fontFamily: MP.mono }}>{fmtNum(d.units)}</td>
                      <td style={{ padding: '5px 10px' }}>—</td>
                      <td style={{ padding: '5px 10px', color: MP.textMuted }}>Forecast, kisaran {fmtNum(d.low)}–{fmtNum(d.high)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div style={{ padding: '24px 0', textAlign: 'center', color: MP.textMuted, fontSize: 12.5 }}>
          Belum ada order untuk filter ini.
        </div>
      ))}
    </div>
  )
}

// Units per day as a small line, so a row shows its rhythm without a chart
// per SKU. Unknown days (after the last upload) are left as gaps.
function Sparkline({ values, width = 120, height = 26 }) {
  const known = values.filter(v => v !== null)
  if (known.length < 2) return <span style={{ color: MP.textSubtle }}>–</span>
  const max = Math.max(...known, 1)
  const step = width / Math.max(values.length - 1, 1)
  let path = ''
  values.forEach((v, i) => {
    if (v === null) return
    const x = (i * step).toFixed(1)
    const y = (height - 2 - (v / max) * (height - 4)).toFixed(1)
    path += (path && values[i - 1] !== null ? 'L' : 'M') + x + ' ' + y
  })
  return (
    <svg width={width} height={height} style={{ display: 'block' }} aria-hidden="true">
      <path d={path} fill="none" stroke={MP.accent} strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  )
}

// Every SKU that went out in the range, with its own forecast. Picking a row
// shows that SKU in the daily chart above.
function SkuUnitsSection({ start, end, brand, marketplace, selected, onSelect }) {
  const [res, setRes] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!start || !end || start > end) return
    let live = true
    setLoading(true)
    setError(null)
    window.electronAPI.products.getSkuUnits({ startDate: start, endDate: end, brand, marketplace })
      .then(r => { if (live) { if (r.error) setError(r.error); else setRes(r) } })
      .catch(e => { if (live) setError(e.message || 'Terjadi kesalahan.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [start, end, brand, marketplace])

  async function handleExport() {
    setExporting(true)
    setNotice('')
    try {
      const r = await window.electronAPI.products.exportSkuUnitsXlsx({ startDate: start, endDate: end, brand, marketplace })
      if (r.error) setNotice('Export gagal: ' + r.error)
      else if (r.saved) setNotice('Tersimpan di ' + r.path)
    } catch (e) {
      setNotice('Export gagal: ' + e.message)
    }
    setExporting(false)
  }

  const q = query.trim().toLowerCase()
  const rows = (res ? res.skus : []).filter(x => !q || x.sku.toLowerCase().includes(q) || x.productName.toLowerCase().includes(q))
  const th = { textAlign: 'right', padding: '7px 10px', color: MP.textMuted, fontWeight: 600, fontSize: 11.5, borderBottom: '1px solid ' + MP.border, position: 'sticky', top: 0, background: '#fff', whiteSpace: 'nowrap' }
  const td = { textAlign: 'right', padding: '6px 10px', borderBottom: '1px solid ' + MP.border, fontFamily: MP.mono, fontSize: 12, whiteSpace: 'nowrap' }
  const range = (lo, hi) => (lo === null ? '' : `${fmtNum(lo)}–${fmtNum(hi)}`)

  return (
    <div style={{ background: MP.surface, border: '1px solid ' + MP.border, borderRadius: 10, padding: '14px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 10 }}>
        <div>
          <div style={{ fontWeight: 600, fontSize: 13.5, color: MP.textPrimary }}>Unit per SKU</div>
          <div style={{ fontSize: 12, color: MP.textMuted, marginTop: 2 }}>
            Unit keluar tiap SKU per hari di periode ini, dan forecast 7 dan 14 hari setelah data terakhir. Klik baris untuk melihat grafiknya di atas.
          </div>
        </div>
        <span style={{ flex: 1 }} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari SKU atau produk"
          style={{ ...selectStyle, width: 200, cursor: 'text' }} />
        <button onClick={handleExport} disabled={exporting || !res || !res.skus.length}
          style={{ ...selectStyle, cursor: exporting ? 'default' : 'pointer' }}>
          {exporting ? 'Menyimpan…' : 'Export .xlsx'}
        </button>
      </div>
      {notice && <div style={{ fontSize: 12, color: MP.textMuted, marginBottom: 8 }}>{notice}</div>}
      {loading && !res && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 16, color: MP.textMuted, fontSize: 13 }}>
          <Spinner size={16} /> Memuat unit per SKU…
        </div>
      )}
      {error && <div style={{ color: '#B91C1C', fontSize: 12.5 }}>{error}</div>}
      {res && !error && (res.skus.length === 0 ? (
        <div style={{ padding: '24px 0', textAlign: 'center', color: MP.textMuted, fontSize: 12.5 }}>Belum ada order untuk filter ini.</div>
      ) : (
        <div style={{ maxHeight: 460, overflow: 'auto', border: '1px solid ' + MP.border, borderRadius: 6, opacity: loading ? 0.6 : 1 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...th, textAlign: 'left' }}>SKU</th>
                <th style={{ ...th, textAlign: 'left' }}>Produk</th>
                <th style={th}>Unit periode</th>
                <th style={{ ...th, textAlign: 'left' }}>Per hari</th>
                <th style={th}>Rata-rata/hari</th>
                <th style={th}>{res.lastDataDay ? displayDate(res.lastDataDay) : 'Hari terakhir'}</th>
                <th style={th}>Forecast 7 hari</th>
                <th style={th}>Forecast 14 hari</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(x => (
                <tr key={x.sku} onClick={() => onSelect(x.sku === selected ? null : x)}
                  style={{ cursor: 'pointer', background: x.sku === selected ? MP.accentSoftBg : undefined }}>
                  <td style={{ ...td, textAlign: 'left' }}>{x.sku}</td>
                  <td style={{ ...td, textAlign: 'left', fontFamily: MP.sans, maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }} title={x.productName}>{x.productName}</td>
                  <td style={{ ...td, fontWeight: 600 }}>{fmtNum(x.units)}</td>
                  <td style={{ ...td, textAlign: 'left' }}><Sparkline values={x.days} /></td>
                  <td style={td}>{x.level === null ? '–' : x.level.toLocaleString('id-ID')}</td>
                  <td style={td}>{res.lastDataTime ? <span title={`Data hari itu baru sampai pukul ${res.lastDataTime}`}>{fmtNum(x.lastDayUnits)}*</span> : fmtNum(x.lastDayUnits)}</td>
                  <td style={td}>{x.forecast7 === null ? '–' : fmtNum(x.forecast7)}<div style={{ fontSize: 10.5, color: MP.textMuted }}>{range(x.low7, x.high7)}</div></td>
                  <td style={td}>{x.forecast14 === null ? '–' : fmtNum(x.forecast14)}<div style={{ fontSize: 10.5, color: MP.textMuted }}>{range(x.low14, x.high14)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {res && res.skus.length > 0 && (
        <div style={{ fontSize: 11.5, color: MP.textMuted, lineHeight: 1.6, marginTop: 8 }}>
          {rows.length.toLocaleString('id-ID')} dari {res.skus.length.toLocaleString('id-ID')} SKU.
          Forecast "–" berarti SKU itu punya kurang dari 14 hari data.
          {res.lastDataTime && <> * Data {displayDate(res.lastDataDay)} baru sampai pukul {res.lastDataTime}.</>}
          {' '}Export berisi sheet ringkasan dan sheet harian (satu kolom per tanggal, lalu kolom forecast).
        </div>
      )}
    </div>
  )
}

export default function AnalisispProduk({ user, navigate, onLogout }) {
  const [period, setPeriod]         = useState('30d')
  const [customStart, setCustomStart] = useState(isoNDaysAgo(29))
  const [customEnd, setCustomEnd]   = useState(isoToday())
  const [brand, setBrand]           = useState('All')
  const [marketplace, setMarketplace] = useState('All')
  const [selectedSku, setSelectedSku] = useState(null)
  useEffect(() => { setSelectedSku(null) }, [brand, marketplace])
  const [data, setData]             = useState([])
  const [loading, setLoading]       = useState(false)
  const [error, setError]           = useState(null)

  const fetchData = useCallback(async () => {
    if (period === 'custom' && (!customStart || !customEnd)) return
    if (period === 'custom' && customStart > customEnd) return

    setLoading(true)
    setError(null)
    try {
      const filters = { period, brand, marketplace }
      if (period === 'custom') {
        filters.startDate = customStart
        filters.endDate   = customEnd
      }
      const result = await window.electronAPI.products.getRankings(filters)
      setData(result || [])
    } catch (e) {
      setError(e.message || 'Terjadi kesalahan.')
      setData([])
    } finally {
      setLoading(false)
    }
  }, [period, customStart, customEnd, brand, marketplace])

  useEffect(() => { fetchData() }, [fetchData])

  const { start: rangeStart, end: rangeEnd } = getDateRange(period, customStart, customEnd)

  const totalOrders = data.reduce((s, r) => s + (r.order_count || 0), 0)

  // Fast Moving: top 10 (already sorted descending by order_count)
  const fastMoving = data.slice(0, 10).map(r => ({ ...r, displayRank: r.rank }))

  // Slow Moving: bottom 10, shown lowest-first
  const slowMoving = data.length > 0
    ? data.slice(-Math.min(10, data.length)).reverse().map((r, i) => ({ ...r, displayRank: i + 1 }))
    : []

  const noData = !loading && data.length === 0

  return (
    <div style={{ display: 'flex', height: '100dvh', background: MP.mainBg, fontFamily: MP.sans }}>
      <Sidebar active="analisis-produk" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <Topbar
          title="Analisis Produk"
          subtitle="Unit keluar per hari, forecast, dan ranking produk"
        />

        <div style={{ flex: 1, overflow: 'auto', padding: 'var(--mp-page-pad)', display: 'flex', flexDirection: 'column', gap: 16 }}>

          {/* Filter bar */}
          <div style={{ background: MP.surface, border: '1px solid ' + MP.border, borderRadius: 10, padding: '14px 16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            {/* Period segmented control */}
            <div style={{ display: 'flex', border: '1px solid ' + MP.border, borderRadius: 7, overflow: 'hidden' }}>
              {PERIODS.map(p => (
                <button key={p.id} onClick={() => setPeriod(p.id)}
                  style={{
                    padding: '5px 12px',
                    fontSize: 12.5,
                    fontFamily: MP.sans,
                    fontWeight: period === p.id ? 600 : 400,
                    background: period === p.id ? MP.accent : '#fff',
                    color: period === p.id ? '#fff' : MP.textMuted,
                    border: 'none',
                    borderRight: '1px solid ' + MP.border,
                    cursor: 'pointer',
                    outline: 'none',
                    transition: 'background 0.15s',
                  }}>
                  {p.label}
                </button>
              ))}
            </div>

            {/* Custom date pickers */}
            {period === 'custom' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: MP.textMuted }}>Dari</span>
                <input type="date" value={customStart} max={customEnd}
                  onChange={e => setCustomStart(e.target.value)}
                  style={dateInputStyle} />
                <span style={{ fontSize: 12, color: MP.textMuted }}>Sampai</span>
                <input type="date" value={customEnd} min={customStart} max={isoToday()}
                  onChange={e => setCustomEnd(e.target.value)}
                  style={dateInputStyle} />
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
              <span style={{ fontSize: 12, color: MP.textMuted }}>Brand</span>
              <select value={brand} onChange={e => setBrand(e.target.value)} style={selectStyle}>
                {BRANDS.map(b => <option key={b} value={b}>{b}</option>)}
              </select>

              <span style={{ fontSize: 12, color: MP.textMuted }}>Marketplace</span>
              <select value={marketplace} onChange={e => setMarketplace(e.target.value)} style={selectStyle}>
                {MARKETPLACES.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          </div>

          {/* Summary chips */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {[
              { label: 'Total produk unik', value: loading ? '—' : fmtNum(data.length) },
              { label: 'Total order (periode ini)', value: loading ? '—' : fmtNum(totalOrders) },
              { label: 'Periode', value: (rangeStart && rangeEnd) ? `${displayDate(rangeStart)} – ${displayDate(rangeEnd)}` : '—' },
            ].map(chip => (
              <div key={chip.label} style={{ background: MP.surface, border: '1px solid ' + MP.border, borderRadius: 8, padding: '8px 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11.5, color: MP.textMuted }}>{chip.label}:</span>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: MP.textPrimary }}>{chip.value}</span>
              </div>
            ))}
          </div>

          {rangeStart && rangeEnd && (
            <>
              <DailyUnitsSection start={rangeStart} end={rangeEnd} brand={brand} marketplace={marketplace}
                sku={selectedSku?.sku} skuName={selectedSku?.productName} onClearSku={() => setSelectedSku(null)} />
              <SkuUnitsSection start={rangeStart} end={rangeEnd} brand={brand} marketplace={marketplace}
                selected={selectedSku?.sku} onSelect={(x) => {
                  setSelectedSku(x)
                  if (x) document.getElementById('daily-units')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }} />
            </>
          )}

          {/* Loading state */}
          {loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 24, color: MP.textMuted, fontSize: 13 }}>
              <Spinner size={16} />
              Memuat data produk…
            </div>
          )}

          {/* Error state */}
          {error && !loading && (
            <div style={{ background: '#FEE2E2', border: '1px solid #FECACA', borderRadius: 8, padding: '12px 16px', color: '#B91C1C', fontSize: 13 }}>
              {error}
            </div>
          )}

          {/* No data state */}
          {noData && !error && (
            <div style={{ background: MP.surface, border: '1px solid ' + MP.border, borderRadius: 10, padding: '48px 24px', textAlign: 'center', color: MP.textMuted, fontSize: 13 }}>
              Tidak ada data produk untuk periode dan filter yang dipilih.
            </div>
          )}

          {/* Two-column ranking tables */}
          {!loading && data.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16 }}>

              {/* Fast Moving */}
              <div style={{ background: MP.surface, border: '1px solid ' + MP.border, borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid ' + MP.border, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 14 }}>🚀</span>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 13.5, color: MP.textPrimary }}>Fast Moving</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 500, color: MP.accent, background: MP.accentSoftBg }}>Top 10</span>
                    </div>
                    <div style={{ fontSize: 12, color: MP.textMuted, marginTop: 2 }}>Top 10 produk terlaris</div>
                  </div>
                </div>
                <RankingTable rows={fastMoving} emptyText="Tidak ada data" />
              </div>

              {/* Slow Moving */}
              <div style={{ background: MP.surface, border: '1px solid ' + MP.border, borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ padding: '14px 16px', borderBottom: '1px solid ' + MP.border, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 14 }}>🐢</span>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 13.5, color: MP.textPrimary }}>Slow Moving</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 500, color: '#C2410C', background: '#FFEDD5' }}>Bottom 10</span>
                    </div>
                    <div style={{ fontSize: 12, color: MP.textMuted, marginTop: 2 }}>10 produk dengan order terendah</div>
                  </div>
                </div>
                <RankingTable rows={slowMoving} emptyText="Tidak ada data" />
              </div>

            </div>
          )}
        </div>
      </div>
    </div>
  )
}
