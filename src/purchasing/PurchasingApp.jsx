import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { MP, Card, Button, KPI, Badge, Icon } from '../components/ui/index.jsx'
import { Topbar } from '../components/ui/Sidebar.jsx'
import { DataTable } from '../components/ui/DataTable.jsx'
import Login from '../screens/Login.jsx'
import {
  PURCHASING_ICONS, BrandBarChart, BrandLineChart, SpikeBarChart, HorizontalSkuBarChart, brandColor,
  MOVEMENT_TONE, SPIKE_COLOR,
} from './PurchasingDesign.jsx'
import { pivotMonthly, brandOrderBars, forecastBars, spikeBars } from './chartData.mjs'
import { FEATURES, readCollapsed, writeCollapsed } from './navState.mjs'
import PurchasingSidebar from './PurchasingSidebar.jsx'

// The Purchasing install's shell. Only these pages exist in this build: the
// renderer never asks for a CRM screen, and the database process has no CRM
// operations to answer with (electron/purchasingOps.js).
// Page titles, subtitles and the sidebar categories live in navState.mjs.

// Built after login in this order: Ringkasan's two first, then the rest.
const PREWARM = ['summary', 'movement', 'skuPerformance', 'monthly', 'skuForecast', 'brandForecast']

const fmt = n =>(n == null ? '—' : Number(n).toLocaleString('id-ID'))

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
      <div style={{ fontSize:12.5, color:MP.textMuted, lineHeight:1.6, marginBottom:12 }}>
        Pilih file <code>.db</code> dari tim Admin. File yang tidak sesuai format ditolak, dan data yang sekarang tidak berubah.
        Akun login tidak ikut terhapus.
      </div>
      {status?.hasData && status.meta && (
        <div style={{ fontSize:12.5, marginBottom:12 }}>
          Data sekarang: {fmt(status.meta.orders)} order · {fmt(status.meta.items)} item · periode {status.meta.date_from} s/d {status.meta.date_to}
        </div>
      )}
      <Button variant="primary" size="sm" onClick={doImport} disabled={busy} icon={Icon.upload(13)}>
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

// Purchasing tables use the shared MarketPulse DataTable (components/ui/DataTable.jsx).
const Table = DataTable

// Section heading inside a page, CRM style (13px, semibold).
function SectionTitle({ children }) {
  return <div style={{ fontSize:13, fontWeight:600, color:MP.textPrimary }}>{children}</div>
}

// A chart inside a bordered card with the CRM padding.
function ChartCard({ title, children }) {
  return (
    <Card padding={14}>
      {title && <div style={{ fontSize:12, fontWeight:600, color:MP.textMuted, marginBottom:8 }}>{title}</div>}
      {children}
    </Card>
  )
}

// The CRM's KPI card, so Purchasing numbers look the same as CRM numbers.
function Stat({ label, value, sub }) {
  return (
    // Grid wrapper: the card fills the cell's full width and matches the tallest KPI's height.
    <div style={{ minWidth:0, flex:'1 1 0', display:'grid' }}>
      <KPI label={label} value={value} sub={sub} mono />
    </div>
  )
}

const SKU_COLS = [
  { key: 'sku', label: 'SKU' },
  { key: 'productName', label: 'Produk', wrap: true },
  { key: 'brand', label: 'Brand' },
]

function Loading({ report }) {
  if (report.loading) return <div style={{ fontSize:12.5, color:MP.textMuted }}>Memuat…</div>
  if (report.error) return <div style={{ fontSize:12.5, color:'#B91C1C' }}>{report.error}</div>
  return null
}

// Column stack used by every page. The header comes from the shell's Topbar.
function Stack({ children }) {
  return <div style={{ display:'flex', flexDirection:'column', gap:14 }}>{children}</div>
}

const shortSku = (s, max = 16) => (!s ? '—' : s.length > max ? s.slice(0, max - 1) + '…' : s)

