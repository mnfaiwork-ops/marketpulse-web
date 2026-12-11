import React, { useState, useEffect } from 'react'
import { MP, Button, Card, KPI, Spinner, idr } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

// Which customers contacted at CP3 (or CP2) came back, and which used the CP3 voucher.
// Spec: 04 Specs Archive/marketpulse/specs/2026-10-10-redemption-performance-design.md

const BRANDS = ['Amura', 'Reglow']
const MARKETPLACES = [
  { value: 'All', label: 'Semua marketplace' },
  { value: 'Shopee', label: 'Shopee' },
  { value: 'TikTok Shop', label: 'TikTok Shop' },
]
const CHECKPOINTS = [
  { value: '3', label: 'CP3', sent: 'CP3 terkirim' },
  { value: '2', label: 'CP2', sent: 'CP2 terkirim' },
  { value: 'all', label: 'CP2 + CP3', sent: 'Kontak terkirim' },
]
// Same tiers as the Onboarding queue (PRIORITY_META in Onboarding.jsx).
const TYPES = {
  1: 'P1 · Order ke-2',
  2: 'P2 · Sudah 3+ order',
  3: 'P3 · Baru',
  4: 'P4 · Baru, jarang beli ulang',
}
const PRESETS = [
  { id: 'this-month', label: 'Bulan ini' },
  { id: 'last-month', label: 'Bulan lalu' },
  { id: 'last-3', label: '3 bulan terakhir' },
  { id: 'custom', label: 'Custom' },
]
const STATUS = {
  voucher:            { label: 'Pakai voucher CP3',        fg: '#0D9373', bg: '#E6F4EF' },
  reorder_untracked:  { label: 'Order lagi di TikTok, voucher tidak terlacak', fg: '#0E7490', bg: '#E0F2FE' },
  reorder_unknown:    { label: 'Order lagi, tidak bisa dinilai', fg: '#92400E', bg: '#FEF3C7' },
  reorder_no_voucher: { label: 'Order lagi, tanpa voucher CP3',  fg: '#374151', bg: '#F3F4F6' },
  pending:            { label: 'Belum order',              fg: '#6B7280', bg: '#F9FAFB' },
  none:               { label: 'Tidak order',              fg: '#B91C1C', bg: '#FEE2E2' },
}
const REASON = { no_data: 'data voucher belum ada' }
const ID_MONTHS = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']

function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function presetRange(id) {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth()
  if (id === 'last-month') return { start: localDateISO(new Date(y, m - 1, 1)), end: localDateISO(new Date(y, m, 0)) }
  if (id === 'last-3') return { start: localDateISO(new Date(y, m - 2, 1)), end: localDateISO(now) }
  return { start: localDateISO(new Date(y, m, 1)), end: localDateISO(now) }
}

// '2026-09-11' -> '11 Sep 2026'
function fmtDate(iso) {
  if (!iso) return '—'
  return `${Number(iso.slice(8, 10))} ${ID_MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`
}

// '2026-09' -> 'Sep 2026'
function fmtMonth(ym) {
  return `${ID_MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`
}

const fmtPct = v => (v == null ? '—' : v.toLocaleString('id-ID') + '%')
const fmtNum = v => (v == null ? '—' : v.toLocaleString('id-ID'))

