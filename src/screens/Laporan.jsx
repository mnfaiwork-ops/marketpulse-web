import React, { useState } from 'react'
import { MP, Icon, Button, Card, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

// Local calendar date, not UTC — checkpoint contact timestamps are compared
// against these bounds using SQLite's 'localtime' modifier (see reports.js),
// so the bounds themselves must also be local or the "today" preset drifts
// a day off during the WIB early-morning hours (WIB is UTC+7).
function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function isoToday() {
  return localDateISO()
}

function isoNDaysAgo(n) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return localDateISO(d)
}

function formatDisplayDate(iso) {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  return `${parseInt(d,10)} ${months[parseInt(m,10)-1]} ${y}`
}

function Field({ label, children, hint }) {
  return (
    <label style={{ display:'flex', flexDirection:'column', gap:5 }}>
      <span style={{ fontSize:12.5, fontWeight:500, color:MP.textPrimary }}>{label}</span>
      {children}
      {hint && <span style={{ fontSize:11, color:MP.textMuted }}>{hint}</span>}
    </label>
  )
}

const inputStyle = {
  height: 36,
  border: '1px solid '+MP.border,
  borderRadius: 7,
  padding: '0 10px',
  fontSize: 13,
  fontFamily: MP.sans,
  outline: 'none',
  background: '#fff',
  color: MP.textPrimary,
  boxSizing: 'border-box',
  width: '100%',
}