function SkuFilterBar({ brand, onBrand, brands, search, onSearch, count }) {
  return (
    <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
      <select value={brand} onChange={e => onBrand(e.target.value)}
        style={{ height:32, padding:'0 10px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', fontSize:12.5, color:MP.textPrimary, outline:'none' }}>
        <option value="All">Brand: Semua</option>
        {brands.map(b => <option key={b} value={b}>Brand: {b}</option>)}
      </select>
      <input value={search} onChange={e => onSearch(e.target.value)}
        placeholder="Cari SKU atau nama produk…"
        style={{ height:32, minWidth:220, flex:'1 1 220px', maxWidth:360, padding:'0 10px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', fontSize:12.5, color:MP.textPrimary, outline:'none' }} />
      <span style={{ marginLeft:'auto', fontSize:12, color:MP.textMuted }}>{fmtNum(count)} SKU</span>
    </div>
  )
}

function MovementPage({ filter }) {
  const report = useReport('movement', true)
  const [brand, setBrand] = useState('All')
  const [search, setSearch] = useState('')

  const baseRows = useMemo(() => (report.data ? report.data.rows.filter(filter) : []), [report.data, filter])
  const brands = useMemo(() => [...new Set(baseRows.map(r => r.brand).filter(Boolean))].sort(), [baseRows])
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return baseRows.filter(r => {
      if (brand !== 'All' && r.brand !== brand) return false
      if (q && !(String(r.sku || '').toLowerCase().includes(q) || String(r.productName || '').toLowerCase().includes(q))) return false
      return true
    })
  }, [baseRows, brand, search])

  const top10 = useMemo(() => rows.slice(0, 10).map(r => ({
    label: shortSku(r.sku || r.productName),
    units: r.units || 0,
    brand: r.brand,
  })), [rows])

  const totalUnits = useMemo(() => rows.reduce((s, r) => s + (Number(r.units) || 0), 0), [rows])
  const avgVel = useMemo(() => (rows.length ? rows.reduce((s, r) => s + (Number(r.velocity) || 0), 0) / rows.length : 0), [rows])
  const spikeCount = useMemo(() => rows.filter(r => r.spike).length, [rows])

  return (
    <Stack>
      <Loading report={report} />
      {report.data && (
        <>
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <Stat label="Total SKU" value={fmtNum(rows.length)} sub={brand === 'All' ? 'Semua brand' : brand} />
            <Stat label="Total Unit" value={fmtNum(totalUnits)} />
            <Stat label="Rata-rata / Hari" value={fmtNum(avgVel)} sub="unit per SKU" />
            <Stat label="SKU Spike" value={fmtNum(spikeCount)} />
          </div>
          {top10.length > 0 && (
            <ChartCard title="Top 10 SKU berdasarkan unit keluar (warna mengikuti brand)">
              <HorizontalSkuBarChart
                data={top10}
                colorKey="brand"
                height={260}
                series={[{ dataKey: 'units', name: 'Unit keluar', color: MP.accent }]}
              />
            </ChartCard>
          )}
          <SkuFilterBar brand={brand} onBrand={setBrand} brands={brands} search={search} onSearch={setSearch} count={rows.length} />
          <Table cols={[
            ...SKU_COLS,
            { key: 'units', label: 'Unit', align: 'right', render: r => fmtNum(r.units) },
            { key: 'velocity', label: 'Rata-rata/hari', align: 'right', render: r => fmtNum(r.velocity) },
            { key: 'movement', label: 'Kelas', render: r => <Badge tone={MOVEMENT_TONE[r.movement] || 'neutral'}>{MOVEMENT_LABEL[r.movement] || r.movement}</Badge> },
            { key: 'spike', label: 'Spike', render: r => r.spike
              ? <span style={{ color: SPIKE_COLOR[r.spike.direction], fontWeight:600, fontFamily:MP.mono }}>{r.spike.direction === 'up' ? '▲' : '▼'} {fmtRatio(r.spike.ratio)}</span>
              : <span style={{ color:MP.textSubtle }}>—</span> },
          ]} rows={rows} />
        </>
      )}
    </Stack>
  )
}

