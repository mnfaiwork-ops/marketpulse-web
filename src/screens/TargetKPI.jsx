import React, { useEffect, useState } from 'react'
import { MP, Card, Button, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

const METRIC_LABELS = {
  onboarding_contacts: 'Onboarding Reach Out',
  followup_contacts:   'Follow Up Reach Out',
  redemption_rate:     'Voucher Redemption Retention',
  voucher_floor:       'Lantai volume voucher',
}

const UNIT_BY_METRIC = {
  onboarding_contacts: 'count',
  followup_contacts:   'count',
  redemption_rate:     'percent',
  voucher_floor:       'count',
}

const EMPTY = {
  username: '*',
  metric: 'onboarding_contacts',
  brand: 'All',
  marketplace: 'All',
  periodStart: '',
  periodEnd: '',
  targetValue: '',
}

export default function TargetKPI({ user, navigate, onLogout }) {
  const [rows, setRows] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [templates, setTemplates] = useState([])
  const [templateMsg, setTemplateMsg] = useState('')

  useEffect(() => {
    window.electronAPI.kpi.listTemplates().then(setTemplates).catch(() => setTemplates([]))
  }, [])

  async function applyTemplate(id) {
    setTemplateMsg('')
    try {
      const r = await window.electronAPI.kpi.applyTemplate({ id, createdBy: user?.username || null })
      setTemplateMsg(r.added
        ? `${r.added} target ditambahkan${r.skipped ? `, ${r.skipped} sudah ada` : ''}.`
        : 'Semua target dari template ini sudah ada.')
      await load()
    } catch (e) {
      setTemplateMsg(e.message || String(e))
    }
  }

  async function load() {
    setLoading(true)
    setRows(await window.electronAPI.kpi.listTargets({}))
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  async function submit() {
    setError('')
    try {
      await window.electronAPI.kpi.addTarget({
        ...form,
        unit: UNIT_BY_METRIC[form.metric],
        targetValue: Number(form.targetValue),
        createdBy: user?.username || null,
      })
      setForm(EMPTY)
      await load()
    } catch (e) {
      setError(e.message || String(e))
    }
  }

  const field = (key, props = {}) => (
    <input
      value={form[key]}
      onChange={e => setForm({ ...form, [key]: e.target.value })}
      style={{ padding:'7px 9px', border:'1px solid '+MP.border, borderRadius:6, fontSize:12.5, fontFamily:MP.sans, width:'100%' }}
      {...props}
    />
  )

  return (
    // Every other screen owns the full window and renders the sidebar itself.
    // This one used to render a bare padded div, so opening Target KPI replaced
    // the navigation with nothing and left no way back out.
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="target-kpi" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar title="Target KPI" subtitle="Target per CS, per metrik, per periode" />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)' }}>
          <p style={{ fontSize:12.5, color:MP.textMuted, margin:'0 0 18px', maxWidth:620 }}>
            Target tidak pernah ditimpa. Periode baru = baris baru, jadi chart periode lama tetap memakai target yang berlaku saat itu.
            Pakai <code>*</code> di kolom CS untuk target seluruh tim.
          </p>

          {templates.map(t => (
            <Card key={t.id} padding={14} style={{ marginBottom:18, maxWidth:620, display:'flex', alignItems:'center', gap:12, flexWrap:'wrap' }}>
              <div style={{ flex:1, minWidth:240 }}>
                <div style={{ fontSize:13, fontWeight:600 }}>Template {t.label}</div>
                <div style={{ fontSize:11.5, color:MP.textMuted, marginTop:2 }}>
                  {t.rows} target sesuai tracker, {t.periodStart} sampai {t.periodEnd}. Target yang sudah ada tidak diubah.
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={() => applyTemplate(t.id)}>Isi dari template</Button>
              {templateMsg && <div style={{ flexBasis:'100%', fontSize:12, color:MP.textMuted }}>{templateMsg}</div>}
            </Card>
          ))}

          <Card padding={16} style={{ marginBottom:20 }}>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap:10, alignItems:'end' }}>
              <label style={{ fontSize:11.5, color:MP.textMuted }}>CS (username / *){field('username')}</label>
              <label style={{ fontSize:11.5, color:MP.textMuted }}>Metrik
                <select
                  value={form.metric}
                  onChange={e => setForm({ ...form, metric: e.target.value })}
                  style={{ padding:'7px 9px', border:'1px solid '+MP.border, borderRadius:6, fontSize:12.5, width:'100%' }}>
                  {Object.entries(METRIC_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label style={{ fontSize:11.5, color:MP.textMuted }}>Mulai (YYYY-MM){field('periodStart', { placeholder:'2026-09' })}</label>
              <label style={{ fontSize:11.5, color:MP.textMuted }}>Selesai (YYYY-MM){field('periodEnd', { placeholder:'2026-12' })}</label>
              <label style={{ fontSize:11.5, color:MP.textMuted }}>
                Target {UNIT_BY_METRIC[form.metric] === 'percent' ? '(%)' : '(jumlah)'}
                {field('targetValue', { inputMode:'decimal' })}
              </label>
              <Button onClick={submit}>Tambah</Button>
            </div>
            {error && <div style={{ marginTop:10, fontSize:12, color:'#B91C1C' }}>{error}</div>}
          </Card>

          <Card padding={0}>
            {loading ? <div style={{ padding:20 }}><Spinner /></div> : (
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead>
                  <tr style={{ textAlign:'left', color:MP.textMuted, fontSize:11.5 }}>
                    {['Periode','CS','Metrik','Target','Brand','Marketplace','Dibuat oleh'].map(h => (
                      <th key={h} style={{ padding:'10px 12px', borderBottom:'1px solid '+MP.border, fontWeight:500 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && (
                    <tr><td colSpan={7} style={{ padding:'16px 12px', color:MP.textMuted }}>Belum ada target.</td></tr>
                  )}
                  {rows.map(r => (
                    <tr key={r.id}>
                      <td style={{ padding:'9px 12px', borderBottom:'1px solid '+MP.border, fontFamily:MP.mono }}>{r.period_start} → {r.period_end}</td>
                      <td style={{ padding:'9px 12px', borderBottom:'1px solid '+MP.border }}>{r.username === '*' ? 'Tim' : r.username}</td>
                      <td style={{ padding:'9px 12px', borderBottom:'1px solid '+MP.border }}>{METRIC_LABELS[r.metric] || r.metric}</td>
                      <td style={{ padding:'9px 12px', borderBottom:'1px solid '+MP.border, fontFamily:MP.mono }}>
                        {r.unit === 'percent' ? `${r.target_value}%` : r.target_value.toLocaleString('id-ID')}
                      </td>
                      <td style={{ padding:'9px 12px', borderBottom:'1px solid '+MP.border }}>{r.brand}</td>
                      <td style={{ padding:'9px 12px', borderBottom:'1px solid '+MP.border }}>{r.marketplace}</td>
                      <td style={{ padding:'9px 12px', borderBottom:'1px solid '+MP.border, color:MP.textMuted }}>{r.created_by || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
