import React, { useState, useEffect, useCallback, useRef } from 'react'
import { MP, Badge, MarketplaceBadge, BrandBadge, Button, Card, Spinner, CopyBtn } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { PRIORITY_META } from '../utils/priority.js'

const PAGE_SIZE = 100

const CP_BUCKETS = [
  { id: 1, label: 'Just Sent', sub: 'H+0',  countKey: 'cp1', desc: 'Tanyakan penerimaan barang & request review.',
    fg: '#047857', dot: '#10B981', bgActive: '#ECFDF5', borderActive: '#A7F3D0' },
  { id: 2, label: '14 Hari',   sub: 'H+14', countKey: 'cp2', desc: 'Cek hasil pemakaian, tawarkan tips & cross-sell.',
    fg: '#B45309', dot: '#F59E0B', bgActive: '#FFFBEB', borderActive: '#FDE68A' },
  { id: 3, label: '28 Hari',   sub: 'H+28', countKey: 'cp3', desc: 'Trigger repurchase — produk kemungkinan hampir habis.',
    fg: '#C2410C', dot: '#F97316', bgActive: '#FFF7ED', borderActive: '#FED7AA' },
]

const CP_TITLES = {
  1: 'Just Sent — Hari Paket Dikirim',
  2: '14 Hari — 14 Hari Setelah Paket Diterima',
  3: '28 Hari — 28 Hari Setelah Paket Diterima',
}

const CP_STATUS_OPTIONS = [
  { value:'Sent',      label:'Pesan Telah Dikirim', icon:'📤' },
  { value:'Responded', label:'Customer Merespon',   icon:'✅' },
  { value:'Skip',      label:'Skip',                icon:'⏭' },
]

// Aksi button reflects the row's already-actioned state instead of always
// saying "Tandai" — button stays clickable either way so CS can still
// correct a wrong tap (Pending/Due aren't listed: those render the default
// "Tandai CP{n} →" primary button instead of a status pill).
const CP_ACTIONED_STATUS_META = {
  Sent:      { label:'Pesan Terkirim',    icon:'📤', fg:'#1D4ED8', bg:'#DBEAFE' },
  Responded: { label:'Customer Merespon', icon:'✅', fg:'#047857', bg:'#DCFCE7' },
  Skip:      { label:'Skip',              icon:'⏭', fg:'#475569', bg:'#E2E8F0' },
  Done:      { label:'Selesai',           icon:'✅', fg:'#047857', bg:'#DCFCE7' },
}

const GRAD_REASON_LABEL = {
  all_complete:            'Selesai 3 Checkpoint',
  repeat_purchase:         'Repeat Purchase',
  superseded_by_new_order: 'Pembelian Baru',
}

// The two screens that write to the contact log. '' keeps both.
const HISTORY_SOURCES = [
  { id: '',           label: 'Semua' },
  { id: 'Onboarding', label: 'Onboarding' },
  { id: 'Follow Up',  label: 'Follow Up' },
]

const SOURCE_META = {
  'Onboarding': { tone: 'teal',  bg: MP.accentSoftBg, fg: MP.accent },
  'Follow Up':  { tone: 'amber', bg: '#FEF3C7',       fg: '#B45309' },
}

const HISTORY_PERIOD_PRESETS = [
  { id:'today',  label:'Hari Ini'   },
  { id:'week',   label:'Minggu Ini' },
  { id:'month',  label:'Bulan Ini'  },
  { id:'custom', label:'Custom'     },
]

// Local (not UTC) calendar date — contacted_at is UTC in the DB but the
// period filters must line up with the user's own WIB calendar day, same
// reasoning as db/journey.js's localDateISO().
function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function getMondayISO() {
  const now = new Date()
  const day = now.getDay()
  const diff = day === 0 ? -6 : 1 - day
  const monday = new Date(now)
  monday.setDate(now.getDate() + diff)
  return localDateISO(monday)
}

function getMonthStartISO() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

function formatIdDate(d) {
  if (!d) return '—'
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  const [y,m,day] = d.split(' ')[0].split('-')
  return `${parseInt(day,10)} ${months[parseInt(m,10)-1]} ${y}`
}

const PRIORITY_TIERS = [1, 2, 3, 4]

function fmtNum(n) {
  return (parseInt(n, 10) || 0).toLocaleString('id-ID')
}

function PlainTh({ children, align = 'left' }) {
  return (
    <th style={{
      textAlign: align, padding:'8px 12px', fontWeight:500,
      borderBottom:'1px solid '+MP.border, fontSize:10.5,
      letterSpacing:0.4, textTransform:'uppercase', whiteSpace:'nowrap',
      color: MP.textMuted,
    }}>
      {children}
    </th>
  )
}

function SortTh({ col, sort, onSort, children, align = 'left' }) {
  const isActive = sort.column === col && sort.mode !== 0
  const indicator = !isActive
    ? <span style={{ opacity:0.25, fontSize:9, marginLeft:3 }}>↕</span>
    : sort.mode === 1
      ? <span style={{ color:MP.accent, fontSize:10, marginLeft:3 }}>↑</span>
      : <span style={{ color:MP.accent, fontSize:10, marginLeft:3 }}>↓</span>
  return (
    <th onClick={() => onSort(col)} style={{
      textAlign: align, padding:'8px 12px', fontWeight:500,
      borderBottom:'1px solid '+MP.border, fontSize:10.5,
      letterSpacing:0.4, textTransform:'uppercase', whiteSpace:'nowrap',
      color: isActive ? MP.accent : MP.textMuted,
      background: isActive ? '#F0FDF4' : 'transparent',
      cursor:'pointer', userSelect:'none',
    }}>
      <span style={{ display:'inline-flex', alignItems:'center' }}>{children}{indicator}</span>
    </th>
  )
}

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
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="7" stroke="#34D399" strokeWidth="1.5"/>
        <path d="M5 8l2 2 4-4" stroke="#34D399" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      {message}
      <button onClick={onClose} style={{ background:'none', border:'none', color:'#9CA3AF', cursor:'pointer', padding:0, fontSize:14, lineHeight:1 }}>×</button>
    </div>
  )
}