function RingkasanPage() {
  const sum = useReport('summary', true)
  const mv = useReport('movement', true)
  const d = sum.data
  // Brand names as a list, so the KPI shows a count and wraps the list safely.
  const brandNames = d ? (d.byBrand || []).map(b => b.brand) : []
  return (
    <Stack>
      {d && <div style={{ fontSize:12, color:MP.textMuted }}>Data {d.meta.date_from} s/d {d.meta.date_to} · terakhir {d.lastDay || '—'}</div>}
      <Loading report={sum} />
      {d && (
        <>
          <EstimatedNote until={d.estimatedUntil} />
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <Stat label="Order" value={fmtNum(d.meta.orders)} />
            <Stat label="Item" value={fmtNum(d.meta.items)} />
            <Stat label="Brand" value={brandNames.length || '—'} sub={brandNames.join(', ')} />
          </div>
          <SectionTitle>Per brand (tanpa batal)</SectionTitle>
          {d.byBrand?.length > 0 && (
            <ChartCard>
              <BrandBarChart height={240} xKey="brand"
                data={brandOrderBars(d.byBrand)}
                colorKey="brand"
                series={[{ dataKey: 'orders', name: 'Order', color: MP.accent }]} />
            </ChartCard>
          )}
          <Table cols={[
            { key: 'brand', label: 'Brand' },
            { key: 'orders', label: 'Order', align: 'right', render: r => fmtNum(r.orders) },
            { key: 'amount', label: 'Nilai', align: 'right', render: r => fmtNum(r.amount) },
          ]} rows={d.byBrand} />
        </>
      )}
      {mv.data && (
        <>
          <SectionTitle>Alert</SectionTitle>
          {mv.data.batchAlerts.length === 0 && mv.data.spikes.length === 0 && <div style={{ fontSize:12.5, color:MP.textMuted }}>Tidak ada spike.</div>}
          {mv.data.batchAlerts.map(b => (
            <div key={b.direction} style={{ fontSize:12.5, color:b.direction === 'up' ? MP.accent : '#B45309' }}>
              Batch {b.direction === 'up' ? 'naik' : 'turun'}: {b.count} SKU bergerak bersamaan.
            </div>
          ))}
          <div style={{ fontSize:12.5, color:MP.textMuted }}>{mv.data.spikes.length} SKU dengan spike (lihat Spike & Alert).</div>
        </>
      )}
    </Stack>
  )
}

// Order files from before app 1.0.27 carried no product lines, so every order
// up to `until` counts as one unit of its main SKU.
function EstimatedNote({ until }) {
  if (!until) return null
  return (
    <div style={{ fontSize:12.5, color:'#B45309' }}>
      Sampai {until}, unit dihitung 1 per order (estimasi). Data order lama belum membawa rincian produk dan jumlahnya.
    </div>
  )
}

function PergerakanPage() {
  const report = useReport('monthly', true)
  const sum = useReport('summary', true)
  const pv = report.data ? pivotMonthly(report.data) : null
  return (
    <Stack>
      <Loading report={report} />
      {sum.data && <EstimatedNote until={sum.data.estimatedUntil} />}
      {pv && pv.data.length > 0 && (
        <ChartCard>
          <BrandLineChart xKey="month" height={260}
            data={pv.data}
            series={pv.brands.map((b, i) => ({ dataKey: b, name: b, color: brandColor(b, i) }))} />
        </ChartCard>
      )}
      {pv && <Table cols={[{ key: 'month', label: 'Bulan' }, ...pv.brands.map(b => ({ key: b, label: b, align: 'right', render: r => fmtNum(r[b]) }))]} rows={pv.data} />}
    </Stack>
  )
}