const control = { padding:'6px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12.5, color:MP.textPrimary, outline:'none' }
const th = { textAlign:'right', padding:'7px 10px', color:MP.textMuted, fontWeight:600, fontSize:11.5, borderBottom:'1px solid '+MP.border, whiteSpace:'nowrap', background:'#fff', position:'sticky', top:0 }
const td = { textAlign:'right', padding:'6px 10px', borderBottom:'1px solid '+MP.border, fontFamily:MP.mono, fontSize:12, whiteSpace:'nowrap' }
const thL = { ...th, textAlign:'left' }
const tdL = { ...td, textAlign:'left', fontFamily:MP.sans }

function StatusBadge({ status, reason }) {
  const s = STATUS[status]
  return (
    <span style={{ fontSize:11.5, fontWeight:600, color:s.fg, background:s.bg, padding:'2px 7px', borderRadius:5, whiteSpace:'nowrap' }}>
      {s.label}{reason ? ` · ${REASON[reason]}` : ''}
    </span>
  )
}

function SettingsPanel({ onSaved, onClose }) {
  const [form, setForm] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    window.electronAPI.redemption.getSettings().then(setForm).catch(e => setError(e.message))
  }, [])

  async function save() {
    setSaving(true)
    setError('')
    try {
      const r = await window.electronAPI.redemption.saveSettings(form)
      if (r.error) setError(r.error)
      else onSaved()
    } catch (e) {
      setError(e.message)
    }
    setSaving(false)
  }

  if (!form) return <Card><Spinner /></Card>
  const num = (v) => (v === '' ? '' : Number(v))
  return (
    <Card style={{ display:'flex', flexDirection:'column', gap:12 }}>
      <div style={{ fontSize:13, fontWeight:600 }}>Pengaturan atribusi</div>
      <div style={{ display:'flex', gap:16, flexWrap:'wrap', fontSize:12.5 }}>
        {BRANDS.map(b => (
          <label key={b} style={{ display:'flex', flexDirection:'column', gap:4 }}>
            Nominal voucher CP3 {b} (Rp)
            <input type="number" style={control} value={form.nominal[b] ?? ''}
              onChange={e => setForm({ ...form, nominal: { ...form.nominal, [b]: num(e.target.value) } })} />
          </label>
        ))}
        <label style={{ display:'flex', flexDirection:'column', gap:4 }}>
          Jendela (hari)
          <input type="number" style={control} value={form.windowDays}
            onChange={e => setForm({ ...form, windowDays: num(e.target.value) })} />
        </label>
        <label style={{ display:'flex', flexDirection:'column', gap:4 }}>
          Toleransi (Rp)
          <input type="number" style={control} value={form.toleranceRp}
            onChange={e => setForm({ ...form, toleranceRp: num(e.target.value) })} />
        </label>
      </div>
      {error && <div style={{ fontSize:12.5, color:'#B91C1C' }}>{error}</div>}
      <div style={{ display:'flex', gap:8 }}>
        <Button variant="primary" size="md" disabled={saving} onClick={save}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        <Button variant="secondary" size="md" onClick={onClose}>Batal</Button>
      </div>
    </Card>
  )
}