function PaginationBar({ page, totalPages, total, loading, onPrev, onNext }) {
  if (totalPages <= 1 && total === 0) return null
  return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 16px', borderTop:'1px solid '+MP.border, background:'#FAFBFC', flexShrink:0 }}>
      <button
        onClick={onPrev}
        disabled={page <= 1 || loading}
        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 12px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color: page <= 1 ? MP.textSubtle : MP.textPrimary, fontSize:12.5, fontWeight:500, cursor: page <= 1 || loading ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.5 : 1 }}>
        ← Sebelumnya
      </button>

      <span style={{ fontSize:12.5, color:MP.textMuted }}>
        Halaman{' '}
        <span style={{ fontWeight:600, color:MP.textPrimary, fontFamily:MP.mono }}>{page}</span>
        {' '}dari{' '}
        <span style={{ fontWeight:600, color:MP.textPrimary, fontFamily:MP.mono }}>{totalPages}</span>
        {' '}
        <span style={{ color:MP.textSubtle }}>({fmtNum(total)} pelanggan)</span>
      </span>

      <button
        onClick={onNext}
        disabled={page >= totalPages || loading}
        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 12px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color: page >= totalPages ? MP.textSubtle : MP.textPrimary, fontSize:12.5, fontWeight:500, cursor: page >= totalPages || loading ? 'not-allowed' : 'pointer', opacity: page >= totalPages ? 0.5 : 1 }}>
        Berikutnya →
      </button>
    </div>
  )
}

function DueLabel({ days }) {
  if (days == null) return <span style={{ color: MP.textSubtle, fontSize: 12 }}>—</span>
  if (days === 0) return <Badge tone="amber">Hari ini</Badge>
  if (days < 0) return <Badge tone="red">{Math.abs(days)} hari lalu</Badge>
  if (days <= 3) return <Badge tone="amber">{days} hari lagi</Badge>
  return <Badge tone="neutral">{days} hari lagi</Badge>
}

// The two screens this component backs. They were one screen with a
// Baru/Existing toggle, which made "Follow Up" mean two different things
// depending on a control that was easy to miss. Same table, same three
// checkpoints, same queries — is_new is fixed by which entry the operator
// opened instead of by a switch inside it.
export const ONBOARDING_MODES = {
  new: {
    isNew: true,
    screenId: 'onboarding',
    title: 'Onboarding New',
    subtitle: 'Customer baru — Just Sent / 14 Hari / 28 Hari',
  },
  existing: {
    isNew: false,
    screenId: 'followup-existing',
    title: 'Follow Up Existing',
    subtitle: 'Customer existing — Just Sent / 14 Hari / 28 Hari',
  },
}