function PerformaSkuPage() {
  const report = useReport('skuPerformance', true)
  const sum = useReport('summary', true)
  const [brand, setBrand] = useState('All')
  const [search, setSearch] = useState('')
  const hasCancelled = sum.data?.byStatus.some(s => s.status === 'Dibatalkan')

  const baseRows = report.data || []
  const brands = useMemo(() => [...new Set(baseRows.map(r => r.brand).filter(Boolean))].sort(), [baseRows])
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return baseRows.filter(r => {
      if (brand !== 'All' && r.brand !== brand) return false
      if (q && !(String(r.sku || '').toLowerCase().includes(q) || String(r.productName || '').toLowerCase().includes(q))) return false
      return true
    })
  }, [baseRows, brand, search])

  const totals = useMemo(() => {
    let units = 0, shopee = 0, tiktok = 0
    for (const r of rows) {
      units += Number(r.units) || 0
      shopee += Number(r.shopeeUnits) || 0
      tiktok += Number(r.tiktokUnits) || 0
    }
    const mp = shopee + tiktok
    return { units, shopee, tiktok, shopeePct: mp ? shopee / mp : 0, tiktokPct: mp ? tiktok / mp : 0 }
  }, [rows])

  const top10 = useMemo(() => rows.slice(0, 10).map(r => ({
    label: shortSku(r.sku || r.productName),
    shopeeUnits: r.shopeeUnits || 0,
    tiktokUnits: r.tiktokUnits || 0,
  })), [rows])

  return (
    <Stack>
      {sum.data && !hasCancelled && (
        <div style={{ fontSize:12.5, color:'#B45309' }}>Data order batal belum tersedia, jadi kolom Batal 0%.</div>
      )}
      <Loading report={report} />
      {report.data && (
        <>
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <Stat label="Total SKU" value={fmtNum(rows.length)} />
            <Stat label="Total Unit" value={fmtNum(totals.units)} />
            <Stat label="Unit Shopee" value={fmtNum(totals.shopee)} sub={pct(totals.shopeePct)} />
            <Stat label="Unit TikTok Shop" value={fmtNum(totals.tiktok)} sub={pct(totals.tiktokPct)} />
          </div>
          {top10.length > 0 && (
            <ChartCard title="Top 10 SKU · Mix Shopee vs TikTok Shop">
              <HorizontalSkuBarChart
                data={top10}
                stackId="mp"
                height={260}
                series={[
                  { dataKey: 'shopeeUnits', name: 'Shopee', color: '#EA580C' },
                  { dataKey: 'tiktokUnits', name: 'TikTok Shop', color: '#0F172A' },
                ]}
              />
            </ChartCard>
          )}
          <SkuFilterBar brand={brand} onBrand={setBrand} brands={brands} search={search} onSearch={setSearch} count={rows.length} />
          <Table cols={[
            ...SKU_COLS,
            { key: 'units', label: 'Unit', align: 'right', render: r => fmtNum(r.units) },
            { key: 'orders', label: 'Order', align: 'right', render: r => fmtNum(r.orders) },
            { key: 'cancelRate', label: 'Batal', align: 'right', render: r => pct(r.cancelRate) },
            { key: 'shopeeUnits', label: 'Shopee', align: 'right', render: r => fmtNum(r.shopeeUnits) },
            { key: 'tiktokUnits', label: 'TikTok', align: 'right', render: r => fmtNum(r.tiktokUnits) },
          ]} rows={rows} />
        </>
      )}
    </Stack>
  )
}

function ForecastBrandPage() {
  const report = useReport('brandForecast', true)
  return (
    <Stack>
      <Loading report={report} />
      {report.data && report.data.length > 0 && (
        <ChartCard>
          <BrandBarChart height={240} xKey="brand"
            data={forecastBars(report.data)}
            series={[
              { dataKey: 'forecast7', name: 'Forecast 7 hari', color: MP.accent },
              { dataKey: 'forecast14', name: 'Forecast 14 hari', color: MP.seg.Active.fg },
            ]} />
        </ChartCard>
      )}
      {report.data && <Table cols={[
        { key: 'brand', label: 'Brand' },
        { key: 'level', label: 'Rata-rata/hari', align: 'right', render: r => fmtNum(r.level) },
        { key: 'forecast7', label: 'Forecast 7 hari', align: 'right', render: r => fmtNum(r.forecast7) },
        { key: 'forecast14', label: 'Forecast 14 hari', align: 'right', render: r => fmtNum(r.forecast14) },
        { key: 'range', label: 'Range 14 hari', align: 'right', render: r => `${fmtNum(r.low14)} – ${fmtNum(r.high14)}` },
      ]} rows={report.data} />}
    </Stack>
  )
}

