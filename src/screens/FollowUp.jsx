import React, { useState, useEffect, useCallback, useRef } from 'react'
import { MP, Icon, Badge, SegmentBadge, MarketplaceBadge, BrandBadge, Button, Card, Spinner, CopyBtn } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { PRESET_SEGMENTS } from '../utils/segmentFields.js'
import { PRIORITY_META } from '../utils/priority.js'

const PAGE_SIZE = 100

const PRIORITY_TIERS = [1, 2, 3, 4, 5]

// Matches the Stage Onboarding column: CP1 is H+0, CP2 H+14, CP3 H+28.
const CP_OPTIONS = [
  { id:'1', label:'CP1 · H+0' },
  { id:'2', label:'CP2 · H+14' },
  { id:'3', label:'CP3 · H+28' },
]

const STATUSES = [
  'Belum Di Follow Up',
  'Pesan Telah Dikirim',
  'Sudah Respon',
  'Tidak Respon',
  'Berhasil Reorder',
  'Tidak Tertarik',
]

const STATUS_TONE = {
  'Belum Di Follow Up': 'neutral',
  'Pesan Telah Dikirim': 'blue',
  'Sudah Respon': 'teal',
  'Tidak Respon': 'amber',
  'Berhasil Reorder': 'teal',
  'Tidak Tertarik': 'red',
}

function formatIdDate(d) {
  if (!d) return '—'
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  const [y,m,day] = d.split(' ')[0].split('-')
  return `${parseInt(day,10)} ${months[parseInt(m,10)-1]} ${y}`
}

function fmtNum(n) {
  return (parseInt(n, 10) || 0).toLocaleString('id-ID')
}

function PlainTh({ children, align = 'left' }) {
  return (
    <th style={{ textAlign: align, padding:'8px 12px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', whiteSpace:'nowrap', color: MP.textMuted }}>
      {children}
    </th>
  )
}

function SortTh({ col, sort, onSort, children, align = 'left' }) {
  const isActive = sort.column === col
  const indicator = !isActive
    ? <span style={{ opacity:0.25, fontSize:9, marginLeft:3 }}>↕</span>
    : sort.direction === 'asc'
      ? <span style={{ color:MP.accent, fontSize:10, marginLeft:3 }}>↑</span>
      : <span style={{ color:MP.accent, fontSize:10, marginLeft:3 }}>↓</span>
  return (
    <th onClick={() => onSort(col)} style={{ textAlign: align, padding:'8px 12px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', whiteSpace:'nowrap', color: isActive?MP.accent:MP.textMuted, background: isActive?'#F0FDF4':'transparent', cursor:'pointer', userSelect:'none' }}>
      <span style={{ display:'inline-flex', alignItems:'center' }}>{children}{indicator}</span>
    </th>
  )
}

function Toast({ message, onClose }) {
  if (!message) return null
  return (
    <div style={{ position:'fixed', bottom:24, left:'50%', transform:'translateX(-50%)', background:'#1F2937', color:'#F9FAFB', borderRadius:10, padding:'12px 20px', fontSize:13, fontWeight:500, boxShadow:'0 4px 20px rgba(0,0,0,0.25)', zIndex:9999, display:'flex', alignItems:'center', gap:12, whiteSpace:'nowrap' }}>
      {message}
      <button onClick={onClose} style={{ background:'none', border:'none', color:'#9CA3AF', cursor:'pointer', padding:0, fontSize:14, lineHeight:1 }}>×</button>
    </div>
  )
}

function PaginationBar({ page, totalPages, total, loading, onPrev, onNext }) {
  if (totalPages <= 1 && total === 0) return null
  return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 16px', borderTop:'1px solid '+MP.border, background:'#FAFBFC', flexShrink:0 }}>
      <button onClick={onPrev} disabled={page <= 1 || loading}
        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 12px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color: page <= 1 ? MP.textSubtle : MP.textPrimary, fontSize:12.5, fontWeight:500, cursor: page <= 1 || loading ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.5 : 1 }}>
        ← Sebelumnya
      </button>
      <span style={{ fontSize:12.5, color:MP.textMuted }}>
        Halaman <span style={{ fontWeight:600, color:MP.textPrimary, fontFamily:MP.mono }}>{page}</span> dari <span style={{ fontWeight:600, color:MP.textPrimary, fontFamily:MP.mono }}>{totalPages}</span> <span style={{ color:MP.textSubtle }}>({fmtNum(total)} pelanggan)</span>
      </span>
      <button onClick={onNext} disabled={page >= totalPages || loading}
        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 12px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color: page >= totalPages ? MP.textSubtle : MP.textPrimary, fontSize:12.5, fontWeight:500, cursor: page >= totalPages || loading ? 'not-allowed' : 'pointer', opacity: page >= totalPages ? 0.5 : 1 }}>
        Berikutnya →
      </button>
    </div>
  )
}

