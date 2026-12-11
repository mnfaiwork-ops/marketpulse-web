import React, { useState, useEffect, useRef } from 'react'
import { MP, Icon, Badge, SegmentBadge, BrandBadge, Button, Card, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { FIELD_GROUPS, FIELD_BY_ID, OPERATORS, PRESET_SEGMENTS, mkCond } from '../utils/segmentFields.js'
import { UPSIDE_LISTS } from '../utils/cltvUpside.mjs'
import { useViewport, cols } from '../hooks/useViewport.js'

const uid = () => 'c' + Math.random().toString(36).slice(2, 9)

// ── Toast (local — same pattern as Onboarding.jsx/Customers.jsx) ─────────────
function Toast({ message, onClose }) {
  if (!message) return null
  return (
    <div style={{
      position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
      background: '#1F2937', color: '#F9FAFB', borderRadius: 10,
      padding: '12px 20px', fontSize: 13, fontWeight: 500,
      boxShadow: '0 4px 20px rgba(0,0,0,0.25)', zIndex: 9999,
      display: 'flex', alignItems: 'center', gap: 12, whiteSpace: 'nowrap',
    }}>
      {message}
      <button onClick={onClose} style={{ background:'none', border:'none', color:'#9CA3AF', cursor:'pointer', padding:0, fontSize:14, lineHeight:1 }}>×</button>
    </div>
  )
}

// ── MultiSelectField — checkbox-list dropdown for `multi` fields ─────────────
function MultiSelectField({ value = [], onChange, options = [], loading, placeholder }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    function onDocClick(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  useEffect(() => { if (!open) setQuery('') }, [open])

  function toggle(v) {
    onChange(value.includes(v) ? value.filter(x => x !== v) : [...value, v])
  }

  const filteredOptions = query.trim()
    ? options.filter(o => o.label.toLowerCase().includes(query.trim().toLowerCase()))
    : options

  return (
    <div ref={ref} style={{ position:'relative', flex:1, minWidth:0 }}>
      <div onClick={() => setOpen(o => !o)}
        style={{ minHeight:34, padding:'5px 8px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', display:'flex', flexWrap:'wrap', alignItems:'center', gap:5, cursor:'pointer' }}>
        {value.length === 0 && <span style={{ fontSize:12, color:MP.textSubtle, padding:'0 2px' }}>{loading ? 'Memuat…' : (placeholder || 'Pilih nilai...')}</span>}
        {value.map(v => (
          <span key={v} style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'2px 6px 2px 8px', borderRadius:6, background:MP.accentSoftBg, color:MP.accent, fontSize:11, fontWeight:500 }}>
            {v}
            <span onClick={e => { e.stopPropagation(); toggle(v) }} style={{ cursor:'pointer', display:'inline-flex' }}>{Icon.x(9)}</span>
          </span>
        ))}
        <span style={{ marginLeft:'auto', color:MP.textSubtle, display:'inline-flex' }}>{Icon.chevron(11)}</span>
      </div>
      {open && (
        <div style={{ position:'absolute', zIndex:20, top:'calc(100% + 4px)', left:0, right:0, background:'#fff', border:'1px solid '+MP.border, borderRadius:8, boxShadow:'0 8px 24px rgba(15,23,42,0.12)', display:'flex', flexDirection:'column' }}>
          {!loading && options.length > 8 && (
            <div style={{ padding:4, borderBottom:'1px solid '+MP.border }} onClick={e => e.stopPropagation()}>
              <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari produk..."
                style={{ width:'100%', height:30, padding:'0 8px', borderRadius:6, border:'1px solid '+MP.border, fontSize:12, outline:'none', boxSizing:'border-box' }} />
            </div>
          )}
          <div style={{ maxHeight:220, overflow:'auto', padding:4 }}>
            {loading && <div style={{ padding:'10px 8px', fontSize:12, color:MP.textMuted, textAlign:'center' }}>Memuat…</div>}
            {!loading && filteredOptions.length === 0 && <div style={{ padding:'10px 8px', fontSize:12, color:MP.textMuted, textAlign:'center' }}>{options.length === 0 ? 'Tidak ada data' : 'Tidak ditemukan'}</div>}
            {!loading && filteredOptions.map(o => (
            <div key={o.value} onClick={() => toggle(o.value)}
              style={{ display:'flex', alignItems:'center', gap:8, padding:'6px 8px', borderRadius:6, fontSize:12.5, cursor:'pointer', background: value.includes(o.value) ? MP.accentSoftBg : 'transparent' }}>
              <span style={{ width:14, height:14, borderRadius:4, border:'1px solid '+(value.includes(o.value)?MP.accent:MP.borderStrong), background:value.includes(o.value)?MP.accent:'#fff', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                {value.includes(o.value) && <span style={{ color:'#fff', fontSize:9, lineHeight:1 }}>✓</span>}
              </span>
              <span style={{ flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{o.label}</span>
            </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ── ConditionRow ───────────────────────────────────────────────────────────────
// Conditions written by the CLTV screen rather than picked in the builder.
// They show as a fixed line that can only be removed.
function fixedConditionLabel(cond) {
  if (cond.field === 'customer_ids') {
    const n = Array.isArray(cond.value) ? cond.value.length : 0
    return `Daftar customer tetap (${n.toLocaleString('id-ID')} customer, dibuat dari CLTV Berpotensi)`
  }
  if (cond.field === 'cltv_upside') return `CLTV Berpotensi: ${UPSIDE_LISTS[cond.value]?.label || cond.value}`
  return null
}

function ConditionRow({ cond, onChange, onRemove }) {
  const fixedLabel = fixedConditionLabel(cond)
  if (fixedLabel) {
    return (
      <div style={{ display:'flex', alignItems:'center', gap:8, padding:'10px 12px', borderRadius:9, border:'1px solid '+MP.border, background:'#fff' }}>
        <div style={{ flex:1, fontSize:12.5, color:MP.textPrimary }}>{fixedLabel}</div>
        <button onClick={onRemove} title="Hapus kondisi"
          style={{ width:34, height:34, borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color:MP.textMuted, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
          {Icon.x(13)}
        </button>
      </div>
    )
  }
  return <BuilderConditionRow cond={cond} onChange={onChange} onRemove={onRemove} />
}

function BuilderConditionRow({ cond, onChange, onRemove }) {
  const field = FIELD_BY_ID[cond.field]
  const type = field?.type
  const ops = type ? OPERATORS[type] : []
  const [options, setOptions] = useState([])
  const [loadingOptions, setLoadingOptions] = useState(false)

  useEffect(() => {
    if (!field || field.type !== 'multi') { setOptions([]); return }
    setLoadingOptions(true)
    window.electronAPI.segments.getFieldOptions(cond.field)
      .then(opts => setOptions(opts || []))
      .catch(() => setOptions([]))
      .finally(() => setLoadingOptions(false))
  }, [cond.field])

  function handleFieldChange(newFieldId) {
    const f = FIELD_BY_ID[newFieldId]
    const defaultOp = OPERATORS[f.type][0].v
    const defaultVal = f.type === 'multi' ? [] : f.type === 'period' ? 30 : f.type === 'window' ? 14 : 0
    onChange({ ...cond, field: newFieldId, operator: defaultOp, value: defaultVal })
  }

  function handleOpChange(newOp) {
    let newVal = cond.value
    if (type === 'period') {
      if (newOp === 'never') newVal = null
      else if (newOp === 'between') newVal = Array.isArray(cond.value) ? cond.value : ['', '']
      else if (typeof cond.value !== 'number') newVal = 30
    }
    if (type === 'numeric' && newOp === 'between' && !Array.isArray(cond.value)) newVal = [0, 0]
    if (type === 'numeric' && newOp !== 'between' && Array.isArray(cond.value)) newVal = cond.value[0] ?? 0
    onChange({ ...cond, operator: newOp, value: newVal })
  }

  function setValue(v) { onChange({ ...cond, value: v }) }

  return (
    <div style={{ display:'flex', alignItems:'flex-start', gap:8, padding:'10px 12px', borderRadius:9, border:'1px solid '+MP.border, background:'#fff' }}>
      <select value={cond.field} onChange={e => handleFieldChange(e.target.value)}
        style={{ height:34, padding:'0 8px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', fontSize:12.5, color:MP.textPrimary, minWidth:200, outline:'none' }}>
        {FIELD_GROUPS.map(g => (
          <optgroup key={g.label} label={g.label}>
            {g.fields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
          </optgroup>
        ))}
      </select>

      {field?.fixedOp ? (
        <div style={{ height:34, padding:'0 8px', borderRadius:7, border:'1px dashed '+MP.border, background:MP.mainBg, fontSize:12.5, color:MP.textSubtle, minWidth:170, display:'flex', alignItems:'center' }}>
          cocok salah satu
        </div>
      ) : (
        <select value={cond.operator} onChange={e => handleOpChange(e.target.value)}
          style={{ height:34, padding:'0 8px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', fontSize:12.5, color:MP.textPrimary, minWidth:170, outline:'none' }}>
          {ops.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
        </select>
      )}

      <div style={{ flex:1, display:'flex' }}>
        {type === 'multi' && (
          <MultiSelectField value={cond.value || []} onChange={setValue} options={options} loading={loadingOptions}
            placeholder={`Pilih ${field.label.toLowerCase()}...`} />
        )}
        {type === 'numeric' && cond.operator === 'between' && (
          <div style={{ display:'flex', alignItems:'center', gap:8, flex:1 }}>
            <input type="number" value={cond.value?.[0] ?? 0} onChange={e => setValue([Number(e.target.value)||0, cond.value?.[1] ?? 0])}
              style={{ flex:1, height:34, padding:'0 10px', borderRadius:7, border:'1px solid '+MP.border, fontSize:12.5, outline:'none' }} />
            <span style={{ fontSize:12, color:MP.textMuted }}>dan</span>
            <input type="number" value={cond.value?.[1] ?? 0} onChange={e => setValue([cond.value?.[0] ?? 0, Number(e.target.value)||0])}
              style={{ flex:1, height:34, padding:'0 10px', borderRadius:7, border:'1px solid '+MP.border, fontSize:12.5, outline:'none' }} />
            {field.unit && <span style={{ fontSize:11.5, color:MP.textMuted, whiteSpace:'nowrap' }}>{field.unit}</span>}
          </div>
        )}
        {(type === 'numeric' || type === 'window') && cond.operator !== 'between' && (
          <div style={{ display:'flex', alignItems:'center', gap:6, flex:1 }}>
            <input type="number" value={cond.value ?? 0} onChange={e => setValue(Number(e.target.value) || 0)}
              style={{ flex:1, height:34, padding:'0 10px', borderRadius:7, border:'1px solid '+MP.border, fontSize:12.5, outline:'none' }} />
            {field.unit && <span style={{ fontSize:11.5, color:MP.textMuted, whiteSpace:'nowrap' }}>{field.unit}</span>}
          </div>
        )}
        {type === 'period' && cond.operator === 'between' && (
          <div style={{ display:'flex', alignItems:'center', gap:8, flex:1 }}>
            <input type="date" value={cond.value?.[0] || ''} onChange={e => setValue([e.target.value, cond.value?.[1] || ''])}
              style={{ flex:1, height:34, padding:'0 8px', borderRadius:7, border:'1px solid '+MP.border, fontSize:12, outline:'none' }} />
            <span style={{ fontSize:11, color:MP.textMuted }}>s/d</span>
            <input type="date" value={cond.value?.[1] || ''} onChange={e => setValue([cond.value?.[0] || '', e.target.value])}
              style={{ flex:1, height:34, padding:'0 8px', borderRadius:7, border:'1px solid '+MP.border, fontSize:12, outline:'none' }} />
          </div>
        )}
        {type === 'period' && cond.operator !== 'between' && cond.operator !== 'never' && (
          <div style={{ display:'flex', alignItems:'center', gap:6, flex:1 }}>
            <input type="number" value={cond.value ?? 0} onChange={e => setValue(Number(e.target.value) || 0)}
              style={{ flex:1, height:34, padding:'0 10px', borderRadius:7, border:'1px solid '+MP.border, fontSize:12.5, outline:'none' }} />
            <span style={{ fontSize:11.5, color:MP.textMuted }}>hari</span>
          </div>
        )}
        {type === 'period' && cond.operator === 'never' && (
          <div style={{ flex:1, height:34, display:'flex', alignItems:'center', padding:'0 10px', borderRadius:7, border:'1px dashed '+MP.border, fontSize:11.5, color:MP.textSubtle }}>
            Tidak perlu nilai
          </div>
        )}
      </div>

      <button onClick={onRemove}
        style={{ width:34, height:34, borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color:MP.textMuted, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
        {Icon.x(13)}
      </button>
    </div>
  )
}

// ── PreviewPanel ───────────────────────────────────────────────────────────────
function PreviewPanel({ spec, onSave, saving, onUseFollowUp, onExportError }) {
  const [result, setResult] = useState({ count:0, total:0, byBrand:[], bySegment:[], byStage:[], sample:[] })
  const [pending, setPending] = useState(false)
  const [exporting, setExporting] = useState(false)
  const hasConditions = spec.conditions.length > 0

  useEffect(() => {
    if (!hasConditions) { setResult({ count:0, total:0, byBrand:[], bySegment:[], byStage:[], sample:[] }); return }
    setPending(true)
    const t = setTimeout(() => {
      window.electronAPI.segments.preview(spec.conditions, spec.logic)
        .then(r => setResult(r || { count:0, total:0, byBrand:[], bySegment:[], byStage:[], sample:[] }))
        .catch(() => {})
        .finally(() => setPending(false))
    }, 350)
    return () => clearTimeout(t)
  }, [JSON.stringify(spec)])

  async function handleExport() {
    setExporting(true)
    try {
      const r = await window.electronAPI.segments.exportXlsx(spec.conditions, spec.logic)
      if (r?.error) onExportError('Export gagal: ' + r.error)
    } catch(e) {
      onExportError('Export gagal: ' + e.message)
    }
    setExporting(false)
  }

  const pct = result.total > 0 ? (result.count / result.total * 100) : 0

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:12, position:'sticky', top:20 }}>
      <Card padding={16}>
        <div style={{ fontSize:10.5, textTransform:'uppercase', letterSpacing:0.5, color:MP.textMuted, fontWeight:600, marginBottom:10, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          Live Preview
          {pending && hasConditions && <Spinner size={12} />}
        </div>
        {!hasConditions ? (
          <div style={{ textAlign:'center', padding:'20px 0', color:MP.textMuted, fontSize:12.5 }}>Tambahkan kondisi untuk melihat preview</div>
        ) : result.count === 0 ? (
          <div style={{ textAlign:'center', padding:'20px 0' }}>
            <div style={{ fontSize:13, fontWeight:600 }}>Tidak ada pelanggan yang cocok</div>
            <div style={{ fontSize:11.5, color:MP.textMuted, marginTop:4 }}>Coba longgarkan salah satu kondisi.</div>
          </div>
        ) : (
          <>
            <div style={{ display:'flex', alignItems:'baseline', gap:6 }}>
              <span style={{ fontSize:30, fontWeight:700, fontFamily:MP.mono, letterSpacing:-0.5 }}>{result.count.toLocaleString('id-ID')}</span>
              <span style={{ fontSize:12.5, color:MP.textMuted }}>pelanggan</span>
            </div>
            {result.total > 0 && (
              <div style={{ fontSize:11.5, color:MP.textMuted, marginTop:4 }}>
                dari <b style={{ color:MP.textPrimary }}>{result.total.toLocaleString('id-ID')}</b> total ({pct.toFixed(1)}%)
              </div>
            )}
            <div style={{ marginTop:10, height:6, borderRadius:3, background:'#F1F2F4', overflow:'hidden' }}>
              <div style={{ height:'100%', width:`${pct}%`, background:MP.accent, borderRadius:3 }} />
            </div>
          </>
        )}
      </Card>

      {hasConditions && result.count > 0 && result.byBrand.length > 0 && (
        <Card padding={16}>
          <div style={{ fontSize:10.5, textTransform:'uppercase', letterSpacing:0.5, color:MP.textMuted, fontWeight:600, marginBottom:8 }}>Breakdown Brand</div>
          <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
            {result.byBrand.map(b => (
              <div key={b.brand} style={{ display:'flex', alignItems:'center', gap:8, fontSize:12 }}>
                <BrandBadge name={b.brand} />
                <div style={{ flex:1, height:6, borderRadius:3, background:'#F1F2F4', overflow:'hidden' }}>
                  <div style={{ height:'100%', width:`${(b.n/result.count*100).toFixed(0)}%`, background:MP.accent, opacity:0.7 }} />
                </div>
                <span style={{ fontFamily:MP.mono, fontWeight:600, width:36, textAlign:'right' }}>{b.n}</span>
              </div>
            ))}
          </div>
          {result.bySegment.length > 0 && (
            <>
              <div style={{ fontSize:10.5, textTransform:'uppercase', letterSpacing:0.5, color:MP.textMuted, fontWeight:600, margin:'14px 0 8px' }}>Breakdown RFM</div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                {result.bySegment.map(s => (
                  <span key={s.segment} style={{ display:'inline-flex', alignItems:'center', gap:4 }}>
                    <SegmentBadge name={s.segment} />
                    <span style={{ fontSize:10.5, color:MP.textMuted, fontFamily:MP.mono, fontWeight:600 }}>{s.n}</span>
                  </span>
                ))}
              </div>
            </>
          )}

          {result.byStage.length > 0 && (
            <div style={{ marginTop:10 }}>
              <div style={{ fontSize:11, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600, marginBottom:6 }}>Stage Onboarding</div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                {result.byStage.map(s => (
                  <div key={s.stage} style={{ display:'flex', alignItems:'center', gap:6, padding:'4px 10px', borderRadius:8, background:'#F9FAFB', border:'1px solid '+MP.border, fontSize:12 }}>
                    <span>{s.stage}</span>
                    <span style={{ fontWeight:600, fontFamily:MP.mono }}>{s.n}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {hasConditions && result.count > 0 && result.sample.length > 0 && (
        <Card padding={0}>
          <div style={{ padding:'14px 16px 8px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
            <span style={{ fontSize:10.5, textTransform:'uppercase', letterSpacing:0.5, color:MP.textMuted, fontWeight:600 }}>Contoh Pelanggan</span>
            <span style={{ fontSize:10.5, color:MP.textSubtle }}>5 dari {result.count.toLocaleString('id-ID')}</span>
          </div>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:11.5 }}>
            <tbody>
              {result.sample.map(c => (
                <tr key={c.id} style={{ borderTop:'1px solid '+MP.border }}>
                  <td style={{ padding:'7px 16px', fontFamily:MP.mono }}>{c.username}</td>
                  <td style={{ padding:'7px 8px', color:MP.textMuted }}>{c.city || '—'}</td>
                  <td style={{ padding:'7px 16px' }}><SegmentBadge name={c.segment} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card padding={16} style={{ display:'flex', flexDirection:'column', gap:8 }}>
        <Button variant="secondary" size="md" full disabled={!hasConditions || result.count === 0} onClick={onUseFollowUp}>
          Gunakan di To do
        </Button>
        <Button variant="secondary" size="md" full disabled={!hasConditions || result.count === 0 || exporting}
          icon={exporting ? <Spinner size={12} /> : Icon.download(13)} onClick={handleExport}>
          {exporting ? 'Mengekspor…' : 'Export Daftar .xlsx'}
        </Button>
        <Button variant="primary" size="md" full disabled={saving} onClick={onSave}>
          {saving ? 'Menyimpan…' : 'Simpan Segmen'}
        </Button>
      </Card>
    </div>
  )
}

// ── Main screen ───────────────────────────────────────────────────────────────
export default function Segmentasi({ user, navigate, onLogout, onApplyToFollowUp }) {
  const vp = useViewport()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [logic, setLogic] = useState('AND')
  const [conditions, setConditions] = useState([])
  const [userSegments, setUserSegments] = useState([])
  const [currentId, setCurrentId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)

  function showToast(msg) {
    clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }

  useEffect(() => {
    window.electronAPI.segments.list().then(setUserSegments).catch(() => {})
  }, [])

  const spec = { logic, conditions }

  function updateCondition(idx, next) { setConditions(cs => cs.map((c,i) => i===idx ? next : c)) }
  function removeCondition(idx) { setConditions(cs => cs.filter((_,i) => i!==idx)) }
  function addCondition() { setConditions(cs => [...cs, mkCond('rfm', 'in', [])]) }

  function loadSegment(s) {
    setName(s.name)
    setDescription(s.description || '')
    setLogic(s.logic || 'AND')
    setConditions((s.conditions || []).map(c => ({ ...c, id: uid() })))
    setCurrentId(s.id)
    showToast(`Segmen "${s.name}" dimuat`)
  }

  async function saveSegment() {
    if (!name.trim()) { showToast('Nama segmen wajib diisi'); return }
    setSaving(true)
    try {
      const data = { name, description, logic, conditions, created_by: user.username }
      if (currentId && !String(currentId).startsWith('preset-')) {
        await window.electronAPI.segments.update(currentId, data)
        showToast('Segmen disimpan')
      } else {
        const { id } = await window.electronAPI.segments.save(data)
        setCurrentId(id)
        showToast('Segmen baru dibuat')
      }
      const list = await window.electronAPI.segments.list()
      setUserSegments(list)
    } catch(e) {
      showToast('Gagal menyimpan segmen')
    }
    setSaving(false)
  }

  async function deleteSegment(id) {
    const r = await window.electronAPI.segments.remove(id).catch(() => null)
    if (r?.error) { showToast(r.error); return }
    setUserSegments(list => list.filter(s => s.id !== id))
    if (currentId === id) setCurrentId(null)
    showToast('Segmen dihapus')
  }

  function useInFollowUp() {
    onApplyToFollowUp?.({ id: currentId || 'tmp-' + Date.now(), name, description, logic, conditions })
    navigate('followup', { tab: 'followup' })
  }

  const allSegments = [...PRESET_SEGMENTS, ...userSegments]

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="segmentasi" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar title="Segmentasi" subtitle="Bangun segmen kustom dengan kondisi AND/OR, preview real-time" />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'grid', gridTemplateColumns:cols(vp, '1fr 320px', '1fr'), gap:20, alignItems:'start' }}>
          {/* LEFT — Builder */}
          <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
            <Card padding={16}>
              <div style={{ fontSize:10.5, textTransform:'uppercase', letterSpacing:0.5, color:MP.textMuted, fontWeight:600, marginBottom:10 }}>Detail Segmen</div>
              <input value={name} onChange={e => setName(e.target.value)} placeholder="Nama segmen, mis. Champion Amura - Juli 2026"
                style={{ width:'100%', height:38, padding:'0 12px', borderRadius:8, border:'1px solid '+MP.border, fontSize:13.5, outline:'none', marginBottom:8, boxSizing:'border-box' }} />
              <textarea value={description} onChange={e => setDescription(e.target.value)} placeholder="Deskripsi singkat (opsional)..." rows={2}
                style={{ width:'100%', padding:'8px 12px', borderRadius:8, border:'1px solid '+MP.border, fontSize:12.5, fontFamily:MP.sans, outline:'none', resize:'vertical', boxSizing:'border-box' }} />
            </Card>

            <div style={{ display:'flex', justifyContent:'center' }}>
              <div style={{ display:'inline-flex', padding:3, background:'#EEF0F2', borderRadius:999, gap:2 }}>
                {[{ v:'AND', label:'Semua kondisi (AND)' }, { v:'OR', label:'Salah satu (OR)' }].map(o => (
                  <button key={o.v} onClick={() => setLogic(o.v)}
                    style={{ height:32, padding:'0 16px', borderRadius:999, border:'none', fontSize:12, fontWeight:600, cursor:'pointer', background:logic===o.v?MP.accent:'transparent', color:logic===o.v?'#fff':MP.textMuted }}>
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            {conditions.length === 0 ? (
              <Card padding={32} style={{ textAlign:'center' }}>
                <div style={{ fontSize:13.5, fontWeight:600, marginBottom:6 }}>Belum ada kondisi</div>
                <div style={{ fontSize:12, color:MP.textMuted, marginBottom:14 }}>Mulai dengan menambahkan kondisi pertama.</div>
                <Button variant="primary" size="md" icon={Icon.plus(13)} onClick={addCondition}>Tambah Kondisi Pertama</Button>
              </Card>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                {conditions.map((c, i) => (
                  <React.Fragment key={c.id}>
                    <ConditionRow cond={c} onChange={next => updateCondition(i, next)} onRemove={() => removeCondition(i)} />
                    {i < conditions.length - 1 && (
                      <div style={{ textAlign:'center', fontSize:10.5, fontWeight:700, letterSpacing:1, color:MP.textSubtle }}>
                        {logic === 'OR' ? 'ATAU' : 'DAN'}
                      </div>
                    )}
                  </React.Fragment>
                ))}
                <button onClick={addCondition}
                  style={{ height:40, borderRadius:9, border:'1px dashed '+MP.borderStrong, background:'transparent', color:MP.textMuted, fontSize:12.5, fontWeight:500, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:6 }}>
                  {Icon.plus(13)} Tambah Kondisi
                </button>
              </div>
            )}

            <Card padding={16}>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:12 }}>
                <span style={{ fontSize:13, fontWeight:600 }}>Segmen Tersimpan</span>
                <Badge tone="neutral">{allSegments.length}</Badge>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(2, 1fr)', gap:8 }}>
                {allSegments.map(s => {
                  const isCurrent = s.id === currentId
                  const isPreset = !!s.is_preset
                  return (
                    <div key={s.id} style={{ padding:10, borderRadius:9, border:'1px solid '+(isCurrent?MP.accent:MP.border), background:isCurrent?MP.accentSoftBg:'#fff', display:'flex', flexDirection:'column', gap:6 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
                        <span style={{ fontSize:12.5, fontWeight:600 }}>{s.name}</span>
                        {isPreset && <Badge tone="teal">Bawaan</Badge>}
                      </div>
                      {s.description && <div style={{ fontSize:11, color:MP.textMuted }}>{s.description}</div>}
                      <div style={{ display:'flex', gap:6, marginTop:2 }}>
                        <button onClick={() => loadSegment(s)}
                          style={{ height:24, padding:'0 10px', borderRadius:6, border:'none', background:'#F3F4F6', color:MP.textPrimary, fontSize:11, fontWeight:500, cursor:'pointer' }}>Muat</button>
                        {!isPreset && (
                          <button onClick={() => deleteSegment(s.id)}
                            style={{ height:24, width:24, borderRadius:6, border:'none', background:'transparent', color:MP.textMuted, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>
                            {Icon.trash(12)}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </Card>
          </div>

          {/* RIGHT — Preview */}
          <PreviewPanel spec={spec} onSave={saveSegment} saving={saving} onUseFollowUp={useInFollowUp} onExportError={showToast} />
        </div>
      </div>

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