function ForecastSkuPage() {
  const report = useReport('skuForecast', true)
  const [brand, setBrand] = useState('All')
  const [search, setSearch] = useState('')

  const baseRows = report.data || []
  const brands = useMemo(() => [...new Set(baseRows.map(r => r.brand).filter(Boolean))].sort(), [baseRows])
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return baseRows.filter(r => {
      if (brand !== 'All' && r.brand !== brand) return false
      if (q && !(String(r.sku || '').toLowerCase().includes(q) || String(r.productName || '').toLowerCase().includes(q))) return false
      return true
    })
  }, [baseRows, brand, search])

  const total7 = useMemo(() => rows.reduce((s, r) => s + (Number(r.forecast7) || 0), 0), [rows])
  const total14 = useMemo(() => rows.reduce((s, r) => s + (Number(r.forecast14) || 0), 0), [rows])
  const top10 = useMemo(() => rows.slice(0, 10).map(r => ({
    label: shortSku(r.sku || r.productName),
    forecast7: Math.round(r.forecast7 || 0),
    forecast14: Math.round(r.forecast14 || 0),
  })), [rows])

  return (
    <Stack>
      <Loading report={report} />
      {report.data && (
        <>
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <Stat label="Total SKU" value={fmtNum(rows.length)} />
            <Stat label="Total Forecast 7 Hari" value={fmtNum(total7)} sub="unit" />
            <Stat label="Total Forecast 14 Hari" value={fmtNum(total14)} sub="unit" />
          </div>
          {top10.length > 0 && (
            <ChartCard title="Top 10 SKU · Forecast kebutuhan 7 & 14 hari">
              <HorizontalSkuBarChart
                data={top10}
                height={270}
                series={[
                  { dataKey: 'forecast7', name: 'Forecast 7 hari', color: MP.accent },
                  { dataKey: 'forecast14', name: 'Forecast 14 hari', color: MP.seg.Active.fg },
                ]}
              />
            </ChartCard>
          )}
          <SkuFilterBar brand={brand} onBrand={setBrand} brands={brands} search={search} onSearch={setSearch} count={rows.length} />
          <Table cols={[
            ...SKU_COLS,
            { key: 'level', label: 'Rata-rata/hari', align: 'right', render: r => fmtNum(r.level) },
            { key: 'forecast7', label: 'Forecast 7 hari', align: 'right', render: r => fmtNum(r.forecast7) },
            { key: 'forecast14', label: 'Forecast 14 hari', align: 'right', render: r => fmtNum(r.forecast14) },
            { key: 'range', label: 'Range 14 hari', align: 'right', render: r => `${fmtNum(r.low14)} – ${fmtNum(r.high14)}` },
          ]} rows={rows} />
        </>
      )}
    </Stack>
  )
}

function SpikePage() {
  const report = useReport('movement', true)
  const d = report.data
  const bars = d ? spikeBars(d.rows) : []
  return (
    <Stack>
      <Loading report={report} />
      {d && (
        <>
          {d.batchAlerts.length > 0 && d.batchAlerts.map(b => (
            <div key={b.direction} style={{ background:'#FFFBEB', border:'1px solid #FDE68A', borderRadius:8, padding:'9px 12px', fontSize:12.5 }}>
              <strong>Batch {b.direction === 'up' ? 'naik' : 'turun'}</strong>: {b.count} SKU bersamaan ({b.skus.join(', ')})
            </div>
          ))}
          {bars.length > 0 && (
            <ChartCard title={`Rasio spike per SKU (garis putus-putus = 1x normal). ${bars.length} SKU terbesar.`}>
              <SpikeBarChart data={bars} height={260} />
              <div style={{ display:'flex', gap:14, marginTop:6, fontSize:11.5, color:MP.textMuted }}>
                <span><span style={{ color:MP.accent }}>■</span> Naik</span>
                <span><span style={{ color:'#B91C1C' }}>■</span> Turun</span>
              </div>
            </ChartCard>
          )}
          <Table cols={[
            ...SKU_COLS,
            { key: 'dir', label: 'Arah', render: r => (
              <span style={{ color: SPIKE_COLOR[r.spike.direction], fontWeight:600 }}>{r.spike.direction === 'up' ? 'Naik' : 'Turun'}</span>
            ) },
            { key: 'ratio', label: 'Rasio', align: 'right', render: r => fmtRatio(r.spike.ratio) },
            { key: 'recent', label: 'Unit 7 hari', align: 'right', render: r => fmtNum(r.spike.recentUnits) },
          ]} rows={d.rows.filter(r => r.spike)} empty="Tidak ada SKU dengan spike." />
        </>
      )}
    </Stack>
  )
}

// Stock states as the PPIC team will see them. Coverage is months of stock
// against the forecast; the bands are shown now so the page reads the same
// once stock data arrives.
const STOCK_STATES = [
  { label: 'Aman', tone: 'teal', hint: 'Coverage 2 bulan atau lebih' },
  { label: 'Tipis', tone: 'amber', hint: 'Coverage di bawah 2 bulan' },
  { label: 'Habis', tone: 'red', hint: 'Stok 0 dengan permintaan berjalan' },
]