export default function Onboarding({ user, navigate, onLogout, mode = 'new' }) {
  const modeConfig = ONBOARDING_MODES[mode] || ONBOARDING_MODES.new
  const isNew = modeConfig.isNew
  const api = window.electronAPI.onboarding

  const [activeTab, setActiveTab] = useState('active') // 'active' | 'graduated' | 'history'
  const [checkpoint, setCheckpoint] = useState(1) // 1 | 2 | 3 — which bucket is selected
  const [filters, setFilters] = useState({ brand:'', marketplace:'', city:'', product:'', search:'', priority:'' })
  const [searchInput, setSearchInput] = useState('')
  const [sort, setSort] = useState({ column: null, mode: 0 }) // Aktif table only
  const [cityOptions, setCityOptions] = useState([])
  const [productOptions, setProductOptions] = useState([])

  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  const [gradRows, setGradRows] = useState([])
  const [gradTotal, setGradTotal] = useState(0)
  const [gradTotalPages, setGradTotalPages] = useState(1)
  const [gradPage, setGradPage] = useState(1)
  const [gradLoading, setGradLoading] = useState(false)

  const [historyRows, setHistoryRows] = useState([])
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyTotalPages, setHistoryTotalPages] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyStatusBreakdown, setHistoryStatusBreakdown] = useState([])
  const [historySourceBreakdown, setHistorySourceBreakdown] = useState([])
  // '' = both. Answers "which customers have we already reached, and from
  // where" — the two screens write to the same contact log, so a customer
  // handled on one can be recognised from the other.
  const [historySource, setHistorySource] = useState('')
  const [historyPeriod, setHistoryPeriod] = useState({
    preset: 'week', startDate: getMondayISO(), endDate: localDateISO(),
  })

  const [summary, setSummary] = useState({ cp1:0, cp2:0, cp3:0, graduated:0 })
  const [priorityCounts, setPriorityCounts] = useState(null) // null while loading
  const [countsTick, setCountsTick] = useState(0) // bumped when the queue changes
  const [selected, setSelected] = useState(new Set())

  const [modalRow, setModalRow] = useState(null)
  const [modalStatus, setModalStatus] = useState('Sent')
  const [modalNotes, setModalNotes] = useState('')
  const [modalSaving, setModalSaving] = useState(false)

  const [bulkStatus, setBulkStatus] = useState('Sent')
  const [bulkNotes, setBulkNotes] = useState('')
  const [bulkSaving, setBulkSaving] = useState(false)

  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const searchDebounce = useRef(null)

  function showToast(msg) {
    clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }

  useEffect(() => {
    window.electronAPI.segments.getFieldOptions('kota').then(opts => setCityOptions(opts || [])).catch(() => {})
    window.electronAPI.segments.getFieldOptions('product_bought').then(opts => setProductOptions(opts || [])).catch(() => {})
  }, [])

  const loadSummary = useCallback(async (f) => {
    try {
      const s = await api.getSummary({
        isNew,
        brand: f.brand || undefined,
        marketplace: f.marketplace || undefined,
        city: f.city || undefined,
        product: f.product || undefined,
      })
      setSummary(s)
    } catch(e) { console.error(e) }
  }, [api, isNew])

  const loadData = useCallback(async (f, cp, pg, sortParams = {}) => {
    setLoading(true)
    try {
      const result = await api.getList({
        isNew,
        checkpoint: cp,
        brand: f.brand || undefined,
        marketplace: f.marketplace || undefined,
        city: f.city || undefined,
        product: f.product || undefined,
        search: f.search || undefined,
        priority: f.priority || undefined,
        page: pg,
        pageSize: PAGE_SIZE,
        ...sortParams,
      })
      setRows(result.rows)
      setTotal(result.total)
      setTotalPages(result.totalPages)
      setSelected(new Set())
    } catch(e) { console.error(e) }
    setLoading(false)
  }, [api, isNew])

  const loadGraduated = useCallback(async (f, pg) => {
    setGradLoading(true)
    try {
      const result = await api.getGraduatedList({
        isNew,
        brand: f.brand || undefined,
        marketplace: f.marketplace || undefined,
        search: f.search || undefined,
        page: pg,
        pageSize: PAGE_SIZE,
      })
      setGradRows(result.rows)
      setGradTotal(result.total)
      setGradTotalPages(result.totalPages)
    } catch(e) { console.error(e) }
    setGradLoading(false)
  }, [api, isNew])

  const loadHistory = useCallback(async (f, pg, period, src) => {
    setHistoryLoading(true)
    try {
      const result = await api.getContactHistory({
        isNew,
        brand: f.brand || undefined,
        marketplace: f.marketplace || undefined,
        search: f.search || undefined,
        startDate: period.startDate || undefined,
        endDate: period.endDate || undefined,
        source: src || undefined,
        page: pg,
        pageSize: PAGE_SIZE,
      })
      setHistoryRows(result.rows)
      setHistoryTotal(result.total)
      setHistoryTotalPages(result.totalPages)
      setHistoryStatusBreakdown(result.statusBreakdown || [])
      setHistorySourceBreakdown(result.sourceBreakdown || [])
    } catch(e) { console.error(e) }
    setHistoryLoading(false)
  }, [api, isNew])

  useEffect(() => { loadSummary(filters) }, [loadSummary, isNew, filters])

  // The counts ignore the priority filter itself, so picking a tier does not
  // re-run a query that takes seconds on the CP3 backlog.
  useEffect(() => {
    if (activeTab !== 'active') return
    let alive = true
    setPriorityCounts(null)
    api.getPriorityCounts({
      isNew,
      checkpoint,
      brand: filters.brand || undefined,
      marketplace: filters.marketplace || undefined,
      city: filters.city || undefined,
      product: filters.product || undefined,
      search: filters.search || undefined,
    }).then(r => { if (alive) setPriorityCounts(r) }).catch(e => console.error(e))
    return () => { alive = false }
  }, [api, isNew, activeTab, checkpoint, filters.brand, filters.marketplace, filters.city, filters.product, filters.search, countsTick])

  function getSortParams() {
    if (!sort.column || sort.mode === 0) return {}
    return { sortColumn: sort.column, sortDirection: sort.mode === 1 ? 'asc' : 'desc' }
  }

  function handleSort(column) {
    const nextMode = sort.column !== column ? 1 : (sort.mode + 1) % 3
    const newSort = nextMode === 0 ? { column: null, mode: 0 } : { column, mode: nextMode }
    setSort(newSort)
    const newSortParams = newSort.column
      ? { sortColumn: newSort.column, sortDirection: newSort.mode === 1 ? 'asc' : 'desc' }
      : {}
    loadData(filters, checkpoint, page, newSortParams) // pass directly — don't rely on state update timing
  }

  useEffect(() => {
    if (activeTab !== 'active') return
    loadData(filters, checkpoint, page, getSortParams())
  }, [activeTab, filters, checkpoint, page, isNew]) // eslint-disable-line — sort excluded; handleSort calls loadData directly

  useEffect(() => {
    if (activeTab !== 'graduated') return
    loadGraduated(filters, gradPage)
  }, [activeTab, filters, gradPage, isNew]) // eslint-disable-line

  useEffect(() => {
    if (activeTab !== 'history') return
    loadHistory(filters, historyPage, historyPeriod, historySource)
  }, [activeTab, filters, historyPage, historyPeriod, historySource, isNew]) // eslint-disable-line

  function handleTabChange(tab) {
    if (tab === activeTab) return
    setActiveTab(tab)
    setSelected(new Set())
  }

  function handleCheckpointChange(cp) {
    if (cp === checkpoint) return
    setCheckpoint(cp)
    setPage(1)
    setSelected(new Set())
    setSort({ column: null, mode: 0 })
  }

  function handleHistoryPeriodPreset(preset) {
    setHistoryPage(1)
    if (preset === 'today') {
      const today = localDateISO()
      setHistoryPeriod({ preset, startDate: today, endDate: today })
    } else if (preset === 'week') {
      setHistoryPeriod({ preset, startDate: getMondayISO(), endDate: localDateISO() })
    } else if (preset === 'month') {
      setHistoryPeriod({ preset, startDate: getMonthStartISO(), endDate: localDateISO() })
    } else {
      setHistoryPeriod(p => ({ ...p, preset }))
    }
  }

  function handleHistoryDateChange(key, value) {
    setHistoryPage(1)
    setHistoryPeriod(p => ({ ...p, [key]: value }))
  }

  function handleFilterChange(key, value) {
    setFilters(f => ({ ...f, [key]: value }))
    setPage(1)
    setGradPage(1)
    setHistoryPage(1)
    setSelected(new Set())
    setSort({ column: null, mode: 0 })
  }

  function handleSearchInput(value) {
    setSearchInput(value)
    clearTimeout(searchDebounce.current)
    searchDebounce.current = setTimeout(() => {
      setFilters(f => ({ ...f, search: value }))
      setPage(1)
      setGradPage(1)
      setHistoryPage(1)
      setSelected(new Set())
      setSort({ column: null, mode: 0 })
    }, 300)
  }

  function refresh() {
    loadSummary(filters)
    setCountsTick(t => t + 1)
    if (activeTab === 'graduated') loadGraduated(filters, gradPage)
    else if (activeTab === 'history') loadHistory(filters, historyPage, historyPeriod, historySource)
    else loadData(filters, checkpoint, page, getSortParams())
  }

  function handlePrev() {
    if (activeTab === 'graduated') { if (gradPage > 1) setGradPage(p => p - 1); return }
    if (activeTab === 'history')   { if (historyPage > 1) setHistoryPage(p => p - 1); return }
    if (page > 1) setPage(p => p - 1)
  }

  function handleNext() {
    if (activeTab === 'graduated') { if (gradPage < gradTotalPages) setGradPage(p => p + 1); return }
    if (activeTab === 'history')   { if (historyPage < historyTotalPages) setHistoryPage(p => p + 1); return }
    if (page < totalPages) setPage(p => p + 1)
  }

  // ── Selection ──────────────────────────────────────────────────────────────

  const allOnPageSelected = rows.length > 0 && rows.every(r => selected.has(r.customer_id))

  function toggleAll() {
    if (allOnPageSelected) setSelected(new Set())
    else setSelected(new Set(rows.map(r => r.customer_id)))
  }

  function toggleRow(customerId) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(customerId)) next.delete(customerId)
      else next.add(customerId)
      return next
    })
  }

  // ── Mark Checkpoint Modal ──────────────────────────────────────────────────

  function openModal(row) {
    setModalRow(row)
    const currentStatus = row[`cp${checkpoint}_status`]
    setModalStatus(CP_STATUS_OPTIONS.some(o => o.value === currentStatus) ? currentStatus : 'Sent')
    setModalNotes('')
  }

  async function saveModal() {
    if (!modalRow) return
    setModalSaving(true)
    try {
      const result = await api.updateCheckpoint({
        customerId: modalRow.customer_id,
        checkpoint,
        status: modalStatus,
        notes: modalStatus === 'Skip' ? modalNotes : null,
        updatedBy: user.username,
      })
      setModalRow(null)
      await loadData(filters, checkpoint, page, getSortParams())
      loadSummary(filters)
      setCountsTick(t => t + 1)
      if (result.graduated) {
        showToast(`🎉 ${modalRow.username} lulus! Sekarang masuk pool Follow Up reguler.`)
      } else {
        showToast('Checkpoint berhasil diperbarui.')
      }
    } catch(e) { console.error(e) }
    setModalSaving(false)
  }

  // ── Bulk action ────────────────────────────────────────────────────────────

  async function applyBulk() {
    if (selected.size === 0) return
    setBulkSaving(true)
    try {
      const result = await api.bulkUpdateCheckpoint({
        customerIds: [...selected],
        checkpoint,
        status: bulkStatus,
        notes: bulkStatus === 'Skip' ? bulkNotes : null,
        updatedBy: user.username,
      })
      setBulkNotes('')
      setSelected(new Set())
      await loadData(filters, checkpoint, page, getSortParams())
      loadSummary(filters)
      setCountsTick(t => t + 1)
      showToast(`${result.updated} checkpoint diperbarui` + (result.graduated ? `, ${result.graduated} lulus 🎉` : ''))
    } catch(e) { console.error(e) }
    setBulkSaving(false)
  }

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active={modeConfig.screenId} navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0 }}>
        <Topbar
          title={modeConfig.title}
          subtitle={modeConfig.subtitle}
          right={
            <>
              <Button variant="secondary" size="sm" icon={<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M13 8a5 5 0 1 1-1.5-3.5M13 3v2.5h-2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                onClick={refresh} disabled={loading || gradLoading}>Refresh</Button>
              {/* Riwayat is the one tab whose contents are narrowed by things
                  that do not live in `filters` — the period and the source —
                  so the export has to be told about them or it writes out a
                  different set of rows than the one on screen. */}
              <Button variant="secondary" size="sm" onClick={() => window.electronAPI.export.onboardingXlsx(activeTab, {
                ...filters, checkpoint, isNew,
                ...(activeTab === 'history' ? {
                  startDate: historyPeriod.startDate,
                  endDate: historyPeriod.endDate,
                  source: historySource || undefined,
                } : {}),
              })}>
                Export .xlsx
              </Button>
            </>
          }
        />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:14 }}>
          {/* Checkpoint bucket cards — also act as the "Aktif" tab's selector */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap:10 }}>
            {CP_BUCKETS.map(b => {
              const isAct = activeTab === 'active' && checkpoint === b.id
              return (
                <div key={b.id}
                  onClick={() => { setActiveTab('active'); handleCheckpointChange(b.id) }}
                  style={{
                    cursor:'pointer', padding:14, borderRadius:12,
                    border:'1px solid '+(isAct ? b.borderActive : MP.border),
                    background:isAct ? b.bgActive : '#fff',
                    boxShadow:isAct ? '0 0 0 1px '+b.borderActive : 'none',
                  }}>
                  <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:6 }}>
                    <span style={{ width:7, height:7, borderRadius:4, background:b.dot, flexShrink:0 }} />
                    <span style={{ fontSize:11.5, fontWeight:600, color:b.fg }}>{b.label}</span>
                    <span style={{ marginLeft:'auto', fontSize:10.5, fontWeight:600, color:b.fg, background:b.bgActive, padding:'2px 7px', borderRadius:999 }}>{b.sub}</span>
                  </div>
                  <div style={{ fontSize:24, fontWeight:600, fontFamily:MP.mono, letterSpacing:-0.5 }}>{fmtNum(summary[b.countKey])}</div>
                  <div style={{ fontSize:11.5, color:MP.textMuted, marginTop:4 }}>{b.desc}</div>
                </div>
              )
            })}
          </div>

          {/* Riwayat Kontak period presets */}
          {activeTab === 'history' && (
            <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
              {HISTORY_PERIOD_PRESETS.map(p => {
                const isAct = historyPeriod.preset === p.id
                return (
                  <button key={p.id} onClick={() => handleHistoryPeriodPreset(p.id)}
                    style={{ padding:'5px 12px', borderRadius:6, border:'1px solid '+(isAct?MP.accent:MP.border), background:isAct?MP.accentSoftBg:'#fff', color:isAct?MP.accent:MP.textMuted, fontSize:12, fontWeight:isAct?600:500, cursor:'pointer', fontFamily:MP.sans }}>
                    {p.label}
                  </button>
                )
              })}
              {historyPeriod.preset === 'custom' ? (
                <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                  <span style={{ fontSize:11.5, color:MP.textMuted }}>Dari:</span>
                  <input type="date" value={historyPeriod.startDate}
                    onChange={e => handleHistoryDateChange('startDate', e.target.value)}
                    style={{ padding:'4px 8px', borderRadius:6, border:'1px solid '+MP.border, fontSize:12, fontFamily:MP.sans, color:MP.textPrimary, outline:'none', background:'#fff' }} />
                  <span style={{ fontSize:11.5, color:MP.textMuted }}>Sampai:</span>
                  <input type="date" value={historyPeriod.endDate}
                    onChange={e => handleHistoryDateChange('endDate', e.target.value)}
                    style={{ padding:'4px 8px', borderRadius:6, border:'1px solid '+MP.border, fontSize:12, fontFamily:MP.sans, color:MP.textPrimary, outline:'none', background:'#fff' }} />
                </div>
              ) : (
                <span style={{ fontSize:11.5, color:MP.textMuted }}>
                  {formatIdDate(historyPeriod.startDate)} – {formatIdDate(historyPeriod.endDate)}
                </span>
              )}
              <span style={{ width:1, height:20, background:MP.border, margin:'0 2px' }} />
              <span style={{ fontSize:11.5, color:MP.textMuted }}>Sumber:</span>
              {HISTORY_SOURCES.map(src => {
                const isAct = historySource === src.id
                return (
                  <button key={src.id || 'all'} onClick={() => { setHistorySource(src.id); setHistoryPage(1) }}
                    style={{ padding:'5px 12px', borderRadius:6, border:'1px solid '+(isAct?MP.accent:MP.border), background:isAct?MP.accentSoftBg:'#fff', color:isAct?MP.accent:MP.textMuted, fontSize:12, fontWeight:isAct?600:500, cursor:'pointer', fontFamily:MP.sans }}>
                    {src.label}
                  </button>
                )
              })}
              <span style={{ flex:1 }} />
              {historyLoading && <Spinner />}
            </div>
          )}

          {/* Filters */}
          <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            {[
              { key:'brand',       label:'Brand',       options:['All','Amura','Reglow'] },
              { key:'marketplace', label:'Marketplace', options:['All','Shopee','TikTok Shop'] },
            ].map(({ key, label, options }) => (
              <select key={key} value={filters[key]||'All'}
                onChange={e => handleFilterChange(key, e.target.value==='All'?'':e.target.value)}
                disabled={loading || gradLoading}
                style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none', opacity:(loading||gradLoading)?0.6:1, maxWidth:150, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                {options.map(o => <option key={o} value={o==='All'?'':o}>{label}: {o}</option>)}
              </select>
            ))}
            {activeTab === 'active' && (
              <>
                <select value={filters.city||''} onChange={e => handleFilterChange('city', e.target.value)}
                  disabled={loading}
                  style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none', opacity:loading?0.6:1, maxWidth:150, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                  <option value="">Kota: All</option>
                  {cityOptions.map(o => <option key={o.value} value={o.value}>Kota: {o.label}</option>)}
                </select>
                <select value={filters.product||''} onChange={e => handleFilterChange('product', e.target.value)}
                  disabled={loading}
                  style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none', opacity:loading?0.6:1, maxWidth:170, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                  <option value="">Product: All</option>
                  {productOptions.map(o => <option key={o.value} value={o.value}>Product: {o.label}</option>)}
                </select>
              </>
            )}
            <div style={{ display:'flex', alignItems:'center', gap:6, border:'1px solid '+MP.border, borderRadius:6, padding:'5px 9px', background:'#fff', fontSize:12, color:MP.textMuted, minWidth:160, maxWidth:220, flex:'1 1 160px', opacity:(loading||gradLoading)?0.6:1 }}>
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.5"/><path d="M11 11l3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
              <input value={searchInput} onChange={e => handleSearchInput(e.target.value)}
                disabled={loading || gradLoading}
                placeholder="Cari username…"
                style={{ border:'none', outline:'none', fontSize:12, fontFamily:MP.sans, flex:1, background:'transparent', color:MP.textPrimary }} />
            </div>
            <span style={{ flex:1 }} />
            {(loading || gradLoading) && <Spinner />}
          </div>

          {/* Priority filter, with how many customers each tier holds in this checkpoint */}
          {activeTab === 'active' && (
            <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
              <span style={{ fontSize:11.5, color:MP.textMuted }}>Prioritas:</span>
              {[{ id:'', label:'Semua', count:priorityCounts?.total }, ...PRIORITY_TIERS.map(p => ({
                id:String(p), label:`P${p} · ${PRIORITY_META[p].short}`, count:priorityCounts?.counts[p], title:PRIORITY_META[p].title,
              }))].map(t => {
                const isAct = (filters.priority || '') === t.id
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
            </div>
          )}

          {/* Bulk action bar */}
          {activeTab === 'active' && selected.size > 0 && (
            <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', background:'#EFF6FF', border:'1px solid #BFDBFE', borderRadius:8, fontSize:12.5, flexWrap:'wrap' }}>
              <span style={{ fontWeight:600, color:'#1D4ED8' }}>
                {selected.size} pelanggan dipilih
              </span>
              <span style={{ flex:1 }} />
              <span style={{ color:'#93C5FD' }}>Tandai CP{checkpoint} →</span>
              <select value={bulkStatus} onChange={e => { setBulkStatus(e.target.value); setBulkNotes('') }}
                style={{ padding:'4px 8px', borderRadius:6, border:'1px solid #BFDBFE', fontSize:12, background:'#fff', color:MP.textPrimary, cursor:'pointer', outline:'none' }}>
                {CP_STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.icon} {o.label}</option>)}
              </select>
              {bulkStatus === 'Skip' && (
                <input value={bulkNotes} onChange={e => setBulkNotes(e.target.value)} placeholder="Alasan skip…"
                  style={{ padding:'4px 9px', borderRadius:6, border:'1px solid #BFDBFE', fontSize:12, fontFamily:MP.sans, background:'#fff', color:MP.textPrimary, outline:'none', minWidth:180 }} />
              )}
              <Button variant="primary" size="sm" disabled={bulkSaving} onClick={applyBulk}>
                {bulkSaving ? 'Menyimpan…' : 'Terapkan'}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setSelected(new Set())}>Batal</Button>
            </div>
          )}

          {/* Table card */}
          <Card padding={0} style={{ flex:1, minHeight:0, minWidth:0, display:'flex', flexDirection:'column', position:'relative' }}>
            {/* Tab strip */}
            <div style={{ display:'flex', alignItems:'center', borderBottom:'1px solid '+MP.border, padding:'0 16px', gap:0 }}>
              {[
                { id:'active',    label:'Aktif',         count:summary.cp1 + summary.cp2 + summary.cp3 },
                { id:'graduated', label:'Sudah Lulus',   count:summary.graduated },
                { id:'history',   label:'Riwayat Kontak' },
              ].map(t => {
                const isActive = t.id === activeTab
                return (
                  <div key={t.id} onClick={() => handleTabChange(t.id)}
                    style={{ display:'inline-flex', alignItems:'center', gap:8, padding:'12px 14px', fontSize:13, fontWeight:isActive?600:500, color:isActive?MP.textPrimary:MP.textMuted, borderBottom:'2px solid '+(isActive?MP.accent:'transparent'), marginBottom:-1, cursor:'pointer' }}>
                    <span>{t.label}</span>
                    {t.count !== undefined && (
                      <span style={{ fontSize:10.5, fontFamily:MP.mono, fontWeight:600, padding:'1px 6px', borderRadius:4, background:isActive?MP.accentSoftBg:'#F3F4F6', color:isActive?MP.accent:MP.textMuted }}>
                        {fmtNum(t.count)}
                      </span>
                    )}
                  </div>
                )
              })}
              <span style={{ flex:1 }} />
              {activeTab === 'active' && !sort.column && (
                <span style={{ fontSize:11.5, color:MP.textMuted, padding:'0 10px' }}>
                  Urutan: prioritas P1 sampai P4, lalu jatuh tempo
                </span>
              )}
              <span style={{ fontSize:11.5, color:MP.textMuted, padding:'0 4px' }}>
                <b style={{ color:MP.textPrimary, fontWeight:500, fontFamily:MP.mono }}>
                  {fmtNum(activeTab === 'active' ? total : activeTab === 'graduated' ? gradTotal : historyTotal)}
                </b> results
              </span>
            </div>

            {activeTab === 'active' ? (
              total === 0 && !loading ? (
                <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', padding:'40px 20px' }}>
                  <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:12, textAlign:'center', maxWidth:380 }}>
                    <div style={{ width:56, height:56, borderRadius:14, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center' }}>
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M5 12l4 4 10-10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                    </div>
                    <div style={{ fontSize:15, fontWeight:600 }}>Tidak ada pelanggan di checkpoint ini</div>
                    <div style={{ fontSize:12.5, color:MP.textMuted, lineHeight:1.55 }}>Semua pelanggan di bucket "{CP_BUCKETS.find(b=>b.id===checkpoint)?.label}" sudah ditindaklanjuti, atau belum ada yang memenuhi kriteria saat ini.</div>
                  </div>
                </div>
              ) : (
                <>
                  {loading && rows.length === 0 ? (
                    <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:12, color:MP.textMuted, fontSize:13 }}>
                      <Spinner size={16} />
                      Memuat data…
                    </div>
                  ) : (
                    <div style={{ flex:1, overflow:'auto', minHeight:0, minWidth:0, position:'relative' }}>
                      {loading && (
                        <div style={{ position:'absolute', top:0, left:0, right:0, height:2, background:MP.accentSoftBg, zIndex:10 }}>
                          <div style={{ height:'100%', width:'40%', background:MP.accent, animation:'progress-bar 1s ease-in-out infinite' }} />
                        </div>
                      )}
                      <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                        <thead style={{ background:'#FAFBFC', position:'sticky', top:0, zIndex:1 }}>
                          <tr>
                            <th style={{ padding:'8px 12px', borderBottom:'1px solid '+MP.border, width:36 }}>
                              <input type="checkbox" checked={allOnPageSelected} onChange={toggleAll}
                                style={{ width:14, height:14, cursor:'pointer', accentColor:MP.accent }} />
                            </th>
                            <SortTh col="priority" sort={sort} onSort={handleSort}>Prioritas</SortTh>
                            <SortTh col="username" sort={sort} onSort={handleSort}>Username</SortTh>
                            <SortTh col="recipient" sort={sort} onSort={handleSort}>Recipient</SortTh>
                            <SortTh col="city" sort={sort} onSort={handleSort}>Kota / Provinsi</SortTh>
                            <SortTh col="marketplace" sort={sort} onSort={handleSort}>Marketplace · Brand</SortTh>
                            <SortTh col="product" sort={sort} onSort={handleSort}>Product</SortTh>
                            <SortTh col="due_date" sort={sort} onSort={handleSort}>Jatuh Tempo</SortTh>
                            <SortTh col="days" sort={sort} onSort={handleSort}>Days</SortTh>
                            <SortTh col="order_id" sort={sort} onSort={handleSort}>Order ID</SortTh>
                            <PlainTh>Aksi</PlainTh>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r, i) => {
                            const isSelected = selected.has(r.customer_id)
                            return (
                              <tr key={r.customer_id}
                                style={{ borderBottom:i<rows.length-1?'1px solid '+MP.border:'none', background:isSelected?'#EFF6FF':'transparent' }}
                                onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background='#FAFBFC' }}
                                onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background='transparent' }}>
                                <td style={{ padding:'8px 12px' }}>
                                  <input type="checkbox" checked={isSelected} onChange={() => toggleRow(r.customer_id)}
                                    style={{ width:14, height:14, cursor:'pointer', accentColor:MP.accent }} />
                                </td>
                                <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                  {PRIORITY_META[r.priority] && (
                                    <span title={PRIORITY_META[r.priority].title}>
                                      <Badge tone={PRIORITY_META[r.priority].tone} mono>P{r.priority}</Badge>
                                    </span>
                                  )}
                                </td>
                                <td style={{ padding:'9px 12px', fontFamily:MP.mono, whiteSpace:'nowrap' }} title={r.username}>
                                  <span style={{ display:'inline-flex', alignItems:'center', gap:5 }}>
                                    {r.username && r.username.length > 20 ? r.username.slice(0,20)+'…' : (r.username||'—')}
                                    {r.username && <CopyBtn text={r.username} label="username" />}
                                  </span>
                                </td>
                                <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }} title={r.recipient_name}>
                                  {r.recipient_name && r.recipient_name.length > 18 ? r.recipient_name.slice(0,18)+'…' : (r.recipient_name||'—')}
                                </td>
                                <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }} title={r.city || ''}>
                                  <div>{r.city && r.city.length > 22 ? r.city.slice(0,22)+'…' : (r.city || '—')}</div>
                                  <div style={{ fontSize:11, color:MP.textMuted }}>{r.province || ''}</div>
                                </td>
                                <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                  <div style={{ display:'flex', gap:5 }}>
                                    <MarketplaceBadge name={r.marketplace} />
                                    <BrandBadge name={r.brand} />
                                  </div>
                                </td>
                                <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }} title={(r.products || []).join('\n') || r.product_name}>
                                  {(() => {
                                    const products = r.products || []
                                    if (!products.length) return '—'
                                    const first = products[0].length > 24 ? products[0].slice(0,24)+'…' : products[0]
                                    return (
                                      <span style={{ display:'inline-flex', alignItems:'center', gap:5 }}>
                                        {first}
                                        {products.length > 1 && <span style={{ fontSize:11, color:MP.textMuted }}>+{products.length - 1}</span>}
                                        <CopyBtn text={products.join(', ')} label="nama produk" />
                                      </span>
                                    )
                                  })()}
                                </td>
                                <td style={{ padding:'9px 12px', fontFamily:MP.mono, fontSize:11.5, color:MP.textMuted, whiteSpace:'nowrap' }}>
                                  {formatIdDate(r.due_date)}
                                </td>
                                <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                  <DueLabel days={r.days_until_due} />
                                </td>
                                <td style={{ padding:'9px 12px', fontFamily:MP.mono, fontSize:11.5, whiteSpace:'nowrap' }}>
                                  <span style={{ display:'inline-flex', alignItems:'center', gap:5 }}>
                                    {r.order_id || '—'}
                                    {r.order_id && <CopyBtn text={r.order_id} label="Order ID" />}
                                  </span>
                                </td>
                                <td style={{ padding:'6px 12px', whiteSpace:'nowrap' }}>
                                  {(() => {
                                    const meta = CP_ACTIONED_STATUS_META[r[`cp${checkpoint}_status`]]
                                    return meta ? (
                                      <button onClick={() => openModal(r)} title="Klik untuk ubah status"
                                        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'6px 12px', borderRadius:7, border:'1px solid transparent', background:meta.bg, color:meta.fg, fontSize:12.5, fontWeight:600, cursor:'pointer' }}>
                                        {meta.icon} {meta.label}
                                      </button>
                                    ) : (
                                      <Button variant="primary" size="sm" onClick={() => openModal(r)}>
                                        Tandai CP{checkpoint} →
                                      </Button>
                                    )
                                  })()}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <PaginationBar
                    page={page}
                    totalPages={totalPages}
                    total={total}
                    loading={loading}
                    onPrev={handlePrev}
                    onNext={handleNext}
                  />
                </>
              )
            ) : activeTab === 'graduated' ? (
              gradTotal === 0 && !gradLoading ? (
                <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', padding:'40px 20px' }}>
                  <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:12, textAlign:'center', maxWidth:380 }}>
                    <div style={{ width:56, height:56, borderRadius:14, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center' }}>
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M12 6v6l4 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2"/></svg>
                    </div>
                    <div style={{ fontSize:15, fontWeight:600 }}>Belum ada pelanggan yang lulus</div>
                    <div style={{ fontSize:12.5, color:MP.textMuted, lineHeight:1.55 }}>Pelanggan otomatis pindah ke sini setelah menyelesaikan 3 checkpoint atau melakukan pembelian ulang.</div>
                  </div>
                </div>
              ) : (
                <>
                  {gradLoading && gradRows.length === 0 ? (
                    <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', gap:12, color:MP.textMuted, fontSize:13 }}>
                      <Spinner size={16} />
                      Memuat data…
                    </div>
                  ) : (
                    <div style={{ flex:1, overflow:'auto', minHeight:0, minWidth:0, position:'relative' }}>
                      {gradLoading && (
                        <div style={{ position:'absolute', top:0, left:0, right:0, height:2, background:MP.accentSoftBg, zIndex:10 }}>
                          <div style={{ height:'100%', width:'40%', background:MP.accent, animation:'progress-bar 1s ease-in-out infinite' }} />
                        </div>
                      )}
                      <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                        <thead style={{ background:'#FAFBFC', position:'sticky', top:0, zIndex:1 }}>
                          <tr>
                            <PlainTh align="center">No</PlainTh>
                            <PlainTh>Username</PlainTh>
                            <PlainTh>Marketplace · Brand</PlainTh>
                            <PlainTh align="center">Total Pesanan</PlainTh>
                            <PlainTh>Lulus Pada</PlainTh>
                            <PlainTh>Sebab</PlainTh>
                          </tr>
                        </thead>
                        <tbody>
                          {gradRows.map((r, i) => (
                            <tr key={r.journey_id ?? r.customer_id}
                              style={{ borderBottom:i<gradRows.length-1?'1px solid '+MP.border:'none' }}
                              onMouseEnter={e => e.currentTarget.style.background='#FAFBFC'}
                              onMouseLeave={e => e.currentTarget.style.background='transparent'}>
                              <td style={{ padding:'9px 12px', textAlign:'center', fontFamily:MP.mono, color:MP.textMuted, fontSize:11.5 }}>
                                {(gradPage-1)*PAGE_SIZE+i+1}
                              </td>
                              <td style={{ padding:'9px 12px', fontFamily:MP.mono, whiteSpace:'nowrap' }} title={r.username}>
                                {r.username && r.username.length > 25 ? r.username.slice(0,25)+'…' : (r.username||'—')}
                              </td>
                              <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                <div style={{ display:'flex', gap:5 }}>
                                  <MarketplaceBadge name={r.marketplace} />
                                  <BrandBadge name={r.brand} />
                                </div>
                              </td>
                              <td style={{ padding:'9px 12px', textAlign:'center', fontFamily:MP.mono }}>{fmtNum(r.total_orders)}</td>
                              <td style={{ padding:'9px 12px', fontFamily:MP.mono, fontSize:11.5, color:MP.textMuted, whiteSpace:'nowrap' }}>{formatIdDate(r.graduated_at)}</td>
                              <td style={{ padding:'9px 12px', whiteSpace:'nowrap' }}>
                                <Badge tone={(r.graduated_reason === 'repeat_purchase' || r.graduated_reason === 'superseded_by_new_order') ? 'teal' : 'blue'}>
                                  {GRAD_REASON_LABEL[r.graduated_reason] || r.graduated_reason || '—'}
                                </Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <PaginationBar
                    page={gradPage}
                    totalPages={gradTotalPages}
                    total={gradTotal}
                    loading={gradLoading}
                    onPrev={handlePrev}
                    onNext={handleNext}
                  />
                </>
              )
            ) : (
              <>
                {/* Summary chips — counts for the selected period */}
                <div style={{ display:'flex', alignItems:'center', gap:8, padding:'10px 16px', borderBottom:'1px solid '+MP.border, flexWrap:'wrap' }}>
                  <span style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'4px 12px', borderRadius:999, fontSize:12, fontWeight:500, background:'#F3F4F6', color:'#374151' }}>
                    Baris log: <b style={{ fontFamily:MP.mono, marginLeft:4 }}>{fmtNum(historyTotal)}</b>
                  </span>
                  {/* Distinct customers, not contacts: the question these
                      answer is how many people have been reached through each
                      screen, and one person can be contacted several times. */}
                  {historySourceBreakdown.map(s => (
                    <span key={s.source} style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'4px 12px', borderRadius:999, fontSize:12, fontWeight:500, background:SOURCE_META[s.source]?.bg||'#F3F4F6', color:SOURCE_META[s.source]?.fg||'#374151' }}>
                      via {s.source}: <b style={{ fontFamily:MP.mono, marginLeft:4 }}>{fmtNum(s.customers)}</b> customer
                    </span>
                  ))}
                  {historyStatusBreakdown.map(s => (
                    <span key={s.status} style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'4px 12px', borderRadius:999, fontSize:12, fontWeight:500, background:(CP_ACTIONED_STATUS_META[s.status]?.bg)||'#F3F4F6', color:(CP_ACTIONED_STATUS_META[s.status]?.fg)||'#374151' }}>
                      {s.status}: <b style={{ fontFamily:MP.mono, marginLeft:4 }}>{fmtNum(s.count)}</b>
                    </span>
                  ))}
                  {/* This tab lists every log row, so it runs higher than the
                      KPI: a re-marked checkpoint and a To do contact that
                      closed a checkpoint each appear here as their own row. */}
                  <span style={{ flexBasis:'100%', fontSize:11.5, color:MP.textMuted }}>
                    Ini catatan mentah, bukan angka KPI. Tanda ulang checkpoint tercatat sebagai baris baru.
                    Angka KPI Onboarding dan Follow Up ada di Performa CS.
                  </span>
                </div>

                {historyTotal === 0 && !historyLoading ? (
                  <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', padding:'40px 20px' }}>
                    <div style={{ fontSize:13, color:MP.textMuted }}>Belum ada riwayat kontak dalam periode ini.</div>
                  </div>
                ) : (
                  <>
                  <div style={{ flex:1, overflow:'auto', minHeight:0, minWidth:0 }}>
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                      <thead style={{ background:'#FAFBFC', position:'sticky', top:0, zIndex:1 }}>
                        <tr>
                          <PlainTh>Username</PlainTh>
                          <PlainTh>Marketplace · Brand</PlainTh>
                          <PlainTh align="center">Sumber</PlainTh>
                          <PlainTh align="center">Checkpoint</PlainTh>
                          <PlainTh>Status</PlainTh>
                          <PlainTh>Dikontak Pada</PlainTh>
                          <PlainTh>Catatan</PlainTh>
                          <PlainTh>Oleh</PlainTh>
                        </tr>
                      </thead>
                      <tbody>
                        {historyRows.map((r, i) => (
                          <tr key={r.log_id} style={{ borderBottom:i<historyRows.length-1?'1px solid '+MP.border:'none' }}>
                            <td style={{ padding:'9px 12px', fontFamily:MP.mono }}>{r.username || '—'}</td>
                            <td style={{ padding:'9px 12px' }}>
                              <div style={{ display:'flex', gap:5 }}>
                                <MarketplaceBadge name={r.marketplace} />
                                <BrandBadge name={r.brand} />
                              </div>
                            </td>
                            <td style={{ padding:'9px 12px', textAlign:'center' }}>
                              <Badge tone={SOURCE_META[r.source]?.tone || 'gray'}>{r.source}</Badge>
                            </td>
                            {/* A Follow Up contact that arrived while no
                                checkpoint was open belongs to no checkpoint. */}
                            <td style={{ padding:'9px 12px', textAlign:'center' }}>
                              {r.checkpoint ? <Badge tone="blue" mono>CP{r.checkpoint}</Badge> : <span style={{ color:MP.textSubtle }}>—</span>}
                            </td>
                            <td style={{ padding:'9px 12px' }}>{r.status}</td>
                            <td style={{ padding:'9px 12px', fontFamily:MP.mono, fontSize:11.5 }}>{formatIdDate(r.contacted_at)}</td>
                            <td style={{ padding:'9px 12px', color:MP.textMuted }}>{r.notes || '—'}</td>
                            <td style={{ padding:'9px 12px', color:MP.textMuted }}>{r.updated_by || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <PaginationBar page={historyPage} totalPages={historyTotalPages} total={historyTotal} loading={historyLoading} onPrev={handlePrev} onNext={handleNext} />
                  </>
                )}
              </>
            )}
          </Card>
        </div>
      </div>

      {/* Mark Checkpoint Modal */}
      {modalRow && (
        <div style={{ position:'absolute', inset:0, background:'rgba(15,23,42,0.32)', display:'flex', alignItems:'center', justifyContent:'center', paddingLeft:'var(--mp-modal-offset)', paddingRight:'var(--mp-modal-gutter)', paddingTop:'var(--mp-modal-gutter)', paddingBottom:'var(--mp-modal-gutter)', zIndex:50 }}>
          <div style={{ width:'100%', maxWidth:440, background:'#fff', border:'1px solid '+MP.border, borderRadius:12, boxShadow:'0 24px 60px rgba(15,23,42,.25)', display:'flex', flexDirection:'column', overflow:'hidden' }}>
            <div style={{ padding:'16px 20px 12px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'flex-start', gap:12 }}>
              <div style={{ width:32, height:32, borderRadius:8, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M3 8l3.5 3.5L13 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </div>
              <div style={{ flex:1, display:'flex', flexDirection:'column', lineHeight:1.3 }}>
                <span style={{ fontSize:14, fontWeight:600 }}>{CP_TITLES[checkpoint]}</span>
                <span style={{ fontSize:12, color:MP.textMuted, marginTop:2 }}>{modalRow.username} · {modalRow.marketplace}</span>
              </div>
              <span onClick={() => !modalSaving && setModalRow(null)}
                style={{ color:MP.textMuted, cursor:'pointer', marginTop:2 }}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
              </span>
            </div>

            <div style={{ padding:'18px 20px', display:'flex', flexDirection:'column', gap:14 }}>
              <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                <span style={{ fontSize:11, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600 }}>Status</span>
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  {CP_STATUS_OPTIONS.map(o => {
                    const isAct = modalStatus === o.value
                    return (
                      <div key={o.value} onClick={() => setModalStatus(o.value)}
                        style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 10px', borderRadius:7, cursor:'pointer', border:'1px solid '+(isAct?MP.accent:MP.border), background:isAct?MP.accentSoftBg:'#fff', fontWeight:isAct?500:400, fontSize:13 }}>
                        <span>{o.icon}</span>
                        {o.label}
                      </div>
                    )
                  })}
                </div>
              </div>

              {modalStatus === 'Skip' && (
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  <span style={{ fontSize:11, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600 }}>Alasan Skip</span>
                  <textarea value={modalNotes} onChange={e => setModalNotes(e.target.value)} rows={2} placeholder="Misal: nomor tidak aktif, sudah komplain di tiket lain, dll."
                    style={{ padding:'8px 10px', borderRadius:7, border:'1px solid '+MP.border, fontSize:12.5, fontFamily:MP.sans, outline:'none', color:MP.textPrimary, resize:'vertical' }} />
                </div>
              )}

              <div style={{ padding:'10px 12px', background:'#FFFBEB', border:'1px solid #FDE68A', borderRadius:7, fontSize:12, color:'#92400E', lineHeight:1.5 }}>
                ⚠️ Hubungi pelanggan via <b>in-app chat {modalRow.marketplace}</b>, bukan WhatsApp.
              </div>
            </div>

            <div style={{ padding:'12px 20px', display:'flex', gap:8, borderTop:'1px solid '+MP.border, background:'#FAFBFC', justifyContent:'flex-end' }}>
              <button onClick={() => setModalRow(null)} disabled={modalSaving}
                style={{ padding:'7px 16px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color:MP.textPrimary, fontSize:13, fontWeight:500, cursor:modalSaving?'not-allowed':'pointer', opacity:modalSaving?0.6:1 }}>
                Batal
              </button>
              <button onClick={saveModal} disabled={modalSaving}
                style={{ padding:'7px 16px', borderRadius:7, border:'none', background:MP.accent, color:'#fff', fontSize:13, fontWeight:500, cursor:modalSaving?'not-allowed':'pointer', opacity:modalSaving?0.6:1 }}>
                {modalSaving ? 'Menyimpan…' : 'Simpan & Lanjut →'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
