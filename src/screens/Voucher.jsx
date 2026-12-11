import React, { useState, useEffect, useCallback } from 'react'
import { MP, Button, Card, Spinner, idr, idrShort } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { MonthCompareChart } from '../components/ui/Charts.jsx'
import { ResponsiveContainer, ComposedChart, Line, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts'
import { MATURATION_DAYS } from '../utils/maturity.mjs'

function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const BRANDS = ['Amura', 'Reglow']

const TABLES = [
  { section: 'broadcast', marketplace: 'Shopee',       title: 'Broadcast Shopee' },
  { section: 'broadcast', marketplace: 'TikTok Shop',  title: 'Broadcast TikTok Shop' },
  { section: 'crm',       marketplace: 'Shopee',       title: 'CRM Shopee' },
  { section: 'crm',       marketplace: 'TikTok Shop',  title: 'CRM TikTok Shop' },
]

const METRICS = [
  { key: 'gmv',             label: 'GMV' },
  { key: 'vouchersClaimed', label: 'Vouchers Claimed' },
  { key: 'orders',          label: 'Orders' },
]

const ID_MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']

// '2026-09-11' -> '11 Sep'
function shortDate(iso) {
  if (!iso) return '—'
  return `${Number(iso.slice(8, 10))} ${ID_MONTHS[Number(iso.slice(5, 7)) - 1]}`
}

// More is better for all three metrics, so one colour rule covers them all.
const TREND_TONE = {
  up:   { fg: '#0D9373', bg: '#E6F4EF', arrow: '▲' },
  down: { fg: '#B91C1C', bg: '#FEE2E2', arrow: '▼' },
  flat: { fg: MP.textMuted, bg: '#F3F4F6', arrow: '=' },
}

const TREND_TEXT = {
  'no-prev':   'Pembanding kosong',
  'no-data':   'Belum ada data',
  'too-early': 'Terlalu awal',
}

function TrendPanel({ comparison, metricKey, formatValue, labels }) {
  if (!comparison || !comparison.trend) return null
  const t = comparison.trend[metricKey]
  const w = comparison.window
  const range = `${shortDate(w.currentStart)}–${shortDate(w.currentEnd)} vs ${shortDate(w.prevStart)}–${shortDate(w.prevEnd)}`
  const tone = TREND_TONE[t.state]

  return (
    <Card padding={16} style={{ width: 230, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 11, color: MP.textMuted, lineHeight: 1.4 }}>{range}</div>

      {tone ? (
        <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: 6, padding: '4px 9px', borderRadius: 7, background: tone.bg, color: tone.fg, alignSelf: 'flex-start' }}>
          <span style={{ fontSize: 13 }}>{tone.arrow}</span>
          <span style={{ fontSize: 17, fontWeight: 600, fontFamily: MP.mono }}>
            {t.pct === null ? '—' : `${t.pct > 0 ? '+' : ''}${t.pct}%`}
          </span>
        </div>
      ) : (
        <div style={{ padding: '4px 9px', borderRadius: 7, background: '#FFFBEB', color: '#92400E', fontSize: 12, fontWeight: 600, alignSelf: 'flex-start' }}>
          {TREND_TEXT[t.state] || '—'}
        </div>
      )}

      <div style={{ fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: MP.textMuted }}>{labels.current}</span>
          <span style={{ fontFamily: MP.mono }}>{formatValue(t.current)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: MP.textMuted }}>{labels.previous}</span>
          <span style={{ fontFamily: MP.mono }}>{formatValue(t.previous)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: MP.textMuted }}>Selisih</span>
          <span style={{ fontFamily: MP.mono }}>{t.diff > 0 ? '+' : ''}{formatValue(t.diff)}</span>
        </div>
      </div>

      {/* A day nobody filled in and a day with genuinely no activity look
          identical in this table, so the count is stated rather than implied. */}
      <div style={{ fontSize: 11, color: MP.textMuted, lineHeight: 1.45, borderTop: '1px solid ' + MP.border, paddingTop: 8 }}>
        Hari tanpa entry: {comparison.emptyDays.current} di {labels.current.toLowerCase()}, {comparison.emptyDays.previous} di {labels.previous.toLowerCase()}.
        Hari kosong digambar sebagai nol.
      </div>
    </Card>
  )
}