function StokPage({ status }) {
  return (
    <Stack>
      <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
        <Stat label="SKU dengan stok" value="—" />
        <Stat label="Coverage rata-rata" value="—" />
        <Stat label="SKU tipis atau habis" value="—" />
      </div>
      <Card padding={16}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:8 }}>
          <span style={{ color:MP.textMuted, display:'inline-flex' }}>{PURCHASING_ICONS.stok}</span>
          <SectionTitle>Belum ada data stok</SectionTitle>
          <Badge tone="amber">Menunggu PPIC</Badge>
        </div>
        <div style={{ fontSize:12.5, color:MP.textMuted, lineHeight:1.6, marginBottom:12 }}>
          Coverage dihitung dari stok sekarang dibagi perkiraan permintaan per bulan. File Purchasing sekarang tidak membawa stok, jadi angka di atas belum bisa dihitung.
          Setelah file dengan data stok diimpor, halaman ini akan terisi.
        </div>
        <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
          {STOCK_STATES.map(s => (
            <span key={s.label} title={s.hint} style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
              <Badge tone={s.tone}>{s.label}</Badge>
              <span style={{ fontSize:11.5, color:MP.textMuted }}>{s.hint}</span>
            </span>
          ))}
        </div>
      </Card>
      <Table cols={[
        ...SKU_COLS,
        { key: 'stock', label: 'Stok', align: 'right' },
        { key: 'coverage', label: 'Coverage (bulan)', align: 'right' },
        { key: 'state', label: 'Status' },
      ]} rows={[]} empty="Tabel stok akan muncul setelah data stok tersedia." />
    </Stack>
  )
}

function FeaturePage({ id, status }) {
  if (!status?.hasData) {
    return (
      <Stack>
        <div style={{ fontSize:12.5, color:MP.textMuted }}>Belum ada data. Import file dari menu Import Data dulu.</div>
      </Stack>
    )
  }
  switch (id) {
    case 'ringkasan': return <RingkasanPage />
    case 'analisis-produk': return <MovementPage filter={() => true} />
    case 'fast-moving': return <MovementPage filter={r => r.movement === 'fast'} />
    case 'slow-moving': return <MovementPage filter={r => r.movement === 'slow' || r.movement === 'dead'} />
    case 'pergerakan': return <PergerakanPage />
    case 'performa-sku': return <PerformaSkuPage />
    case 'forecast-brand': return <ForecastBrandPage />
    case 'forecast-sku': return <ForecastSkuPage />
    case 'spike-alert': return <SpikePage />
    case 'stok': return <StokPage status={status} />
    default: return null
  }
}

export default function PurchasingApp({ initialUser = null, onLogout = null } = {}) {
  const [user, setUser] = useState(initialUser)
  const [screen, setScreen] = useState('ringkasan')
  const [status, setStatus] = useState(null)
  // Sidebar collapsed state, kept across restarts. Starts expanded if storage is unavailable.
  const [collapsed, setCollapsed] = useState(() => readCollapsed(typeof window !== 'undefined' ? window.localStorage : null))

  useEffect(() => {
    writeCollapsed(typeof window !== 'undefined' ? window.localStorage : null, collapsed)
  }, [collapsed])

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
  const title = screen === 'import' ? 'Import Data' : feature.label
  const note = screen === 'import'
    ? 'Pilih file .db dari tim Admin.'
    : feature.note

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <PurchasingSidebar
        screen={screen}
        onSelect={setScreen}
        collapsed={collapsed}
        onToggle={() => setCollapsed(c => !c)}
        userLabel={user.name || user.username}
        onLogout={() => { if (onLogout) onLogout(); else { setUser(null); setStatus(null) } }}
        hideImport
      />
      <div style={{ flex:1, minWidth:0, display:'flex', flexDirection:'column' }}>
        <Topbar title={title} subtitle={note} />
        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)' }}>
          {screen === 'import'
            ? <ImportPage status={status} onImported={loadStatus} />
            : <FeaturePage id={screen} status={status} />}
        </div>
      </div>
    </div>
  )
}
