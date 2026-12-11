import React, { useState, useEffect, useCallback, useRef } from 'react'
import { MP, Icon, idr, Badge, SegmentBadge, MarketplaceBadge, BrandBadge, Button, Card, Spinner, SEGMENT_ORDER } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

const FILTER_OPTIONS = {
  brand:       ['All', 'Amura', 'Reglow'],
  marketplace: ['All', 'Shopee', 'TikTok Shop'],
  segment:     ['All', ...SEGMENT_ORDER],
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

// ── Sort header components ────────────────────────────────────────────────────

function SortTh({ col, sort, onSort, children, align = 'left' }) {
  const isActive = sort.column === col && sort.mode !== 0
  const indicator = sort.column !== col
    ? <span style={{ opacity:0.25, fontSize:9, marginLeft:3 }}>↕</span>
    : sort.mode === 1
      ? <span style={{ color:MP.accent, fontSize:10, marginLeft:3 }}>↑</span>
      : sort.mode === 2
        ? <span style={{ color:MP.accent, fontSize:10, marginLeft:3 }}>↓</span>
        : <span style={{ opacity:0.25, fontSize:9, marginLeft:3 }}>↕</span>
  return (
    <th onClick={() => onSort(col)} style={{
      textAlign: align,
      padding: '8px 14px',
      fontWeight: 500,
      borderBottom: '1px solid ' + MP.border,
      fontSize: 10.5,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      whiteSpace: 'nowrap',
      color: isActive ? MP.accent : MP.textMuted,
      background: isActive ? '#F0FDF4' : 'transparent',
      cursor: 'pointer',
      userSelect: 'none',
    }}>
      <span style={{ display:'inline-flex', alignItems:'center' }}>{children}{indicator}</span>
    </th>
  )
}

function PlainTh({ children, align = 'left' }) {
  return (
    <th style={{
      textAlign: align,
      padding: '8px 14px',
      fontWeight: 500,
      borderBottom: '1px solid ' + MP.border,
      fontSize: 10.5,
      letterSpacing: 0.4,
      textTransform: 'uppercase',
      whiteSpace: 'nowrap',
      color: MP.textMuted,
    }}>
      {children}
    </th>
  )
}

// ── Toast ─────────────────────────────────────────────────────────────────────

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

// ── Screen ────────────────────────────────────────────────────────────────────

export default function Customers({ user, navigate, onLogout }) {
  const [filters, setFilters]   = useState({ brand:'', marketplace:'', segment:'', page:1, pageSize:50 })
  const [rawSearch, setRawSearch] = useState('')
  const [search, setSearch]     = useState('')
  const [sort, setSort]         = useState({ column: null, mode: 0 })
  const [customers, setCustomers] = useState({ rows:[], total:0 })
  const [loading, setLoading]   = useState(false)
  const [exporting, setExporting] = useState(false)
  const [toast, setToast]       = useState(null)
  const searchTimer = useRef(null)
  const toastTimer  = useRef(null)

  function showToast(msg) {
    clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }

  function getSortParams() {
    if (!sort.column || sort.mode === 0) return {}
    return { sortColumn: sort.column, sortDirection: sort.mode === 1 ? 'asc' : 'desc' }
  }

  const load = useCallback(async (f, s, sortParams) => {
    setLoading(true)
    try {
      const result = await window.electronAPI.customers.list({ ...f, search: s || undefined, ...sortParams })
      setCustomers(result)
    } catch(e) { console.error(e) }
    setLoading(false)
  }, [])

  // Fires on filter/search change; sort changes handled directly in handleSort
  useEffect(() => {
    load(filters, search, getSortParams())
  }, [filters, search]) // eslint-disable-line — sort excluded; handleSort calls load directly

  function handleSearch(val) {
    setRawSearch(val)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      setSort({ column: null, mode: 0 })
      setSearch(val)
      setFilters(f => ({ ...f, page: 1 }))
    }, 300)
  }

  function setFilter(key, val) {
    setSort({ column: null, mode: 0 })
    setFilters(f => ({ ...f, [key]: val === 'All' ? '' : val, page: 1 }))
  }

  function handleSort(column) {
    const nextMode = sort.column !== column ? 1 : (sort.mode + 1) % 3
    const newSort = nextMode === 0 ? { column: null, mode: 0 } : { column, mode: nextMode }
    setSort(newSort)
    const newSortParams = newSort.column && newSort.mode !== 0
      ? { sortColumn: newSort.column, sortDirection: newSort.mode === 1 ? 'asc' : 'desc' }
      : {}
    load(filters, search, newSortParams)  // pass directly — don't rely on state update timing
  }

  async function handleExport() {
    setExporting(true)
    try {
      const result = await window.electronAPI.customers.exportXlsx({
        brand:       filters.brand       || undefined,
        marketplace: filters.marketplace || undefined,
        segment:     filters.segment     || undefined,
        search:      search              || undefined,
      })
      if (result.canceled) {
        // user canceled — no toast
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

  const { rows, total } = customers
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize))

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="customers" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar
          title="Customers"
          subtitle={loading ? 'Loading…' : `${total.toLocaleString('id-ID')} customers`}
          right={
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <div style={{ display:'flex', alignItems:'center', gap:6, border:'1px solid '+MP.border, borderRadius:7, padding:'6px 10px', height:30, fontSize:12, color:MP.textMuted, background:'#fff', minWidth:240 }}>
                <span style={{ color:MP.textSubtle }}>{Icon.search(13)}</span>
                <input value={rawSearch} onChange={e => handleSearch(e.target.value)} placeholder="Search customers…"
                  style={{ border:'none', outline:'none', fontSize:12, fontFamily:MP.sans, flex:1, background:'transparent', color:MP.textPrimary }} />
                {rawSearch && <span style={{ cursor:'pointer', color:MP.textSubtle }} onClick={() => { setRawSearch(''); setSearch(''); setFilters(f => ({ ...f, page:1 })) }}>{Icon.x(11)}</span>}
              </div>
              <Button
                variant="primary" size="sm"
                icon={exporting ? <Spinner size={12} /> : Icon.download(13)}
                disabled={exporting}
                onClick={handleExport}>
                {exporting ? 'Mengekspor…' : 'Export .xlsx'}
              </Button>
            </div>
          }
        />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          {/* Filter bar */}
          <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            <span style={{ fontSize:11.5, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600, marginRight:4 }}>Filters</span>
            {[
              { key:'brand',       label:'Brand',       options:FILTER_OPTIONS.brand,       value: filters.brand || 'All' },
              { key:'marketplace', label:'Marketplace', options:FILTER_OPTIONS.marketplace,  value: filters.marketplace || 'All' },
              { key:'segment',     label:'Segment',     options:FILTER_OPTIONS.segment,      value: filters.segment || 'All' },
            ].map(({ key, label, options, value }) => (
              <select key={key} value={value} onChange={e => setFilter(key, e.target.value)}
                style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none' }}>
                <option value="All">{label}: All</option>
                {options.filter(o => o !== 'All').map(o => <option key={o} value={o}>{label}: {o}</option>)}
              </select>
            ))}
            <span style={{ flex:1 }} />
            {loading && <Spinner />}
            <span style={{ fontSize:11.5, color:MP.textMuted }}>
              <b style={{ color:MP.textPrimary, fontFamily:MP.mono, fontWeight:500 }}>{total.toLocaleString('id-ID')}</b> customers
            </span>
          </div>

          {/* Customer table */}
          <Card padding={0}>
            <div style={{ overflow:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead style={{ background:'#FAFBFC' }}>
                  <tr>
                    <SortTh col="username"        sort={sort} onSort={handleSort}>Username</SortTh>
                    <PlainTh>Brand</PlainTh>
                    <SortTh col="city"            sort={sort} onSort={handleSort}>City</SortTh>
                    <SortTh col="province"        sort={sort} onSort={handleSort}>Province</SortTh>
                    <SortTh col="marketplace"     sort={sort} onSort={handleSort}>Marketplace</SortTh>
                    <SortTh col="segment"         sort={sort} onSort={handleSort}>Segment</SortTh>
                    <SortTh col="last_order_date" sort={sort} onSort={handleSort}>Last Order</SortTh>
                    <SortTh col="total_orders"    sort={sort} onSort={handleSort} align="right">Orders</SortTh>
                    <SortTh col="total_spend"     sort={sort} onSort={handleSort} align="right">Total Spend</SortTh>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 && !loading ? (
                    <tr><td colSpan={9} style={{ padding:'40px 14px', textAlign:'center', color:MP.textMuted, fontSize:13 }}>No customers found.</td></tr>
                  ) : rows.map((c, i) => (
                    <tr key={c.id} onClick={() => navigate('customer', { id:c.id })}
                      style={{ borderBottom:i<rows.length-1?'1px solid '+MP.border:'none', cursor:'pointer' }}
                      onMouseEnter={e => e.currentTarget.style.background='#FAFBFC'}
                      onMouseLeave={e => e.currentTarget.style.background=''}>
                      <td style={{ padding:'9px 14px', fontFamily:MP.mono, color:MP.textPrimary }}>{c.username}</td>
                      <td style={{ padding:'9px 14px' }}><BrandBadge name={c.brand} /></td>
                      <td style={{ padding:'9px 14px' }}>{c.city || '—'}</td>
                      <td style={{ padding:'9px 14px', color:MP.textMuted }}>{c.province || '—'}</td>
                      <td style={{ padding:'9px 14px' }}><MarketplaceBadge name={c.marketplace} /></td>
                      <td style={{ padding:'9px 14px' }}><SegmentBadge name={c.segment} /></td>
                      <td style={{ padding:'9px 14px', color:MP.textMuted, fontFamily:MP.mono, fontSize:11.5 }}>{formatIdDate(c.last_order_date)}</td>
                      <td style={{ padding:'9px 14px', textAlign:'right', fontFamily:MP.mono, color:MP.textPrimary }}>{fmtNum(c.total_orders)}</td>
                      <td style={{ padding:'9px 14px', textAlign:'right', fontFamily:MP.mono }}>{idr(c.total_spend)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ padding:'10px 16px', borderTop:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:8, fontSize:12, color:MP.textMuted }}>
              <span>Page <b style={{ color:MP.textPrimary, fontFamily:MP.mono, fontWeight:500 }}>{filters.page}</b> of <span style={{ fontFamily:MP.mono }}>{totalPages}</span></span>
              <span style={{ flex:1 }} />
              <Button variant="secondary" size="sm" disabled={filters.page <= 1 || loading} onClick={() => setFilters(f => ({ ...f, page:f.page-1 }))}>‹ Prev</Button>
              <Button variant="secondary" size="sm" disabled={filters.page >= totalPages || loading} onClick={() => setFilters(f => ({ ...f, page:f.page+1 }))}>Next ›</Button>
            </div>
          </Card>
        </div>
      </div>

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