export default function Laporan({ user, navigate, onLogout }) {
  const [form, setForm] = useState({
    startDate:   isoNDaysAgo(7),
    endDate:     isoToday(),
    brand:       '',
    marketplace: '',
    title:       'Laporan Onboarding Mingguan',
    preparedBy:  user.name || user.username || '',
    notes:       '',
  })
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)

  function set(key, val) {
    setForm(f => ({ ...f, [key]: val }))
    setResult(null)
  }

  async function handleGenerate() {
    if (!form.startDate || !form.endDate) return
    if (form.startDate > form.endDate) {
      setResult({ error: 'Tanggal mulai tidak boleh lebih dari tanggal akhir.' })
      return
    }
    setLoading(true)
    setResult(null)
    try {
      const res = await window.electronAPI.report.generatePdf({
        startDate:   form.startDate,
        endDate:     form.endDate,
        brand:       form.brand || undefined,
        marketplace: form.marketplace || undefined,
        title:       form.title,
        preparedBy:  form.preparedBy,
        notes:       form.notes,
      })
      if (!res.canceled) setResult(res)
    } catch(e) {
      setResult({ error: e.message })
    }
    setLoading(false)
  }

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="laporan" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar
          title="Laporan"
          subtitle="Generate PDF laporan onboarding mingguan"
        />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', gap:24, alignItems:'flex-start' }}>
          {/* Form card */}
          <Card padding={24} style={{ flex:'0 0 440px', display:'flex', flexDirection:'column', gap:18 }}>
            <div>
              <div style={{ fontSize:14, fontWeight:600, marginBottom:4 }}>Parameter Laporan</div>
              <div style={{ fontSize:12, color:MP.textMuted }}>Isi form lalu klik Generate PDF</div>
            </div>

            {/* Period */}
            <div style={{ display:'flex', flexDirection:'column', gap:5 }}>
              <span style={{ fontSize:12.5, fontWeight:500 }}>Periode Laporan</span>
              <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                <input type="date" value={form.startDate} onChange={e => set('startDate', e.target.value)}
                  style={{ ...inputStyle, flex:1 }} />
                <span style={{ fontSize:12, color:MP.textMuted, flexShrink:0 }}>s/d</span>
                <input type="date" value={form.endDate} onChange={e => set('endDate', e.target.value)}
                  style={{ ...inputStyle, flex:1 }} />
              </div>
              {form.startDate && form.endDate && (
                <span style={{ fontSize:11, color:MP.textMuted }}>
                  {formatDisplayDate(form.startDate)} – {formatDisplayDate(form.endDate)}
                </span>
              )}
            </div>

            {/* Brand + Marketplace */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap:12 }}>
              <Field label="Brand">
                <select value={form.brand} onChange={e => set('brand', e.target.value)}
                  style={{ ...inputStyle, cursor:'pointer' }}>
                  <option value="">Semua Brand</option>
                  <option value="Amura">Amura</option>
                  <option value="Reglow">Reglow</option>
                </select>
              </Field>
              <Field label="Marketplace">
                <select value={form.marketplace} onChange={e => set('marketplace', e.target.value)}
                  style={{ ...inputStyle, cursor:'pointer' }}>
                  <option value="">Semua Marketplace</option>
                  <option value="Shopee">Shopee</option>
                  <option value="TikTok Shop">TikTok Shop</option>
                </select>
              </Field>
            </div>

            {/* Title */}
            <Field label="Judul Laporan">
              <input type="text" value={form.title} onChange={e => set('title', e.target.value)}
                style={inputStyle} placeholder="Laporan Onboarding Mingguan" />
            </Field>

            {/* Prepared by */}
            <Field label="Dibuat Oleh" hint="Auto-filled dari akun yang login, bisa diubah">
              <input type="text" value={form.preparedBy} onChange={e => set('preparedBy', e.target.value)}
                style={inputStyle} placeholder="Nama staff" />
            </Field>

            {/* Notes */}
            <Field label="Catatan / Observasi" hint="Opsional — akan muncul di halaman pertama PDF">
              <textarea value={form.notes} onChange={e => set('notes', e.target.value)}
                rows={4} placeholder="Tulis observasi atau catatan khusus untuk laporan ini…"
                style={{ ...inputStyle, height:'auto', padding:'8px 10px', resize:'vertical', lineHeight:1.5 }} />
            </Field>

            {/* Result feedback */}
            {result && (
              result.error ? (
                <div style={{ background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, padding:'10px 14px', fontSize:12.5, color:'#B91C1C', display:'flex', alignItems:'flex-start', gap:8 }}>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" style={{ flexShrink:0, marginTop:1 }}><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                  {result.error}
                </div>
              ) : (
                <div style={{ background:MP.accentSoftBg, border:'1px solid '+MP.accent+'55', borderRadius:7, padding:'10px 14px', fontSize:12.5, color:MP.accent, display:'flex', alignItems:'flex-start', gap:8 }}>
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" style={{ flexShrink:0, marginTop:1 }}><path d="M3 8l4 4 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  <div>
                    <div style={{ fontWeight:600, marginBottom:3 }}>PDF berhasil disimpan!</div>
                    <div style={{ fontSize:11, color:MP.textMuted, wordBreak:'break-all' }}>{result.path}</div>
                  </div>
                </div>
              )
            )}

            <Button variant="primary" size="md" full disabled={loading || !form.startDate || !form.endDate}
              icon={loading ? undefined : <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3 11v2.5A1.5 1.5 0 0 0 4.5 15h7a1.5 1.5 0 0 0 1.5-1.5V11M8 1v8M8 9l-2.5-2.5M8 9l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>}
              onClick={handleGenerate}>
              {loading ? <><Spinner size={13} /><span style={{ marginLeft:8 }}>Membuat PDF…</span></> : 'Generate PDF'}
            </Button>
          </Card>

          {/* Preview / info card */}
          <div style={{ flex:1, display:'flex', flexDirection:'column', gap:16 }}>
            <Card padding={20}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:14 }}>Konten PDF</div>
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                {[
                  { num:'1', title:'Cover & Ringkasan', desc:'Judul, periode, brand, marketplace, dibuat oleh, tanggal cetak, ringkasan Onboarding + Repeat-Buyer + Follow Up' },
                  { num:'2', title:'Onboarding — Pelanggan Baru', desc:'CP1 · CP2 · CP3 — aktivitas checkpoint selama periode (bukan snapshot), coverage rate manual vs auto-skip, top agent' },
                  { num:'3', title:'Repeat-Buyer Cycle — Semua Pelanggan', desc:'Checkpoint yang berjalan ulang tiap ada order baru — struktur sama seperti Onboarding' },
                  { num:'4', title:'Follow Up — Segmentasi RFM', desc:'Breakdown status follow up manual (Terkirim, Sudah Respon, Berhasil Reorder, dll) + top agent periode ini' },
                  { num:'5', title:'Footer', desc:'"Generated by MarketPulse Desktop · [timestamp] · Confidential" di setiap halaman' },
                ].map(s => (
                  <div key={s.num} style={{ display:'flex', gap:12, alignItems:'flex-start' }}>
                    <div style={{ width:22, height:22, borderRadius:11, background:MP.accent, color:'#fff', fontSize:11, fontWeight:700, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>{s.num}</div>
                    <div>
                      <div style={{ fontSize:13, fontWeight:500, marginBottom:2 }}>{s.title}</div>
                      <div style={{ fontSize:12, color:MP.textMuted, lineHeight:1.4 }}>{s.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card padding={20} style={{ background:'#FFFBEB', border:'1px solid #FDE68A' }}>
              <div style={{ display:'flex', gap:10, alignItems:'flex-start' }}>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" style={{ flexShrink:0, marginTop:2 }}><circle cx="8" cy="8" r="6.5" stroke="#B45309" strokeWidth="1.4"/><path d="M8 5v3.5M8 10.5v.5" stroke="#B45309" strokeWidth="1.6" strokeLinecap="round"/></svg>
                <div>
                  <div style={{ fontSize:12.5, fontWeight:600, color:'#92400E', marginBottom:3 }}>PDF terkunci (read-only)</div>
                  <div style={{ fontSize:12, color:'#B45309', lineHeight:1.5 }}>
                    File PDF yang dihasilkan tidak dapat diedit atau disalin. Printing tetap diizinkan.
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
