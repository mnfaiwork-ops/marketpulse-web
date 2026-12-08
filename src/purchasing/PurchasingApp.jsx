import React, { useState, useEffect, useCallback } from 'react'
import { MP, Card, Button } from '../components/ui/index.jsx'
import Login from '../screens/Login.jsx'

// The Purchasing install's shell. Only these pages exist in this build: the
// renderer never asks for a CRM screen, and the database process has no CRM
// operations to answer with (electron/purchasingOps.js).
const FEATURES = [
  { id: 'ringkasan', label: 'Ringkasan' },
  { id: 'analisis-produk', label: 'Analisis Produk' },
  { id: 'fast-moving', label: 'Fast Moving' },
  { id: 'slow-moving', label: 'Slow Moving & Dead Stock' },
  { id: 'pergerakan', label: 'Pergerakan Produk' },
  { id: 'performa-sku', label: 'Performa per SKU' },
  { id: 'forecast-brand', label: 'Forecast per Brand' },
  { id: 'forecast-sku', label: 'Forecast per SKU' },
  { id: 'spike-alert', label: 'Spike & Alert' },
  { id: 'stok', label: 'Stok & Coverage' },
]

// Built after login in this order: Ringkasan's two first, then the rest.
const PREWARM = ['summary', 'movement', 'skuPerformance', 'monthly', 'skuForecast', 'brandForecast']

const fmt = n =>(n == null ? '—' : Number(n).toLocaleString('id-ID'))

function NavItem({ label, active, onClick }) {
  return (
    <div onClick={onClick}
      style={{ padding:'7px 10px', borderRadius:6, cursor:'pointer', fontSize:12.5,
        color: active ? '#F3F4F6' : MP.sidebarText,
        background: active ? MP.sidebarBgHover : 'transparent',
        fontWeight: active ? 500 : 400 }}>
      {label}
    </div>
  )
}

function ImportPage({ status, onImported }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)

  async function doImport() {
    setBusy(true)
    setResult(null)
    try {
      const r = await window.electronAPI.purchasing.import()
      if (!r.canceled) setResult(r)
      if (r.ok) onImported()
    } catch (e) {
      setResult({ error: e.message })
    }
    setBusy(false)
  }

  return (
    <Card padding={18} style={{ maxWidth:640 }}>
      <div style={{ fontSize:13, fontWeight:600, marginBottom:6 }}>Import Data</div>
      <div style={{ fontSize:12, color:MP.textMuted, lineHeight:1.6, marginBottom:12 }}>
        Pilih file <code>.db</code> dari tim Admin. File yang tidak sesuai format ditolak, dan data yang sekarang tidak berubah.
        Akun login tidak ikut terhapus.
      </div>
      {status?.hasData && status.meta && (
        <div style={{ fontSize:12.5, marginBottom:12 }}>
          Data sekarang: {fmt(status.meta.orders)} order · {fmt(status.meta.items)} item · periode {status.meta.date_from} s/d {status.meta.date_to}
        </div>
      )}
      <Button variant="primary" size="sm" onClick={doImport} disabled={busy}>
        {busy ? 'Mengimpor…' : 'Pilih file .db'}
      </Button>
      {result?.error && (
        <div style={{ marginTop:12, fontSize:12.5, color:'#B91C1C' }}>
          {result.error}{result.problems ? ': ' + result.problems.join('; ') : ''}
        </div>
      )}
      {result?.ok && (
        <div style={{ marginTop:12, fontSize:12.5, color:MP.accent }}>File berhasil diimpor.</div>
      )}
    </Card>
  )
}