const STAGE_TONE = { 'H+0': 'blue', 'H+14': 'amber', 'H+28': 'amber', 'Lulus': 'teal' }

function StageBadge({ stage }) {
  if (!stage) return <span style={{ color:MP.textSubtle, fontSize:12 }}>—</span>
  return <Badge tone={STAGE_TONE[stage] || 'neutral'}>{stage}</Badge>
}

// Baru / Lama follows the customer's current onboarding journey, the same
// tab the customer appears on in Onboarding New / Follow Up Existing.
function PriorityBadge({ tier }) {
  const meta = PRIORITY_META[tier]
  if (!meta) return <span style={{ color:MP.textSubtle, fontSize:12 }}>—</span>
  return <span title={meta.title}><Badge tone={meta.tone} mono>P{tier}</Badge></span>
}

function CycleBadge({ isNew }) {
  if (isNew === 1) return <Badge tone="blue">Baru</Badge>
  if (isNew === 0) return <Badge tone="neutral">Lama</Badge>
  return <span style={{ color:MP.textSubtle, fontSize:12 }}>—</span>
}

function SegmentPickerModal({ open, onClose, onPick, savedSegments, currentId }) {
  if (!open) return null
  const allSegments = [...PRESET_SEGMENTS, ...savedSegments]
  return (
    <div style={{ position:'absolute', inset:0, background:'rgba(15,23,42,0.32)', display:'flex', alignItems:'center', justifyContent:'center', paddingLeft:'var(--mp-modal-offset)', paddingRight:'var(--mp-modal-gutter)', paddingTop:'var(--mp-modal-gutter)', paddingBottom:'var(--mp-modal-gutter)', zIndex:50 }}>
      <div style={{ width:'100%', maxWidth:560, maxHeight:'80vh', background:'#fff', border:'1px solid '+MP.border, borderRadius:12, boxShadow:'0 24px 60px rgba(15,23,42,.25)', display:'flex', flexDirection:'column', overflow:'hidden' }}>
        <div style={{ padding:'16px 20px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <span style={{ fontSize:14, fontWeight:600 }}>Pilih Segmen</span>
          <span onClick={onClose} style={{ color:MP.textMuted, cursor:'pointer' }}>{Icon.x(14)}</span>
        </div>
        <div style={{ padding:16, overflow:'auto', display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap:8 }}>
          {allSegments.length === 0 && (
            <div style={{ gridColumn:'1 / -1', textAlign:'center', color:MP.textMuted, fontSize:12.5, padding:'20px 0' }}>Belum ada segmen. Buat dulu di halaman Segmentasi.</div>
          )}
          {allSegments.map(s => {
            const isCurrent = s.id === currentId
            const isPreset = !!s.is_preset
            return (
              <button key={s.id} onClick={() => onPick(s)}
                style={{ textAlign:'left', padding:10, borderRadius:9, border:'1px solid '+(isCurrent?MP.accent:MP.border), background:isCurrent?MP.accentSoftBg:'#fff', cursor:'pointer', display:'flex', flexDirection:'column', gap:4 }}>
                <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                  <span style={{ fontSize:12.5, fontWeight:600 }}>{s.name}</span>
                  {isPreset && <Badge tone="teal">Bawaan</Badge>}
                </div>
                {s.description && <div style={{ fontSize:11, color:MP.textMuted }}>{s.description}</div>}
              </button>
            )
          })}
        </div>
        <div style={{ padding:'12px 20px', borderTop:'1px solid '+MP.border, background:'#FAFBFC', display:'flex', justifyContent:'flex-end' }}>
          <Button variant="secondary" size="sm" onClick={onClose}>Tutup</Button>
        </div>
      </div>
    </div>
  )
}

function CatatModal({ row, status, notes, saving, onStatus, onNotes, onSave, onClose }) {
  if (!row) return null
  const options = STATUSES.filter(s => s !== 'Belum Di Follow Up')
  return (
    <div style={{ position:'absolute', inset:0, background:'rgba(15,23,42,0.32)', display:'flex', alignItems:'center', justifyContent:'center', paddingLeft:'var(--mp-modal-offset)', paddingRight:'var(--mp-modal-gutter)', paddingTop:'var(--mp-modal-gutter)', paddingBottom:'var(--mp-modal-gutter)', zIndex:50 }}>
      <div style={{ width:'100%', maxWidth:440, background:'#fff', border:'1px solid '+MP.border, borderRadius:12, boxShadow:'0 24px 60px rgba(15,23,42,.25)', display:'flex', flexDirection:'column', overflow:'hidden' }}>
        <div style={{ padding:'16px 20px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
          <span style={{ fontSize:14, fontWeight:600 }}>Catat Follow Up</span>
          <span onClick={onClose} style={{ color:MP.textMuted, cursor:'pointer' }}>{Icon.x(14)}</span>
        </div>
        <div style={{ padding:20, display:'flex', flexDirection:'column', gap:14 }}>
          <div style={{ fontSize:12.5, color:MP.textMuted }}>Customer <span style={{ fontFamily:MP.mono, color:MP.textPrimary, fontWeight:600 }}>{row.username || '—'}</span></div>
          <label style={{ display:'flex', flexDirection:'column', gap:6, fontSize:12, color:MP.textMuted }}>
            Status
            <select value={status} onChange={e => onStatus(e.target.value)}
              style={{ padding:'7px 10px', borderRadius:7, border:'1px solid '+MP.border, fontSize:13, background:'#fff', color:MP.textPrimary, outline:'none' }}>
              {options.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label style={{ display:'flex', flexDirection:'column', gap:6, fontSize:12, color:MP.textMuted }}>
            Catatan (opsional)
            <textarea value={notes} onChange={e => onNotes(e.target.value)} rows={3}
              style={{ padding:'7px 10px', borderRadius:7, border:'1px solid '+MP.border, fontSize:13, fontFamily:MP.sans, color:MP.textPrimary, resize:'vertical', outline:'none' }} />
          </label>
        </div>
        <div style={{ padding:'12px 20px', borderTop:'1px solid '+MP.border, background:'#FAFBFC', display:'flex', justifyContent:'flex-end', gap:8 }}>
          <Button variant="secondary" size="sm" onClick={onClose}>Batal</Button>
          <Button variant="primary" size="sm" disabled={saving} onClick={onSave}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </div>
    </div>
  )
}

// Shopee chat closes 14 days after the customer's last order.
const SHOPEE_WINDOW_DAYS = 14

export default function FollowUp({ user, navigate, onLogout, activeSegment, onChangeSegment, embedded = false }) {
  const [tab, setTab] = useState('belum')
  const [filters, setFilters] = useState({ marketplace:'', brand:'', search:'', checkpoint:'', priority:'', shopeeWindow:true })
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState({ column:null, direction:null })

  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [belumCount, setBelumCount] = useState(0)
  const [sudahCount, setSudahCount] = useState(0)
  const [cpCounts, setCpCounts] = useState(null)
  const [priorityCounts, setPriorityCounts] = useState(null)
  const [loading, setLoading] = useState(false)

  const [selected, setSelected] = useState(new Set())
  const [bulkStatus, setBulkStatus] = useState('Pesan Telah Dikirim')
  const [bulkSaving, setBulkSaving] = useState(false)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [savedSegments, setSavedSegments] = useState([])
  const [exporting, setExporting] = useState(false)

  const [monthCount, setMonthCount] = useState(0)
  const [modalRow, setModalRow] = useState(null)
  const [modalStatus, setModalStatus] = useState('Pesan Telah Dikirim')
  const [modalNotes, setModalNotes] = useState('')
  const [modalSaving, setModalSaving] = useState(false)

  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const searchDebounce = useRef(null)

  function showToast(msg) {
    clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }

  useEffect(() => {
    if (pickerOpen) window.electronAPI.segments.list().then(setSavedSegments).catch(() => {})
  }, [pickerOpen])

  const loadRows = useCallback(async () => {
    if (!activeSegment) { setRows([]); setTotal(0); setBelumCount(0); setSudahCount(0); setCpCounts(null); setPriorityCounts(null); return }
    setLoading(true)
    try {
      const result = await window.electronAPI.followup.list({
        conditions: activeSegment.conditions,
        logic: activeSegment.logic,
        marketplace: filters.marketplace || undefined,
        brand: filters.brand || undefined,
        search: filters.search || undefined,
        checkpoint: filters.checkpoint || undefined,
        priority: filters.priority || undefined,
        shopeeMaxDays: filters.shopeeWindow ? SHOPEE_WINDOW_DAYS : undefined,
        subTab: tab,
        page,
        pageSize: PAGE_SIZE,
        sortColumn: sort.column || undefined,
        sortDirection: sort.direction || undefined,
      })
      setRows(result.rows)
      setTotal(result.total)
      setTotalPages(result.totalPages)
      setBelumCount(result.belumCount)
      setSudahCount(result.sudahCount)
      setCpCounts(result.cpCounts)
      setPriorityCounts(result.priorityCounts)
      setSelected(new Set())
      setMonthCount(await window.electronAPI.followup.myMonthCount(user.username))
    } catch(e) { console.error(e) }
    setLoading(false)
  }, [activeSegment, filters, tab, page, sort, user.username])

  useEffect(() => { loadRows() }, [loadRows])

  function handleTabChange(t) {
    if (t === tab) return
    setTab(t); setPage(1); setSelected(new Set())
  }

  function handleFilterChange(key, value) {
    setFilters(f => ({ ...f, [key]: value }))
    setPage(1)
  }

  function handleSearchInput(value) {
    setSearchInput(value)
    clearTimeout(searchDebounce.current)
    searchDebounce.current = setTimeout(() => {
      setFilters(f => ({ ...f, search: value }))
      setPage(1)
    }, 300)
  }

  function handleSort(col) {
    setSort(s => {
      if (s.column !== col) return { column: col, direction: 'asc' }
      if (s.direction === 'asc') return { column: col, direction: 'desc' }
      return { column: null, direction: null }
    })
    setPage(1)
  }

  function pickSegment(s) {
    setPage(1)
    setSelected(new Set())
    onChangeSegment({ id: s.id, name: s.name, description: s.description, logic: s.logic, conditions: s.conditions })
    setPickerOpen(false)
  }

  function clearSegment() {
    setPage(1)
    setSelected(new Set())
    onChangeSegment(null)
  }

  const allOnPageSelected = rows.length > 0 && rows.every(r => selected.has(r.id))
  function toggleAll() {
    if (allOnPageSelected) setSelected(new Set())
    else setSelected(new Set(rows.map(r => r.id)))
  }
  function toggleRow(id) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function updateOne(id, status) {
    try {
      await window.electronAPI.followup.update(id, { status, updatedBy: user.username })
      showToast(`Status diperbarui → ${status}`)
      loadRows()
    } catch(e) { console.error(e) }
  }

  function openModal(row) {
    setModalRow(row)
    setModalStatus(row.followup_status && row.followup_status !== 'Belum Di Follow Up' ? row.followup_status : 'Pesan Telah Dikirim')
    setModalNotes(row.followup_notes || '')
  }

  async function saveModal() {
    setModalSaving(true)
    try {
      await window.electronAPI.followup.update(modalRow.id, { status: modalStatus, notes: modalNotes.trim() || undefined, updatedBy: user.username })
      showToast(`Follow up dicatat → ${modalStatus}`)
      setModalRow(null)
      loadRows()
    } catch(e) { console.error(e) }
    setModalSaving(false)
  }

  async function applyBulk() {
    if (selected.size === 0) return
    setBulkSaving(true)
    try {
      const ids = [...selected]
      await window.electronAPI.followup.bulkUpdate(ids, { status: bulkStatus, updatedBy: user.username })
      showToast(`${ids.length} pelanggan diperbarui → ${bulkStatus}`)
      setSelected(new Set())
      loadRows()
    } catch(e) { console.error(e) }
    setBulkSaving(false)
  }

  function revert(id) { updateOne(id, 'Belum Di Follow Up') }

  async function handleExport() {
    setExporting(true)
    try {
      const result = await window.electronAPI.followup.exportXlsx({
        conditions: activeSegment?.conditions,
        logic: activeSegment?.logic,
        marketplace: filters.marketplace || undefined,
        brand: filters.brand || undefined,
        search: filters.search || undefined,
        checkpoint: filters.checkpoint || undefined,
        priority: filters.priority || undefined,
        shopeeMaxDays: filters.shopeeWindow ? SHOPEE_WINDOW_DAYS : undefined,
        subTab: tab,
      })
      if (result.canceled) {
        // no toast
      } else if (result.error) {
        showToast('Export gagal: ' + result.error)
      } else if (result.saved) {
        showToast('Export berhasil disimpan di: ' + result.path)
      }
    } catch(e) {
      showToast('Export gagal: ' + e.message)
    }
    setExporting(false)
  }

  const body = (
        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:14 }}>
          {/* Active segment bar */}
          <Card padding={14}>
            <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
              <span style={{ fontSize:11, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600 }}>Segmen Aktif</span>
              {!activeSegment ? (
                <>
                  <span style={{ fontSize:12.5, color:MP.textMuted, fontStyle:'italic' }}>Belum ada segmen dipilih</span>
                  <span style={{ flex:1 }} />
                  <Button variant="primary" size="sm" onClick={() => setPickerOpen(true)}>Pilih Segmen</Button>
                  <Button variant="secondary" size="sm" onClick={() => navigate('segmentasi')}>Buat Segmen Baru</Button>
                </>
              ) : (
                <>
                  <div style={{ display:'flex', alignItems:'center', gap:8, padding:'6px 12px', borderRadius:8, background:MP.accentSoftBg, border:'1px solid '+MP.accent }}>
                    <span style={{ fontSize:13, fontWeight:600, color:MP.accent }}>{activeSegment.name}</span>
                    <span style={{ fontSize:11, color:MP.accent, opacity:0.8 }}>· {fmtNum(belumCount + sudahCount)} pelanggan</span>
                    <span onClick={clearSegment} style={{ cursor:'pointer', color:MP.accent, display:'inline-flex' }}>{Icon.x(11)}</span>
                  </div>
                  <span style={{ flex:1 }} />
                  <Button variant="secondary" size="sm" onClick={() => setPickerOpen(true)}>Ganti Segmen</Button>
                  {embedded && (
                    <Button variant="secondary" size="sm" icon={exporting ? <Spinner size={12} /> : Icon.download(13)}
                      disabled={!activeSegment || exporting} onClick={handleExport}>
                      {exporting ? 'Mengekspor…' : 'Export .xlsx'}
                    </Button>
                  )}
                </>
              )}
            </div>
          </Card>

          {!activeSegment ? (
            <Card padding={0} style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center' }}>
              <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:12, textAlign:'center', maxWidth:380, padding:'40px 20px' }}>
                <div style={{ width:56, height:56, borderRadius:14, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center' }}>
                  {Icon.search(24)}
                </div>
                <div style={{ fontSize:15, fontWeight:600 }}>Pilih atau buat segmen untuk memulai follow up</div>
                <div style={{ fontSize:12.5, color:MP.textMuted, lineHeight:1.55 }}>Segmen menentukan pelanggan mana yang akan muncul di tabel follow up.</div>
                <Button variant="primary" size="md" onClick={() => setPickerOpen(true)}>Pilih Segmen</Button>
              </div>
            </Card>
          ) : (
            <>
              {/* Filters */}
              <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                {[
                  { key:'marketplace', label:'Marketplace', options:['All','Shopee','TikTok Shop'] },
                  { key:'brand',       label:'Brand',       options:['All','Amura','Reglow'] },
                ].map(({ key, label, options }) => (
                  <select key={key} value={filters[key]||'All'}
                    onChange={e => handleFilterChange(key, e.target.value==='All'?'':e.target.value)}
                    disabled={loading}
                    style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none', opacity:loading?0.6:1 }}>
                    {options.map(o => <option key={o} value={o==='All'?'':o}>{label}: {o}</option>)}
                  </select>
                ))}
                <select value={filters.checkpoint} onChange={e => handleFilterChange('checkpoint', e.target.value)} disabled={loading}
                  style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+(filters.checkpoint?MP.accent:MP.border), fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none', opacity:loading?0.6:1 }}>
                  <option value="">CP: Semua{cpCounts ? ` (${fmtNum(cpCounts.total)})` : ''}</option>
                  {CP_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}{cpCounts ? ` (${fmtNum(cpCounts.counts[o.id])})` : ''}</option>)}
                </select>
                <label title={`Chat Shopee tertutup ${SHOPEE_WINDOW_DAYS} hari setelah order terakhir. Pelanggan Shopee di luar batas ini disembunyikan.`}
                  style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 10px', borderRadius:7, background:filters.shopeeWindow?MP.accentSoftBg:'#fff', border:'1px solid '+(filters.shopeeWindow?MP.accent:MP.border), fontSize:12, color:filters.shopeeWindow?'#065F4A':MP.textPrimary, cursor:loading?'not-allowed':'pointer', opacity:loading?0.6:1 }}>
                  <input type="checkbox" checked={filters.shopeeWindow} disabled={loading}
                    onChange={e => handleFilterChange('shopeeWindow', e.target.checked)}
                    style={{ width:14, height:14, margin:0, accentColor:MP.accent, cursor:'inherit' }} />
                  Shopee maks {SHOPEE_WINDOW_DAYS} hari
                </label>
                <div style={{ display:'flex', alignItems:'center', gap:6, border:'1px solid '+MP.border, borderRadius:6, padding:'5px 9px', background:'#fff', fontSize:12, color:MP.textMuted, minWidth:220, opacity:loading?0.6:1 }}>
                  {Icon.search(12)}
                  <input value={searchInput} onChange={e => handleSearchInput(e.target.value)} disabled={loading}
                    placeholder="Cari username / nama…"
                    style={{ border:'none', outline:'none', fontSize:12, fontFamily:MP.sans, flex:1, background:'transparent', color:MP.textPrimary }} />
                </div>
                <span style={{ flex:1 }} />
                {loading && <Spinner />}
              </div>

              {/* Priority filter, with how many customers each tier holds in this tab and CP */}
              <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                <span style={{ fontSize:11.5, color:MP.textMuted }}>Prioritas:</span>
                {[{ id:'', label:'Semua', count:priorityCounts?.total }, ...PRIORITY_TIERS.map(p => ({
                  id:String(p), label:`P${p} · ${PRIORITY_META[p].short}`, count:priorityCounts?.counts[p], title:PRIORITY_META[p].title,
                }))].map(t => {
                  const isAct = filters.priority === t.id
                  return (
                    <button key={t.id || 'all'} title={t.title} disabled={loading}
                      onClick={() => handleFilterChange('priority', t.id)}
                      style={{ display:'inline-flex', alignItems:'center', gap:7, padding:'5px 12px', borderRadius:6, border:'1px solid '+(isAct?MP.accent:MP.border), background:isAct?MP.accentSoftBg:'#fff', color:isAct?MP.accent:MP.textMuted, fontSize:12, fontWeight:isAct?600:500, cursor:'pointer', fontFamily:MP.sans, opacity:loading?0.6:1 }}>
                      {t.label}
                      <span style={{ fontFamily:MP.mono, fontSize:11, color:isAct?MP.accent:MP.textPrimary }}>
                        {t.count === undefined ? '…' : fmtNum(t.count)}
                      </span>
                    </button>
                  )
                })}
                <span style={{ flex:1 }} />
                {!sort.column && (
                  <span style={{ fontSize:11.5, color:MP.textMuted }}>Urutan: prioritas P1 sampai P5, lalu order terbaru</span>
                )}
              </div>

              {/* Bulk action bar */}
              {tab === 'belum' && selected.size > 0 && (
                <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', background:'#EFF6FF', border:'1px solid #BFDBFE', borderRadius:8, fontSize:12.5, flexWrap:'wrap' }}>
                  <span style={{ fontWeight:600, color:'#1D4ED8' }}>{selected.size} pelanggan dipilih</span>
                  <span style={{ flex:1 }} />
                  <select value={bulkStatus} onChange={e => setBulkStatus(e.target.value)}
                    style={{ padding:'4px 8px', borderRadius:6, border:'1px solid #BFDBFE', fontSize:12, background:'#fff', color:MP.textPrimary, cursor:'pointer', outline:'none' }}>
                    {STATUSES.filter(s => s !== 'Belum Di Follow Up').map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <Button variant="primary" size="sm" disabled={bulkSaving} onClick={applyBulk}>{bulkSaving ? 'Menyimpan…' : 'Terapkan'}</Button>
                  <Button variant="secondary" size="sm" onClick={() => setSelected(new Set())}>Batal</Button>
                </div>
              )}

              {/* Table card */}
              <Card padding={0} style={{ flex:1, minHeight:0, display:'flex', flexDirection:'column' }}>
                <div style={{ display:'flex', alignItems:'center', borderBottom:'1px solid '+MP.border, padding:'0 16px' }}>
                  {[
                    { id:'belum', label:'Belum Di Follow Up', count:belumCount },
                    { id:'sudah', label:'Sudah Di Follow Up',  count:sudahCount },
                  ].map(t => {
                    const isActive = t.id === tab
                    return (
                      <div key={t.id} onClick={() => handleTabChange(t.id)}
                        style={{ display:'inline-flex', alignItems:'center', gap:8, padding:'12px 14px', fontSize:13, fontWeight:isActive?600:500, color:isActive?MP.textPrimary:MP.textMuted, borderBottom:'2px solid '+(isActive?MP.accent:'transparent'), marginBottom:-1, cursor:'pointer' }}>
                        <span>{t.label}</span>
                        <span style={{ fontSize:10.5, fontFamily:MP.mono, fontWeight:600, padding:'1px 6px', borderRadius:4, background:isActive?MP.accentSoftBg:'#F3F4F6', color:isActive?MP.accent:MP.textMuted }}>{fmtNum(t.count)}</span>
                      </div>
                    )
                  })}
                  <span style={{ marginLeft:'auto', fontSize:12, color:MP.textMuted }}>
                    Follow up kamu bulan ini: <span style={{ fontFamily:MP.mono, fontWeight:600, color:MP.textPrimary }}>{fmtNum(monthCount)}</span>
                  </span>
                </div>

                {total === 0 && !loading ? (
                  <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', padding:'40px 20px' }}>
                    <div style={{ fontSize:13, color:MP.textMuted }}>Tidak ada pelanggan di tab "{tab==='belum'?'Belum Di Follow Up':'Sudah Di Follow Up'}".</div>
                  </div>
                ) : (
                  <div style={{ flex:1, overflow:'auto', minHeight:0, position:'relative' }}>
                    {loading && (
                      <div style={{ position:'absolute', top:0, left:0, right:0, height:2, background:MP.accentSoftBg, zIndex:10 }}>
                        <div style={{ height:'100%', width:'40%', background:MP.accent, animation:'progress-bar 1s ease-in-out infinite' }} />
                      </div>
                    )}
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                      <thead style={{ background:'#FAFBFC', position:'sticky', top:0, zIndex:1 }}>
                        <tr>
                          {tab === 'belum' && (
                            <th style={{ padding:'8px 12px', borderBottom:'1px solid '+MP.border, width:36 }}>
                              <input type="checkbox" checked={allOnPageSelected} onChange={toggleAll} style={{ width:14, height:14, cursor:'pointer', accentColor:MP.accent }} />
                            </th>
                          )}
                          <SortTh col="priority" sort={sort} onSort={handleSort}>Prioritas</SortTh>
                          <SortTh col="username" sort={sort} onSort={handleSort}>Username</SortTh>
                          <SortTh col="last_order_id" sort={sort} onSort={handleSort}>Order ID · Produk</SortTh>
                          <SortTh col="marketplace" sort={sort} onSort={handleSort}>Marketplace · Brand</SortTh>
                          <SortTh col="segment" sort={sort} onSort={handleSort}>Segment</SortTh>
                          <SortTh col="stage" sort={sort} onSort={handleSort}>Stage Onboarding</SortTh>
                          <SortTh col="cycle" sort={sort} onSort={handleSort}>Baru / Lama</SortTh>
                          <SortTh col="last_order_date" sort={sort} onSort={handleSort}>Order Terakhir</SortTh>
                          <SortTh col="last_contacted" sort={sort} onSort={handleSort}>Kontak Terakhir</SortTh>
                          {tab === 'sudah' && <SortTh col="followup_status" sort={sort} onSort={handleSort}>Status</SortTh>}
                          {tab === 'sudah' && <PlainTh>Catatan</PlainTh>}
                          <PlainTh>Aksi</PlainTh>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => {
                          const isSelected = selected.has(r.id)
                          return (
                            <tr key={r.id} style={{ borderBottom:i<rows.length-1?'1px solid '+MP.border:'none', background:isSelected?'#EFF6FF':'transparent' }}>
                              {tab === 'belum' && (
                                <td style={{ padding:'8px 12px' }}>
                                  <input type="checkbox" checked={isSelected} onChange={() => toggleRow(r.id)} style={{ width:14, height:14, cursor:'pointer', accentColor:MP.accent }} />
                                </td>
                              )}
                              <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}><PriorityBadge tier={r.priority} /></td>
                              <td style={{ padding:'9px 12px', fontFamily:MP.mono, whiteSpace:'nowrap' }} title={r.username}>
                                <span style={{ display:'inline-flex', alignItems:'center', gap:5 }}>
                                  {r.username || '—'}
                                  {r.username && <CopyBtn text={r.username} label="username" />}
                                </span>
                              </td>
                              <td style={{ padding:'9px 12px', fontFamily:MP.mono, fontSize:11.5, whiteSpace:'nowrap' }}>
                                <span title={r.last_order_id} style={{ display:'inline-flex', alignItems:'center', gap:5 }}>
                                  {r.last_order_id || '—'}
                                  {r.last_order_id && <CopyBtn text={r.last_order_id} label="Order ID" />}
                                </span>
                                {r.products?.length > 0 && (
                                  <span title={r.products.join('\n')} style={{ display:'flex', alignItems:'center', gap:5, marginTop:2, fontFamily:MP.sans, fontSize:11.5, color:MP.textMuted }}>
                                    {r.products[0].length > 26 ? r.products[0].slice(0,26)+'…' : r.products[0]}
                                    {r.products.length > 1 && <span>+{r.products.length - 1}</span>}
                                    <CopyBtn text={r.products.join(', ')} label="nama produk" />
                                  </span>
                                )}
                              </td>
                              <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                <div style={{ display:'flex', gap:5 }}>
                                  <MarketplaceBadge name={r.marketplace} />
                                  <BrandBadge name={r.brand} />
                                </div>
                              </td>
                              <td style={{ padding:'9px 12px' }}><SegmentBadge name={r.segment} /></td>
                              <td style={{ padding:'9px 12px' }}><StageBadge stage={r.onboarding_stage} /></td>
                              <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}><CycleBadge isNew={r.cycle_is_new} /></td>
                              <td style={{ padding:'9px 12px', color:MP.textMuted, fontFamily:MP.mono, fontSize:11.5, whiteSpace:'nowrap' }}>{formatIdDate(r.last_order_date)}</td>
                              <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                {r.last_contacted ? (
                                  <div style={{ display:'flex', flexDirection:'column', gap:2 }}>
                                    <Badge tone="neutral">{formatIdDate(r.last_contacted)}</Badge>
                                    {r.last_contact_source && <span style={{ fontSize:10, color:MP.textSubtle }}>via {r.last_contact_source}</span>}
                                  </div>
                                ) : <Badge tone="slate">Belum pernah</Badge>}
                              </td>
                              {tab === 'sudah' && (
                                <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                  <Badge tone={STATUS_TONE[r.followup_status] || 'neutral'}>{r.followup_status}</Badge>
                                </td>
                              )}
                              {tab === 'sudah' && <td style={{ padding:'9px 12px', color:MP.textMuted, maxWidth:200 }}>{r.followup_notes || '—'}</td>}
                              <td style={{ padding:'6px 12px', whiteSpace:'nowrap' }}>
                                <div style={{ display:'flex', gap:6 }}>
                                  {r.last_contacted
                                    ? <Button variant="secondary" size="sm" onClick={() => openModal(r)} style={{ color:MP.textMuted }}>✓ Catat lagi</Button>
                                    : <Button variant="primary" size="sm" onClick={() => openModal(r)}>Catat</Button>}
                                  {tab === 'sudah' && <Button variant="secondary" size="sm" onClick={() => revert(r.id)}>Revert</Button>}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <PaginationBar page={page} totalPages={totalPages} total={total} loading={loading}
                  onPrev={() => page > 1 && setPage(p => p - 1)}
                  onNext={() => page < totalPages && setPage(p => p + 1)} />
              </Card>
            </>
          )}
        </div>
  )

  const overlays = (
    <>
      <SegmentPickerModal open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={pickSegment} savedSegments={savedSegments} currentId={activeSegment?.id} />
      <CatatModal row={modalRow} status={modalStatus} notes={modalNotes} saving={modalSaving}
        onStatus={setModalStatus} onNotes={setModalNotes} onSave={saveModal} onClose={() => setModalRow(null)} />
      <Toast message={toast} onClose={() => setToast(null)} />
    </>
  )

  if (embedded) {
    return (
      <>
        {body}
        {overlays}
      </>
    )
  }

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary, position:'relative' }}>
      <Sidebar active="followup" navigate={navigate} user={user} onLogout={onLogout} />
      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0 }}>
        <Topbar
          title="Action To Do"
          subtitle="Dari Segmentasi — pilih segmen pelanggan, filter, lalu update status follow-up"
          right={
            <Button variant="secondary" size="sm" icon={exporting ? <Spinner size={12} /> : Icon.download(13)}
              disabled={!activeSegment || exporting} onClick={handleExport}>
              {exporting ? 'Mengekspor…' : 'Export .xlsx'}
            </Button>
          }
        />
        {body}
      </div>
      {overlays}
    </div>
  )
}