export default function RedemptionPerformance({ user, navigate, onLogout }) {
  const [brand, setBrand] = useState('Amura')
  const [marketplace, setMarketplace] = useState('All')
  const [preset, setPreset] = useState('this-month')
  const [custom, setCustom] = useState(() => presetRange('this-month'))
  const [cs, setCs] = useState('All')
  const [checkpoint, setCheckpoint] = useState('3')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [statusFilter, setStatusFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [version, setVersion] = useState(0)
  const [notice, setNotice] = useState('')
  const [exporting, setExporting] = useState(false)

  const isAdmin = user?.role === 'Admin'
  const range = preset === 'custom' ? custom : presetRange(preset)
  const params = { brand, marketplace, start: range.start, end: range.end, cs, checkpoint, today: localDateISO() }
  const cpMeta = CHECKPOINTS.find(c => c.value === checkpoint)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    window.electronAPI.redemption.get(params)
      .then(r => {
        if (!alive) return
        if (r.error) { setError(r.error); setData(null) } else setData(r)
      })
      .catch(e => { if (alive) { setError(e.message); setData(null) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [brand, marketplace, range.start, range.end, cs, checkpoint, version])

  async function handleExport() {
    setExporting(true)
    setNotice('')
    try {
      const r = await window.electronAPI.redemption.exportXlsx(params)
      if (r.error) setNotice('Export gagal: ' + r.error)
      else if (r.saved) setNotice('Tersimpan di ' + r.path)
    } catch (e) {
      setNotice('Export gagal: ' + e.message)
    }
    setExporting(false)
  }

  const t = data?.totals
  const nominal = data?.settings?.nominal || {}
  const q = query.trim().toLowerCase()
  const customers = (data?.customers || []).filter(c =>
    (statusFilter === 'all' || c.status === statusFilter) && (!q || (c.username || '').toLowerCase().includes(q)))

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="redemption-performance" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar title="Redemption Performance" subtitle="Customer yang dikontak di CP2 atau CP3, order lagi, dan memakai voucher" />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          {/* Filters */}
          <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
            <select style={control} value={brand} onChange={e => { setBrand(e.target.value); setCs('All') }}>
              {BRANDS.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
            <select style={control} value={marketplace} onChange={e => setMarketplace(e.target.value)}>
              {MARKETPLACES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            <select style={control} value={checkpoint} onChange={e => { setCheckpoint(e.target.value); setCs('All') }}>
              {CHECKPOINTS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <span style={{ fontSize:12.5, color:MP.textMuted }}>dikirim</span>
            <select style={control} value={preset} onChange={e => setPreset(e.target.value)}>
              {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            {preset === 'custom' && (
              <>
                <input type="date" style={control} value={custom.start} onChange={e => setCustom({ ...custom, start: e.target.value })} />
                <span style={{ fontSize:12.5, color:MP.textMuted }}>s/d</span>
                <input type="date" style={control} value={custom.end} onChange={e => setCustom({ ...custom, end: e.target.value })} />
              </>
            )}
            <select style={control} value={cs} onChange={e => setCs(e.target.value)}>
              <option value="All">Semua CS</option>
              {(data?.byCs || []).map(c => <option key={c.cs} value={c.cs}>{c.cs}</option>)}
            </select>
            <span style={{ flex:1 }} />
            {loading && <Spinner />}
            {isAdmin && <Button variant="secondary" size="md" onClick={() => setShowSettings(s => !s)}>Pengaturan</Button>}
            <Button variant="primary" size="md" disabled={exporting || !data || !data.customers.length} onClick={handleExport}>
              {exporting ? 'Mengekspor…' : 'Export xlsx'}
            </Button>
          </div>

          {notice && <div style={{ fontSize:12.5, color:MP.textMuted }}>{notice}</div>}

          {showSettings && isAdmin && (
            <SettingsPanel onClose={() => setShowSettings(false)}
              onSaved={() => { setShowSettings(false); setVersion(v => v + 1) }} />
          )}

          {error && (
            <div style={{ background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, padding:'10px 14px', fontSize:12.5, color:'#B91C1C' }}>
              {error}
            </div>
          )}

          {data && data.coverage.map(c => (
            <div key={c.marketplace} style={{ background:'#FFFBEB', border:'1px solid #FDE68A', borderRadius:7, padding:'10px 14px', fontSize:12.5, color:'#92400E' }}>
              {fmtNum(c.orders)} order {c.marketplace} ({fmtDate(c.minDate)} – {fmtDate(c.maxDate)}) belum punya data voucher
              karena di-upload sebelum fitur ini. Upload ulang file order periode itu supaya kolom voucher terisi.
            </div>
          ))}

          {data && t.sent === 0 && (
            <Card><div style={{ fontSize:13, color:MP.textMuted }}>Belum ada {cpMeta.label} terkirim di periode ini.</div></Card>
          )}

          {data && t.sent > 0 && (
            <>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(190px, 1fr))', gap:12 }}>
                <KPI label={cpMeta.sent} value={fmtNum(t.sent)} sub={`Shopee ${fmtNum(t.sentShopee)} · TikTok ${fmtNum(t.sentTiktok)}`} />
                <KPI label={`Order lagi ≤ ${data.settings.windowDays} hari`} value={fmtNum(t.reordered)} sub={fmtPct(t.reorderRate) + ' dari terkirim'} />
                <KPI label="Pakai voucher CP3 (Shopee)" value={fmtNum(t.voucher)} sub={fmtPct(t.voucherRate) + ' dari terkirim Shopee'} />
                <KPI label="Order lagi di TikTok" value={fmtNum(t.reorderUntracked)} sub={fmtPct(t.untrackedRate) + ' dari terkirim TikTok, voucher tidak terlacak'} />
                <KPI label="GMV order lagi" value={idr(t.gmvReorder)} sub={'dari order bervoucher CP3 ' + idr(t.gmvVoucher)} />
              </div>
              <div style={{ fontSize:11.5, color:MP.textMuted, lineHeight:1.5 }}>
                Voucher CP3 dikenali dari nominalnya ({Object.entries(nominal).map(([b, v]) => `${b} ${idr(v)}`).join(', ')}).
                Voucher toko publik dengan nominal yang sama ikut terhitung. Pemakaian voucher hanya bisa dicek di Shopee:
                export pesanan dan export finance TikTok tidak mencatat voucher toko, jadi order lagi di TikTok dihitung sebagai order lagi saja.
                {checkpoint !== '3' && ' Voucher baru dikirim di CP3, jadi untuk kontak CP2 yang dibaca adalah order laginya. Satu order hanya dihitung untuk kontak terakhir sebelum order itu.'}
              </div>

              <Card padding={0}>
                <div style={{ padding:'12px 16px', fontSize:13, fontWeight:600 }}>Per tipe customer</div>
                <div style={{ overflow:'auto' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead><tr>
                      <th style={thL}>Tipe</th><th style={th}>Terkirim</th><th style={th}>Order lagi</th><th style={th}>%</th>
                      <th style={th}>Pakai voucher (Shopee)</th><th style={th}>Order lagi TikTok</th>
                      <th style={th}>GMV order lagi</th><th style={th}>GMV per kontak</th>
                    </tr></thead>
                    <tbody>
                      {data.byType.map(p => (
                        <tr key={p.priority}>
                          <td style={tdL}>{TYPES[p.priority]}</td>
                          <td style={td}>{fmtNum(p.sent)}</td>
                          <td style={td}>{fmtNum(p.reordered)}</td>
                          <td style={td}>{fmtPct(p.reorderRate)}</td>
                          <td style={td}>{fmtNum(p.voucher)}</td>
                          <td style={td}>{fmtNum(p.reorderUntracked)}</td>
                          <td style={td}>{idr(p.gmvReorder)}</td>
                          <td style={td}>{idr(Math.round(p.gmvReorder / p.sent))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card padding={0}>
                <div style={{ padding:'12px 16px', fontSize:13, fontWeight:600 }}>Per bulan {cpMeta.label} dikirim</div>
                <div style={{ overflow:'auto' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead><tr>
                      <th style={thL}>Bulan</th><th style={thL}>Marketplace</th><th style={th}>Terkirim</th>
                      <th style={th}>Order lagi</th><th style={th}>Pakai voucher (Shopee)</th><th style={th}>Order lagi TikTok</th>
                      <th style={th}>Tidak bisa dinilai</th><th style={th}>Belum order</th><th style={thL}>Jendela</th>
                    </tr></thead>
                    <tbody>
                      {data.byMonth.map(m => (
                        <tr key={m.month + m.marketplace}>
                          <td style={tdL}>{fmtMonth(m.month)}</td>
                          <td style={tdL}>{m.marketplace}</td>
                          <td style={td}>{fmtNum(m.sent)}</td>
                          <td style={td}>{fmtNum(m.reordered)} · {fmtPct(m.reorderRate)}</td>
                          <td style={td}>{fmtNum(m.voucher)}</td>
                          <td style={td}>{fmtNum(m.reorderUntracked)}</td>
                          <td style={td}>{fmtNum(m.reorderUnknown)}</td>
                          <td style={td}>{fmtNum(m.pending)}</td>
                          <td style={tdL}>{m.windowOpen ? `berjalan s/d ${fmtDate(m.windowClosesOn)}` : 'selesai'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card padding={0}>
                <div style={{ padding:'12px 16px', fontSize:13, fontWeight:600 }}>Per CS</div>
                <div style={{ overflow:'auto' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead><tr>
                      <th style={thL}>CS</th><th style={th}>Terkirim</th><th style={th}>Order lagi</th><th style={th}>%</th>
                      <th style={th}>Pakai voucher (Shopee)</th><th style={th}>Order lagi TikTok</th>
                    </tr></thead>
                    <tbody>
                      {data.byCs.map(c => (
                        <tr key={c.cs}>
                          <td style={tdL}>{c.cs}</td>
                          <td style={td}>{fmtNum(c.sent)}</td>
                          <td style={td}>{fmtNum(c.reordered)}</td>
                          <td style={td}>{fmtPct(c.reorderRate)}</td>
                          <td style={td}>{fmtNum(c.voucher)}</td>
                          <td style={td}>{fmtNum(c.reorderUntracked)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card padding={0}>
                <div style={{ padding:'12px 16px', display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                  <div style={{ fontSize:13, fontWeight:600, flex:1 }}>Daftar customer ({fmtNum(customers.length)})</div>
                  <select style={control} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                    <option value="all">Semua status</option>
                    {Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
                  </select>
                  <input style={control} placeholder="Cari username" value={query} onChange={e => setQuery(e.target.value)} />
                </div>
                <div style={{ overflow:'auto', maxHeight:520 }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead><tr>
                      <th style={thL}>Username</th><th style={thL}>Tipe</th><th style={thL}>MP</th><th style={thL}>CS</th><th style={thL}>Kontak</th>
                      <th style={thL}>Order berikut</th><th style={th}>Jarak</th><th style={th}>Voucher terdeteksi</th>
                      <th style={thL}>Status</th><th style={th}>Nilai order</th>
                    </tr></thead>
                    <tbody>
                      {customers.slice(0, 500).map(c => (
                        <tr key={c.journeyId + '-' + c.cp}>
                          <td style={tdL}>{c.username}</td>
                          <td style={tdL}>P{c.priority}</td>
                          <td style={tdL}>{c.marketplace}</td>
                          <td style={tdL}>{c.cs || '—'}</td>
                          <td style={tdL}>CP{c.cp} · {fmtDate(c.sentAt)}</td>
                          <td style={tdL}>{c.orderDate ? fmtDate(c.orderDate) : '—'}</td>
                          <td style={td}>{c.daysAfter == null ? '—' : c.daysAfter + ' hr'}</td>
                          <td style={td}>{c.detectedVoucher == null ? '—' : idr(c.detectedVoucher)}</td>
                          <td style={tdL}><StatusBadge status={c.status} reason={c.reason} /></td>
                          <td style={td}>{c.amount == null ? '—' : idr(c.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {customers.length > 500 && (
                    <div style={{ padding:'10px 16px', fontSize:12, color:MP.textMuted }}>
                      Menampilkan 500 dari {fmtNum(customers.length)}. Pakai Export xlsx untuk daftar lengkap.
                    </div>
                  )}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