const fmtNum = n => (n == null ? '—' : Number(n).toLocaleString('id-ID', { maximumFractionDigits: 1 }))
const pct = x => (x == null ? '—' : (x * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%')

// A SKU with no sales in the 28 days before has no finite ratio: it is new.
const fmtRatio = x => (x === Infinity ? 'Baru' : fmtNum(x) + 'x')

const MOVEMENT_LABEL = { fast: 'Fast', medium: 'Medium', slow: 'Slow', dead: 'Dead' }

// Loads one report from the Purchasing data file. A page calls it on mount.
function useReport(name, enabled) {
  const [state, setState] = useState({ loading: true, data: null, error: null })
  useEffect(() => {
    if (!enabled) { setState({ loading: false, data: null, error: null }); return }
    let alive = true
    setState({ loading: true, data: null, error: null })
    window.electronAPI.purchasing.report(name)
      .then(data => alive && setState({ loading: false, data, error: null }))
      .catch(e => alive && setState({ loading: false, data: null, error: e.message }))
    return () => { alive = false }
  }, [name, enabled])
  return state
}

function Table({ cols, rows, empty = 'Tidak ada data.' }) {
  if (!rows || rows.length === 0) return <div style={{ fontSize:12, color:MP.textMuted }}>{empty}</div>
  return (
    <div style={{ overflow:'auto', maxHeight:'70vh', border:'1px solid '+MP.border, borderRadius:8, background:'#fff' }}>
      <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
        <thead style={{ position:'sticky', top:0, background:'#FAFBFC' }}>
          <tr>{cols.map(c => <th key={c.key} style={{ textAlign:c.align || 'left', padding:'7px 10px', borderBottom:'1px solid '+MP.border, fontWeight:600, color:MP.textMuted, whiteSpace:'nowrap' }}>{c.label}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={{ borderBottom:'1px solid '+MP.border }}>
              {cols.map(c => <td key={c.key} style={{ padding:'6px 10px', textAlign:c.align || 'left', whiteSpace:c.wrap ? 'normal' : 'nowrap' }}>{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Page({ title, note, children }) {
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
      <div>
        <div style={{ fontSize:15, fontWeight:600 }}>{title}</div>
        {note && <div style={{ fontSize:12, color:MP.textMuted, marginTop:2 }}>{note}</div>}
      </div>
      {children}
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div style={{ background:'#fff', border:'1px solid '+MP.border, borderRadius:8, padding:'10px 14px', minWidth:140 }}>
      <div style={{ fontSize:11, color:MP.textMuted }}>{label}</div>
      <div style={{ fontSize:16, fontWeight:600, fontFamily:MP.mono }}>{value}</div>
    </div>
  )
}

const SKU_COLS = [
  { key: 'sku', label: 'SKU' },
  { key: 'productName', label: 'Produk', wrap: true },
  { key: 'brand', label: 'Brand' },
]

function Loading({ report }) {
  if (report.loading) return <div style={{ fontSize:12, color:MP.textMuted }}>Memuat…</div>
  if (report.error) return <div style={{ fontSize:12, color:'#B91C1C' }}>{report.error}</div>
  return null
}

function MovementPage({ id, title, note, filter }) {
  const report = useReport('movement', true)
  const rows = report.data ? report.data.rows.filter(filter) : null
  return (
    <Page title={title} note={note}>
      <Loading report={report} />
      {rows && <Table cols={[
        ...SKU_COLS,
        { key: 'units', label: 'Unit', align: 'right', render: r => fmtNum(r.units) },
        { key: 'velocity', label: 'Rata-rata/hari', align: 'right', render: r => fmtNum(r.velocity) },
        { key: 'movement', label: 'Kelas', render: r => MOVEMENT_LABEL[r.movement] || r.movement },
        { key: 'spike', label: 'Spike', render: r => r.spike ? `${r.spike.direction === 'up' ? '▲' : '▼'} ${fmtRatio(r.spike.ratio)}` : '—' },
      ]} rows={rows} />}
    </Page>
  )
}

function RingkasanPage() {
  const sum = useReport('summary', true)
  const mv = useReport('movement', true)
  const d = sum.data
  return (
    <Page title="Ringkasan" note={d ? `Data ${d.meta.date_from} s/d ${d.meta.date_to} · terakhir ${d.lastDay || '—'}` : null}>
      <Loading report={sum} />
      {d && (
        <>
          <EstimatedNote until={d.estimatedUntil} />
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <Stat label="Order" value={fmtNum(d.meta.orders)} />
            <Stat label="Item" value={fmtNum(d.meta.items)} />
            <Stat label="Brand" value={d.meta.brands || '—'} />
          </div>
          <div style={{ fontSize:13, fontWeight:600 }}>Per brand (tanpa batal)</div>
          <Table cols={[
            { key: 'brand', label: 'Brand' },
            { key: 'orders', label: 'Order', align: 'right', render: r => fmtNum(r.orders) },
            { key: 'amount', label: 'Nilai', align: 'right', render: r => fmtNum(r.amount) },
          ]} rows={d.byBrand} />
        </>
      )}
      {mv.data && (
        <>
          <div style={{ fontSize:13, fontWeight:600 }}>Alert</div>
          {mv.data.batchAlerts.length === 0 && mv.data.spikes.length === 0 && <div style={{ fontSize:12, color:MP.textMuted }}>Tidak ada spike.</div>}
          {mv.data.batchAlerts.map(b => (
            <div key={b.direction} style={{ fontSize:12.5, color:b.direction === 'up' ? MP.accent : '#B45309' }}>
              Batch {b.direction === 'up' ? 'naik' : 'turun'}: {b.count} SKU bergerak bersamaan.
            </div>
          ))}
          <div style={{ fontSize:12, color:MP.textMuted }}>{mv.data.spikes.length} SKU dengan spike (lihat Spike & Alert).</div>
        </>
      )}
    </Page>
  )
}

// Order files from before app 1.0.27 carried no product lines, so every order
// up to `until` counts as one unit of its main SKU.
function EstimatedNote({ until }) {
  if (!until) return null
  return (
    <div style={{ fontSize:12, color:'#B45309' }}>
      Sampai {until}, unit dihitung 1 per order (estimasi). Data order lama belum membawa rincian produk dan jumlahnya.
    </div>
  )
}

function PergerakanPage() {
  const report = useReport('monthly', true)
  const sum = useReport('summary', true)
  const rows = report.data
  const brands = rows ? [...new Set(rows.map(r => r.brand))].sort() : []
  const months = rows ? [...new Set(rows.map(r => r.month))].sort() : []
  const pivot = months.map(m => {
    const row = { month: m }
    for (const b of brands) row[b] = rows.find(r => r.month === m && r.brand === b)?.units ?? 0
    return row
  })
  return (
    <Page title="Pergerakan Produk" note="Unit keluar per bulan per brand, tanpa order batal. Bundle dihitung per komponen.">
      <Loading report={report} />
      {sum.data && <EstimatedNote until={sum.data.estimatedUntil} />}
      {rows && <Table cols={[{ key: 'month', label: 'Bulan' }, ...brands.map(b => ({ key: b, label: b, align: 'right', render: r => fmtNum(r[b]) }))]} rows={pivot} />}
    </Page>
  )
}

function PerformaSkuPage() {
  const report = useReport('skuPerformance', true)
  const sum = useReport('summary', true)
  const hasCancelled = sum.data?.byStatus.some(s => s.status === 'Dibatalkan')
  return (
    <Page title="Performa per SKU" note="Unit, jumlah order, rasio batal, dan mix marketplace. Bundle dihitung per komponen. Omzet per SKU tidak tersedia di file ini.">
      {sum.data && !hasCancelled && (
        <div style={{ fontSize:12, color:'#B45309' }}>File ini dikirim tanpa order batal, jadi kolom Batal selalu 0%.</div>
      )}
      <Loading report={report} />
      {report.data && <Table cols={[
        ...SKU_COLS,
        { key: 'units', label: 'Unit', align: 'right', render: r => fmtNum(r.units) },
        { key: 'orders', label: 'Order', align: 'right', render: r => fmtNum(r.orders) },
        { key: 'cancelRate', label: 'Batal', align: 'right', render: r => pct(r.cancelRate) },
        { key: 'shopeeUnits', label: 'Shopee', align: 'right', render: r => fmtNum(r.shopeeUnits) },
        { key: 'tiktokUnits', label: 'TikTok', align: 'right', render: r => fmtNum(r.tiktokUnits) },
      ]} rows={report.data} />}
    </Page>
  )
}

function ForecastBrandPage() {
  const report = useReport('brandForecast', true)
  return (
    <Page title="Forecast per Brand" note="Perkiraan unit 7 dan 14 hari ke depan, dengan range 20%-80%.">
      <Loading report={report} />
      {report.data && <Table cols={[
        { key: 'brand', label: 'Brand' },
        { key: 'level', label: 'Rata-rata/hari', align: 'right', render: r => fmtNum(r.level) },
        { key: 'forecast7', label: 'Forecast 7 hari', align: 'right', render: r => fmtNum(r.forecast7) },
        { key: 'forecast14', label: 'Forecast 14 hari', align: 'right', render: r => fmtNum(r.forecast14) },
        { key: 'range', label: 'Range 14 hari', align: 'right', render: r => `${fmtNum(r.low14)} – ${fmtNum(r.high14)}` },
      ]} rows={report.data} />}
    </Page>
  )
}

function ForecastSkuPage() {
  const report = useReport('skuForecast', true)
  return (
    <Page title="Forecast per SKU" note="Diurutkan dari forecast 14 hari terbesar. SKU dengan kurang dari 14 hari data tidak tampil.">
      <Loading report={report} />
      {report.data && <Table cols={[
        ...SKU_COLS,
        { key: 'level', label: 'Rata-rata/hari', align: 'right', render: r => fmtNum(r.level) },
        { key: 'forecast7', label: 'Forecast 7 hari', align: 'right', render: r => fmtNum(r.forecast7) },
        { key: 'forecast14', label: 'Forecast 14 hari', align: 'right', render: r => fmtNum(r.forecast14) },
        { key: 'range', label: 'Range 14 hari', align: 'right', render: r => `${fmtNum(r.low14)} – ${fmtNum(r.high14)}` },
      ]} rows={report.data} />}
    </Page>
  )
}

function SpikePage() {
  const report = useReport('movement', true)
  const d = report.data
  return (
    <Page title="Spike & Alert" note="Rata-rata 7 hari terakhir dibanding 28 hari sebelumnya. Naik ≥ 2x atau turun ≤ 0,5x, minimal 10 unit.">
      <Loading report={report} />
      {d && (
        <>
          {d.batchAlerts.length > 0 && d.batchAlerts.map(b => (
            <div key={b.direction} style={{ background:'#FFFBEB', border:'1px solid #FDE68A', borderRadius:8, padding:'9px 12px', fontSize:12.5 }}>
              <strong>Batch {b.direction === 'up' ? 'naik' : 'turun'}</strong>: {b.count} SKU bersamaan ({b.skus.join(', ')})
            </div>
          ))}
          <Table cols={[
            ...SKU_COLS,
            { key: 'dir', label: 'Arah', render: r => r.spike.direction === 'up' ? 'Naik' : 'Turun' },
            { key: 'ratio', label: 'Rasio', align: 'right', render: r => fmtRatio(r.spike.ratio) },
            { key: 'recent', label: 'Unit 7 hari', align: 'right', render: r => fmtNum(r.spike.recentUnits) },
          ]} rows={d.rows.filter(r => r.spike)} empty="Tidak ada SKU dengan spike." />
        </>
      )}
    </Page>
  )
}

function StokPage() {
  return (
    <Page title="Stok & Coverage" note="Belum tersedia.">
      <div style={{ fontSize:12.5, color:MP.textMuted, lineHeight:1.6 }}>
        Stok cukup berapa bulan butuh data stok dari PPIC. File Purchasing sekarang tidak membawa stok, jadi halaman ini belum bisa menghitung.
      </div>
    </Page>
  )
}

function FeaturePage({ id, label, status }) {
  if (!status?.hasData) {
    return (
      <Page title={label}>
        <div style={{ fontSize:12.5, color:MP.textMuted }}>Belum ada data. Import file dari menu Import Data dulu.</div>
      </Page>
    )
  }
  switch (id) {
    case 'ringkasan': return <RingkasanPage />
    case 'analisis-produk': return <MovementPage title={label} note="Semua SKU, diurutkan dari unit terbesar." filter={() => true} />
    case 'fast-moving': return <MovementPage title={label} note="SKU sepertiga teratas berdasarkan rata-rata unit per hari." filter={r => r.movement === 'fast'} />
    case 'slow-moving': return <MovementPage title={label} note="SKU sepertiga terbawah yang masih laku, dan SKU tanpa penjualan 56 hari (dead)." filter={r => r.movement === 'slow' || r.movement === 'dead'} />
    case 'pergerakan': return <PergerakanPage />
    case 'performa-sku': return <PerformaSkuPage />
    case 'forecast-brand': return <ForecastBrandPage />
    case 'forecast-sku': return <ForecastSkuPage />
    case 'spike-alert': return <SpikePage />
    case 'stok': return <StokPage />
    default: return null
  }
}

export default function PurchasingApp({ initialUser = null, onLogout = null } = {}) {
  const [user, setUser] = useState(initialUser)
  const [screen, setScreen] = useState('ringkasan')
  const [status, setStatus] = useState(null)

  const loadStatus = useCallback(() => {
    window.electronAPI.purchasing.status()
      .then(setStatus)
      .catch(() => setStatus({ hasData: false, meta: null }))
  }, [])

  useEffect(() => { if (user) loadStatus() }, [user, loadStatus])

  // A report over a full file takes seconds to build, and the database process
  // keeps each one once built (electron/purchasingOps.js). Asking for all of
  // them right after login, one at a time, means a page opened later finds its
  // report ready. A new import changes `status` and starts this again.
  useEffect(() => {
    if (!status?.hasData) return
    let alive = true
    ;(async () => {
      for (const name of PREWARM) {
        if (!alive) return
        await window.electronAPI.purchasing.report(name).catch(() => {})
      }
    })()
    return () => { alive = false }
  }, [status])

  if (!user) return <><Login onLogin={u => { setUser(u); setScreen('ringkasan') }} /></>

  const feature = FEATURES.find(f => f.id === screen)

  return (
    <div style={{ width:'100vw', height:'100vh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <div style={{ width:220, background:MP.sidebarBg, color:MP.sidebarText, display:'flex', flexDirection:'column', padding:'14px 10px', gap:2, overflow:'auto' }}>
        <div style={{ fontSize:13, fontWeight:600, color:'#F3F4F6', padding:'4px 10px 12px' }}>MarketPulse · Purchasing</div>
        {FEATURES.map(f => (
          <NavItem key={f.id} label={f.label} active={screen === f.id} onClick={() => setScreen(f.id)} />
        ))}
        <div style={{ flex:1 }} />
        <div style={{ fontSize:11, color:'#9CA3AF', padding:'6px 10px' }}>{user.name || user.username}</div>
        <Button variant="secondary" size="sm" onClick={() => { if (onLogout) onLogout(); else { setUser(null); setStatus(null) } }}>Keluar</Button>
      </div>
      <div style={{ flex:1, overflow:'auto', padding:'24px' }}>
        {screen === 'import'
          ? <ImportPage status={status} onImported={loadStatus} />
          : <FeaturePage id={screen} label={feature.label} status={status} />}
      </div>
    </div>
  )
}