const numInputStyle = {
  width: '100%', height: 32, border: '1px solid '+MP.border, borderRadius: 6,
  padding: '0 8px', fontSize: 12.5, fontFamily: MP.mono, outline: 'none',
  background: '#fff', color: MP.textPrimary, boxSizing: 'border-box',
}

function rowCR(row) {
  if (row.section !== 'crm' || !row.vouchersClaimed) return null
  return Math.round((row.orders / row.vouchersClaimed) * 1000) / 10
}

function VoucherTable({ title, rows, onChange }) {
  const isCrm = rows[0]?.section === 'crm'
  return (
    <Card padding={0}>
      <div style={{ padding:'10px 14px', borderBottom:'1px solid '+MP.border, fontSize:13, fontWeight:600 }}>{title}</div>
      <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
        <thead style={{ background:'#FAFBFC' }}>
          <tr>
            {['Kategori','Vouchers Claimed','Orders','GMV (IDR)', ...(isCrm ? ['CR%'] : [])].map((h, i) => (
              <th key={h} style={{ textAlign:i===0?'left':'right', padding:'7px 12px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted, whiteSpace:'nowrap' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const cr = rowCR(row)
            return (
              <tr key={row.category} style={{ borderBottom:i<rows.length-1?'1px solid '+MP.border:'none' }}>
                <td style={{ padding:'7px 12px' }}>{row.category}</td>
                <td style={{ padding:'6px 12px' }}>
                  <input type="number" min="0" step="1" style={numInputStyle} value={row.vouchersClaimed}
                    onChange={e => onChange(row.category, 'vouchersClaimed', Math.max(0, Math.round(Number(e.target.value) || 0)))} />
                </td>
                <td style={{ padding:'6px 12px' }}>
                  <input type="number" min="0" step="1" style={numInputStyle} value={row.orders}
                    onChange={e => onChange(row.category, 'orders', Math.max(0, Math.round(Number(e.target.value) || 0)))} />
                </td>
                <td style={{ padding:'6px 12px' }}>
                  <input type="number" min="0" step="1" style={numInputStyle} value={row.gmv}
                    onChange={e => onChange(row.category, 'gmv', Math.max(0, Math.round(Number(e.target.value) || 0)))} />
                </td>
                {isCrm && (
                  <td style={{ padding:'7px 12px', textAlign:'right', fontFamily:MP.mono, color:MP.textMuted }}>
                    {cr === null ? '—' : `${cr}%`}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}

const PERIOD_PRESETS = [
  { id: 'this-month', label: 'Bulan ini' },
  { id: 'last-month', label: 'Bulan lalu' },
  { id: 'custom',     label: 'Custom' },
]

// Month presets compare against the calendar month before: this month to
// date against the same days of last month, last month against the whole
// month before it. Custom ranges leave the comparison to the query.
function presetRange(id) {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth()
  if (id === 'last-month') {
    return {
      start: localDateISO(new Date(y, m - 1, 1)), end: localDateISO(new Date(y, m, 0)),
      prevStart: localDateISO(new Date(y, m - 2, 1)), prevEnd: localDateISO(new Date(y, m - 1, 0)),
    }
  }
  const prevLastDay = new Date(y, m, 0).getDate()
  return {
    start: localDateISO(new Date(y, m, 1)), end: localDateISO(now),
    prevStart: localDateISO(new Date(y, m - 1, 1)), prevEnd: localDateISO(new Date(y, m - 1, Math.min(now.getDate(), prevLastDay))),
  }
}

function fmtRange(start, end) {
  const f = iso => `${Number(iso.slice(8, 10))} ${ID_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
  return start === end ? f(start) : `${f(start)} – ${f(end)}`
}

// Change against the previous span, as text. No percentage when the previous
// span was zero: "+inf%" says nothing a reader can use.
function deltaText(cur, prev) {
  if (!prev) return cur ? 'baru' : '—'
  const pct = Math.round(((cur - prev) / prev) * 1000) / 10
  return (pct > 0 ? '+' : '') + pct.toLocaleString('id-ID') + '%'
}

// The period is chosen here but owned by the screen: the daily chart below
// draws the same range, so the table and the chart never disagree about it.
function PeriodSummary({ brand, version, preset, setPreset, custom, setCustom, range }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!range.start || !range.end || range.start > range.end) return
    let live = true
    setError(null)
    window.electronAPI.vouchers.getPeriodSummary({ brand, start: range.start, end: range.end, prevStart: range.prevStart, prevEnd: range.prevEnd })
      .then(r => { if (live) { if (r.error) setError(r.error); else setData(r) } })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [brand, range.start, range.end, range.prevStart, range.prevEnd, version])

  const inputStyle = { padding:'5px 8px', borderRadius:6, background:'#fff', border:'1px solid '+MP.border, fontSize:12.5, color:MP.textPrimary, outline:'none' }
  const th = { textAlign:'right', padding:'6px 10px', color:MP.textMuted, fontWeight:600, fontSize:11.5, borderBottom:'1px solid '+MP.border, whiteSpace:'nowrap' }
  const td = { textAlign:'right', padding:'6px 10px', borderBottom:'1px solid '+MP.border, fontFamily:MP.mono, whiteSpace:'nowrap' }
  const sub = { fontSize:11, color:MP.textMuted, fontFamily:MP.sans }

  const sections = [
    { section: 'crm', title: 'CRM' },
    { section: 'broadcast', title: 'Broadcast' },
  ]

  return (
    <Card padding={16}>
      <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:12, flexWrap:'wrap' }}>
        <div style={{ fontSize:13, fontWeight:600 }}>Ringkasan Periode</div>
        <span style={{ flex:1 }} />
        <div style={{ display:'flex', gap:4 }}>
          {PERIOD_PRESETS.map(p => (
            <button key={p.id} onClick={() => setPreset(p.id)}
              style={{
                padding:'4px 11px', borderRadius:6, fontSize:12, cursor:'pointer',
                border:'1px solid ' + (preset === p.id ? MP.accent : MP.border),
                background: preset === p.id ? MP.accentSoftBg : '#fff',
                color: preset === p.id ? MP.accent : MP.textMuted,
                fontWeight: preset === p.id ? 600 : 500,
              }}>{p.label}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
            <input type="date" value={custom.start} max={custom.end} style={inputStyle}
              onChange={e => setCustom(c => ({ ...c, start: e.target.value }))} />
            <span style={{ fontSize:12, color:MP.textMuted }}>sampai</span>
            <input type="date" value={custom.end} min={custom.start} style={inputStyle}
              onChange={e => setCustom(c => ({ ...c, end: e.target.value }))} />
          </div>
        )}
      </div>

      {error && <div style={{ color:'#B91C1C', fontSize:12.5 }}>{error}</div>}
      {data && !error && data.daysWithData.current === 0 && data.daysWithData.previous === 0 && (
        <div style={{ fontSize:12.5, color:MP.textMuted }}>
          Belum ada data voucher {brand} untuk {fmtRange(data.window.start, data.window.end)} maupun periode sebelumnya.
        </div>
      )}
      {data && !error && (data.daysWithData.current > 0 || data.daysWithData.previous > 0) && (
        <>
          <div style={{ fontSize:12, color:MP.textMuted, marginBottom:10 }}>
            {fmtRange(data.window.start, data.window.end)} ({data.window.days} hari, {data.daysWithData.current} hari terisi),
            dibanding {fmtRange(data.window.prevStart, data.window.prevEnd)} ({data.daysWithData.previous} hari terisi).
          </div>
          <div style={{ overflowX:'auto' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
              <thead>
                <tr>
                  <th style={{ ...th, textAlign:'left' }}>Segmen</th>
                  <th style={th}>Vouchers Claimed</th>
                  <th style={th}>Orders</th>
                  <th style={th}>GMV</th>
                  <th style={th}>Redemption</th>
                </tr>
              </thead>
              <tbody>
                {sections.flatMap(({ section, title }) => {
                  // A segment empty in both periods says nothing; it is left out.
                  const any = m => m.vouchersClaimed || m.orders || m.gmv
                  const rows = data.rows.filter(r => r.section === section && (any(r.current) || any(r.previous)))
                  const t = data.totals[section]
                  const line = (key, label, cur, prev, bold) => (
                    <tr key={key} style={bold ? { background:'#FAFAFB' } : undefined}>
                      <td style={{ ...td, textAlign:'left', fontFamily:MP.sans, fontWeight: bold ? 600 : 400 }}>{label}</td>
                      <td style={td}>{cur.vouchersClaimed.toLocaleString('id-ID')}<div style={sub}>{deltaText(cur.vouchersClaimed, prev.vouchersClaimed)}</div></td>
                      <td style={td}>{cur.orders.toLocaleString('id-ID')}<div style={sub}>{deltaText(cur.orders, prev.orders)}</div></td>
                      <td style={td}>{idr(cur.gmv)}<div style={sub}>{deltaText(cur.gmv, prev.gmv)}</div></td>
                      <td style={td}>
                        {section === 'crm' && cur.rate != null ? cur.rate.toLocaleString('id-ID') + '%' : '—'}
                        {section === 'crm' && <div style={sub}>sebelumnya {prev.rate != null ? prev.rate.toLocaleString('id-ID') + '%' : '—'}</div>}
                      </td>
                    </tr>
                  )
                  return [
                    line(section + '-total', `${title} total`, t.current, t.previous, true),
                    ...rows.map(r => line(`${section}|${r.marketplace}|${r.category}`, `${r.marketplace} · ${r.category}`, r.current, r.previous, false)),
                  ]
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  )
}

export default function Voucher({ user, navigate, onLogout }) {
  const [date, setDate] = useState(localDateISO())
  const [brand, setBrand] = useState('Amura')
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState(null)
  const [metric, setMetric] = useState('gmv')
  const [comparison, setComparison] = useState(null)
  const [series, setSeries] = useState([])
  const [savedCount, setSavedCount] = useState(0)
  const [preset, setPreset] = useState('this-month')
  const [custom, setCustom] = useState(() => { const r = presetRange('this-month'); return { start: r.start, end: r.end } })
  const range = preset === 'custom' ? custom : presetRange(preset)

  const load = useCallback(async () => {
    if (!date) {
      setEntries([])
      return
    }
    setLoading(true)
    setResult(null)
    try {
      const r = await window.electronAPI.vouchers.getForDate({ date, brand })
      setEntries(r.entries)
    } catch(e) {
      setResult({ error: e.message })
    }
    setLoading(false)
  }, [date, brand])

  useEffect(() => { load() }, [load])

  // Follows the period picked in Ringkasan Periode, not the data-entry date:
  // "Bulan lalu" draws all of last month, a custom range draws that range.
  useEffect(() => {
    if (!range.start || !range.end || range.start > range.end) { setComparison(null); return }
    let live = true
    window.electronAPI.vouchers
      .getRangeComparison({ brand, start: range.start, end: range.end, prevStart: range.prevStart, prevEnd: range.prevEnd })
      .then(r => { if (live) setComparison(r.error ? null : r) })
      .catch(() => { if (live) setComparison(null) })
    return () => { live = false }
  }, [brand, range.start, range.end, range.prevStart, range.prevEnd, savedCount])

  // Nine months of Retention figures. The screen has no marketplace filter —
  // marketplace is a property of each row, not of the page — so the series is
  // always the combined view.
  useEffect(() => {
    const months = []
    const d = new Date()
    for (let i = 8; i >= 0; i--) {
      const m = new Date(d.getFullYear(), d.getMonth() - i, 1)
      months.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)
    }
    let cancelled = false
    window.electronAPI.vouchers
      .getRetentionSeries({ months, brand, marketplace: 'All' })
      .then(r => { if (!cancelled) setSeries(r) })
      .catch(() => { if (!cancelled) setSeries([]) })
    return () => { cancelled = true }
  }, [brand])

  function updateRow(section, marketplace, category, field, value) {
    setEntries(prev => prev.map(row =>
      row.section === section && row.marketplace === marketplace && row.category === category
        ? { ...row, [field]: value }
        : row
    ))
  }

  async function handleSave() {
    if (!date) return
    setSaving(true)
    setResult(null)
    try {
      await window.electronAPI.vouchers.upsert({
        date, brand,
        updatedBy: user.name || user.username,
        entries: entries.map(({ marketplace, section, category, vouchersClaimed, orders, gmv }) =>
          ({ marketplace, section, category, vouchersClaimed, orders, gmv })),
      })
      setResult({ ok: true })
      loadComparison()
      setSavedCount(n => n + 1)
    } catch(e) {
      setResult({ error: e.message })
    }
    setSaving(false)
  }

  const crmRows = entries.filter(e => e.section === 'crm')
  const crmClaimed = crmRows.reduce((s, e) => s + e.vouchersClaimed, 0)
  const crmOrders = crmRows.reduce((s, e) => s + e.orders, 0)
  const blendedCR = crmClaimed > 0 ? Math.round((crmOrders / crmClaimed) * 1000) / 10 : null

  const formatValue = metric === 'gmv' ? idr : ((v) => String(v ?? 0))
  const axisFormat  = metric === 'gmv' ? idrShort : ((v) => String(v ?? 0))
  // A day the previous month never had gets null, so the dashed line stops
  // rather than dropping to zero. A day it did have but nobody filled in is a
  // real zero — see the empty-day count in the trend panel.
  // The newest month is still collecting orders, so its ratio is understated.
  // It is drawn dashed and pale rather than washed behind a band: on a
  // categorical axis a one-month reference area has no width to shade. The
  // second-to-last point carries the dashed key too, so the segment between
  // them connects.
  const lastIdx = series.length - 1
  const retentionData = series.map((r, i) => ({
    ...r,
    rateSettled:  i < lastIdx ? r.redemptionRate : null,
    rateImmature: i >= lastIdx - 1 ? r.redemptionRate : null,
  }))

  // A day outside a range gets null, so its line stops rather than dropping to
  // zero. A day inside the range that nobody filled in is a real zero — see
  // the empty-day count in the trend panel.
  const chartData = (comparison?.days || []).map(d => ({
    day: d.day,
    date: d.date,
    prevDate: d.prevDate,
    current:  d.date ? (d.current ? d.current[metric] : 0) : null,
    previous: d.prevDate ? (d.previous ? d.previous[metric] : 0) : null,
  }))
  const monthName = iso => `${ID_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
  const compareLabels = preset === 'custom'
    ? { current: 'Periode ini', previous: 'Periode sebelumnya' }
    : { current: monthName(range.start), previous: monthName(range.prevStart) }
  const dayLabel = (day) => {
    const d = chartData[day - 1]
    if (!d) return ''
    return [d.date && shortDate(d.date), d.prevDate && `vs ${shortDate(d.prevDate)}`].filter(Boolean).join(' ')
  }

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="voucher" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar title="Voucher Performance" subtitle="Tracking voucher marketplace harian per brand" />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          {/* Controls */}
          <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
            <input type="date" value={date} onChange={e => setDate(e.target.value)}
              style={{ padding:'6px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12.5, color:MP.textPrimary, outline:'none' }} />
            <select value={brand} onChange={e => setBrand(e.target.value)}
              style={{ padding:'6px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12.5, color:MP.textPrimary, cursor:'pointer', outline:'none' }}>
              {BRANDS.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <span style={{ flex:1 }} />
            {loading && <Spinner />}
            <Button variant="primary" size="md" disabled={loading || saving || !date} onClick={handleSave}>
              {saving ? <><Spinner size={13} /><span style={{ marginLeft:8 }}>Menyimpan…</span></> : 'Simpan'}
            </Button>
          </div>

          {result?.error && (
            <div style={{ background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, padding:'10px 14px', fontSize:12.5, color:'#B91C1C' }}>
              {result.error}
            </div>
          )}
          {result?.ok && (
            <div style={{ background:MP.accentSoftBg, border:'1px solid '+MP.accent+'55', borderRadius:7, padding:'10px 14px', fontSize:12.5, color:MP.accent }}>
              Tersimpan.
            </div>
          )}

          <PeriodSummary brand={brand} version={savedCount}
            preset={preset} setPreset={setPreset} custom={custom} setCustom={setCustom} range={range} />

          {/* Daily comparison against last month */}
          <Card padding={16}>
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14, flexWrap:'wrap' }}>
              <div style={{ fontSize:13, fontWeight:600 }}>Performa Harian: {compareLabels.current} vs {compareLabels.previous}</div>
              <span style={{ flex:1 }} />
              <div style={{ display:'flex', gap:4 }}>
                {METRICS.map(m => (
                  <button key={m.key} onClick={() => setMetric(m.key)}
                    style={{
                      padding:'4px 11px', borderRadius:6, fontSize:12, cursor:'pointer',
                      border:'1px solid ' + (metric === m.key ? MP.accent : MP.border),
                      background: metric === m.key ? MP.accentSoftBg : '#fff',
                      color: metric === m.key ? MP.accent : MP.textMuted,
                      fontWeight: metric === m.key ? 600 : 500,
                    }}>{m.label}</button>
                ))}
              </div>
            </div>
            <div style={{ display:'flex', gap:16, alignItems:'stretch', flexWrap:'wrap' }}>
              <div style={{ flex:1, minWidth:'min(100%, 320px)' }}>
                <MonthCompareChart data={chartData} height={230} valueFormatter={axisFormat}
                  currentLabel={compareLabels.current} previousLabel={compareLabels.previous} dayLabel={dayLabel} />
              </div>
              <TrendPanel comparison={comparison} metricKey={metric} formatValue={formatValue} labels={compareLabels} />
            </div>
          </Card>

          {/* Two panels, one shared axis. A single chart with a percentage on one
              y axis and a voucher count on the other would let either series be
              made to look like it crosses the other by choosing scales. */}
          <Card padding={16}>
            <div style={{ fontSize:13, fontWeight:600, color:MP.textPrimary }}>Voucher Retention terpakai</div>
            <div style={{ fontSize:11.5, color:MP.textMuted, margin:'2px 0 12px' }}>
              Rasio di panel atas, volume klaim di panel bawah. Rasio pada volume kecil tidak sebanding dengan rasio pada volume besar.
              Bulan berjalan digambar putus-putus: order masih masuk sampai sekitar {MATURATION_DAYS} hari setelah voucher diklaim, jadi rasionya belum matang.
            </div>

            <ResponsiveContainer width="100%" height={190}>
              <ComposedChart data={retentionData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} syncId="retention">
                <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={{ stroke: MP.border }} tickLine={false} />
                <YAxis tickFormatter={(v) => `${v}%`} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} width={48} />
                <Tooltip
                  formatter={(v, key) => [v === null ? '—' : `${v}%`, key === 'rateImmature' ? 'rasio (belum matang)' : 'rasio']}
                  contentStyle={{ fontSize:12, borderRadius:8, border:'1px solid '+MP.border, fontFamily:MP.sans }} />
                <Line type="linear" dataKey="rateSettled" stroke={MP.accent} strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
                {/* The dashed segment has to start at the last settled month to
                    have something to connect to, so only its far end wears the
                    hollow "belum matang" dot. */}
                <Line type="linear" dataKey="rateImmature" stroke={MP.accent} strokeWidth={2} strokeDasharray="4 3"
                      dot={(props) => (props.index === lastIdx
                        ? <circle key={props.index} cx={props.cx} cy={props.cy} r={3.5} fill={MP.surface} stroke={MP.accent} strokeWidth={2} />
                        : <g key={props.index} />)}
                      activeDot={{ r: 4 }} connectNulls={false} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>

            <ResponsiveContainer width="100%" height={110}>
              <ComposedChart data={retentionData} margin={{ top: 4, right: 16, bottom: 0, left: 0 }} syncId="retention">
                <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={{ stroke: MP.border }} tickLine={false} />
                <YAxis tickFormatter={(v) => v.toLocaleString('id-ID')} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} width={48} />
                <Tooltip formatter={(v) => [v.toLocaleString('id-ID'), 'voucher diklaim']} contentStyle={{ fontSize:12, borderRadius:8, border:'1px solid '+MP.border, fontFamily:MP.sans }} />
                <Bar dataKey="claimed" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  {retentionData.map((r, i) => (
                    <Cell key={r.month} fill={i === lastIdx ? '#D3EAE1' : '#A5D5C6'} />
                  ))}
                </Bar>
              </ComposedChart>
            </ResponsiveContainer>
          </Card>

          <Card padding={16}>
            <div style={{ fontSize:13, fontWeight:600, color:MP.textPrimary }}>GMV per voucher Retention</div>
            <div style={{ fontSize:11.5, color:MP.textMuted, margin:'2px 0 12px' }}>
              Nilai penjualan yang dihasilkan tiap voucher yang diklaim. Ukuran efisiensi, bukan volume.
            </div>
            <ResponsiveContainer width="100%" height={190}>
              <ComposedChart data={retentionData} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={MP.border} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={{ stroke: MP.border }} tickLine={false} />
                <YAxis tickFormatter={(v) => 'Rp ' + (v / 1000).toFixed(0) + 'rb'} tick={{ fontSize: 11, fill: MP.textMuted, fontFamily: MP.sans }} axisLine={false} tickLine={false} width={72} />
                <Tooltip formatter={(v) => [v === null ? '—' : 'Rp ' + v.toLocaleString('id-ID'), 'GMV per voucher']} contentStyle={{ fontSize:12, borderRadius:8, border:'1px solid '+MP.border, fontFamily:MP.sans }} />
                <Bar dataKey="gmvPerVoucher" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  {retentionData.map((r, i) => (
                    <Cell key={r.month} fill={i === lastIdx ? '#A5D5C6' : MP.accent} />
                  ))}
                </Bar>
              </ComposedChart>
            </ResponsiveContainer>
          </Card>

          {/* Blended CR summary */}
          <Card padding={16} style={{ display:'flex', alignItems:'baseline', gap:10 }}>
            <span style={{ fontSize:12, color:MP.textMuted, fontWeight:500 }}>CR Blended (dihitung MarketPulse, CRM Shopee + TikTok Shop)</span>
            <span style={{ fontSize:20, fontWeight:600, fontFamily:MP.mono }}>{blendedCR === null ? '—' : `${blendedCR}%`}</span>
          </Card>

          {/* 4 category tables */}
          {TABLES.map(({ section, marketplace, title }) => {
            const rows = entries.filter(e => e.section === section && e.marketplace === marketplace)
            return (
              <VoucherTable key={title} title={title} rows={rows}
                onChange={(category, field, value) => updateRow(section, marketplace, category, field, value)} />
            )
          })}
        </div>
      </div>
    </div>
  )
}
