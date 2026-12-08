import React, { useState } from 'react'
import { MP, Button, Card, Spinner } from '../components/ui/index.jsx'

const fmt = n => Number(n || 0).toLocaleString('id-ID')

function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const inputStyle = {
  height: 34, border: '1px solid ' + MP.border, borderRadius: 7, padding: '0 10px',
  fontSize: 13, fontFamily: MP.sans, outline: 'none', background: '#fff',
  color: MP.textPrimary, boxSizing: 'border-box',
}

// Admin-only. The Purchasing file is built here, from the merged data, and is
// sent to Team Purchasing by the admin; CS machines never produce it.
export default function PurchasingExport({ user }) {
  const [purRange, setPurRange] = useState({ dateFrom: '2024-01-01', dateTo: localDateISO() })
  const [purExporting, setPurExporting] = useState(false)
  const [purResult, setPurResult] = useState(null)
  // Cancelled orders go out by default: the Purchasing reports already leave
  // them out of units, and keeping them is what gives Performa per SKU its
  // cancel rate.
  const [purFilter, setPurFilter] = useState({ brands: [], excludeCancelled: false })
  const [purPreview, setPurPreview] = useState(null)

  // Purchasing gets sales and product movement only; the file is built and
  // checked by db/purchasingExport.js, so this screen does not filter anything.
  function purFilterArgs() {
    return {
      dateFrom: purRange.dateFrom,
      dateTo: purRange.dateTo,
      brands: purFilter.brands,
      excludeStatuses: purFilter.excludeCancelled ? ['Dibatalkan'] : [],
    }
  }

  async function handlePurchasingPreview() {
    setPurPreview(await window.electronAPI.purchasing.preview(purFilterArgs()))
  }

  async function handlePurchasingExport() {
    setPurExporting(true)
    setPurResult(null)
    try {
      const r = await window.electronAPI.purchasing.export({
        ...purFilterArgs(),
        exportedBy: user.username,
      })
      if (!r.canceled) setPurResult(r)
    } catch (e) {
      setPurResult({ error: e.message })
    }
    setPurExporting(false)
  }

  return (
    <Card padding={16} style={{ maxWidth: 640 }}>
      <div style={{ fontSize:13, fontWeight:600, marginBottom:4 }}>Export Data untuk Purchasing</div>
                <div style={{ fontSize:12, color:MP.textMuted, marginBottom:10, lineHeight:1.5 }}>
                  File terpisah untuk Team Purchasing: order dan produk saja. Tidak ada data customer, CS, atau performa.
                </div>
                <div style={{ display:'flex', gap:8, alignItems:'center', marginBottom:10 }}>
                  <input type="date" value={purRange.dateFrom} style={{ ...inputStyle, width:150, fontSize:12 }}
                    onChange={e => setPurRange(r => ({ ...r, dateFrom: e.target.value }))} />
                  <span style={{ fontSize:12, color:MP.textMuted }}>s/d</span>
                  <input type="date" value={purRange.dateTo} style={{ ...inputStyle, width:150, fontSize:12 }}
                    onChange={e => setPurRange(r => ({ ...r, dateTo: e.target.value }))} />
                </div>
                <div style={{ display:'flex', gap:12, alignItems:'center', flexWrap:'wrap', marginBottom:10, fontSize:12.5 }}>
                  {['Amura', 'Reglow'].map(b => (
                    <label key={b} style={{ display:'flex', gap:5, alignItems:'center' }}>
                      <input type="checkbox" checked={purFilter.brands.includes(b)}
                        onChange={e => setPurFilter(f => ({ ...f, brands: e.target.checked ? [...f.brands, b] : f.brands.filter(x => x !== b) }))} />
                      {b}
                    </label>
                  ))}
                  <label style={{ display:'flex', gap:5, alignItems:'center' }}>
                    <input type="checkbox" checked={purFilter.excludeCancelled}
                      onChange={e => setPurFilter(f => ({ ...f, excludeCancelled: e.target.checked }))} />
                    Tanpa order batal
                  </label>
                </div>
                <div style={{ display:'flex', gap:8 }}>
                  <Button variant="secondary" size="sm" onClick={handlePurchasingPreview}>Lihat isi dulu</Button>
                  <Button variant="primary" size="sm" onClick={handlePurchasingExport} disabled={purExporting}>
                    {purExporting ? <><Spinner size={13} /><span style={{ marginLeft:8 }}>Menyimpan…</span></> : 'Export untuk Purchasing'}
                  </Button>
                </div>
                {purPreview?.error && (
                  <div style={{ marginTop:10, fontSize:12.5, color:'#B91C1C' }}>{purPreview.error}</div>
                )}
                {purPreview && !purPreview.error && (
                  <div style={{ marginTop:10, fontSize:12.5, background:'#F9FAFB', border:'1px solid '+MP.border, borderRadius:7, padding:'9px 12px' }}>
                    <div style={{ fontWeight:600, marginBottom:4 }}>{fmt(purPreview.orders)} order · {fmt(purPreview.items)} item</div>
                    {purPreview.byBrand.map(b => (
                      <div key={b.brand} style={{ color:MP.textMuted }}>{b.brand}: {fmt(b.orders)} order</div>
                    ))}
                    <div style={{ color:MP.textMuted, marginTop:4 }}>
                      Status: {purPreview.byStatus.map(x => `${x.status} ${fmt(x.orders)}`).join(' · ') || '—'}
                    </div>
                  </div>
                )}
                {purResult?.error && (
                  <div style={{ marginTop:10, background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, padding:'9px 12px', fontSize:12.5, color:'#B91C1C' }}>
                    {purResult.error}
                  </div>
                )}
                {purResult?.saved && (
                  <div style={{ marginTop:10, background:MP.accentSoftBg, border:'1px solid '+MP.accent+'55', borderRadius:7, padding:'9px 12px', fontSize:12.5 }}>
                    <div style={{ fontWeight:600, color:MP.accent, marginBottom:4 }}>
                      File tersimpan · {fmt(purResult.counts.orders)} order · {fmt(purResult.counts.items)} item
                    </div>
                    <div style={{ color:MP.textMuted, wordBreak:'break-all', marginBottom:6 }}>{purResult.path}</div>
                    <div style={{ color: purResult.check.ok ? MP.textPrimary : '#B91C1C' }}>
                      {purResult.check.ok ? 'Cek isi: hanya tabel dan kolom yang diizinkan.' : 'Cek isi GAGAL: ' + purResult.check.problems.join('; ')}
                    </div>
                  </div>
                )}
    </Card>
  )
}
