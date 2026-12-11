import React, { useState } from 'react'
import { MP, Icon, BrandLogo } from './index.jsx'
import { useViewport } from '../../hooks/useViewport.js'

// Dashboard is deliberately not in NAV_GROUPS. It is the landing screen and
// the one every role opens first; under an "Analisis" heading, fifth in a list
// of fourteen, it read as a peer of Voucher. It renders on its own above the
// groups instead, with its own emphasis.
const NAV_GROUPS = [
  { group: 'Utama', items: [
    { id:'dashboard', label:'Dashboard', prominent:true, icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="2" y="2" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.4"/><rect x="8.5" y="2" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.4"/><rect x="2" y="8.5" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.4"/><rect x="8.5" y="8.5" width="5.5" height="5.5" rx="1.2" stroke="currentColor" strokeWidth="1.4"/></svg> },
  ] },
  { group: 'Operasional CS', items: [
    { id:'onboarding', label:'Onboarding New', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M3 4.5h10M3 8h10M3 11.5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><circle cx="12.5" cy="11.5" r="2" stroke="currentColor" strokeWidth="1.4"/></svg> },
    { id:'followup-existing', label:'Follow Up Existing', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M3 4.5h10M3 8h10M3 11.5h6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M11 10.5l1.2 1.2L14.5 9.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> },
    { id:'followup', label:'Action To Do', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2" stroke="currentColor" strokeWidth="1.4"/><path d="M5.2 8.2l1.9 1.9 3.7-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> },
  ] },
  { group: 'Pelanggan & Segmen', items: [
    { id:'customers', label:'Customers',  icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="6" cy="6" r="2.5" stroke="currentColor" strokeWidth="1.4"/><circle cx="11.5" cy="6.5" r="1.8" stroke="currentColor" strokeWidth="1.4"/><path d="M2 13c.5-2 2-3 4-3s3.5 1 4 3M10 13c.3-1.5 1.4-2.3 3-2.3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg> },
    { id:'segmentasi', label:'Segmentasi', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 4h12M4.5 8h7M6.5 12h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg> },
  ] },
  { group: 'Analitik & Performa', items: [
    { id:'performa-cs', label:'Performa CS', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="4.5" r="2.3" stroke="currentColor" strokeWidth="1.4"/><path d="M3 14c0-2.5 2.2-4.2 5-4.2s5 1.7 5 4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M11.5 7.5l1.3 1.3 2.2-2.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> },
    { id:'voucher', label:'Voucher Performance', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 6.5A1.5 1.5 0 0 1 3.5 5h9A1.5 1.5 0 0 1 14 6.5v3A1.5 1.5 0 0 1 12.5 11h-9A1.5 1.5 0 0 1 2 9.5v-3z" stroke="currentColor" strokeWidth="1.4"/><path d="M2 8h1.2M12.8 8H14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><circle cx="8" cy="8" r="1.3" stroke="currentColor" strokeWidth="1.2"/></svg> },
    { id:'redemption-performance', label:'Redemption Performance', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 6.5A1.5 1.5 0 0 1 3.5 5h9A1.5 1.5 0 0 1 14 6.5v3A1.5 1.5 0 0 1 12.5 11h-9A1.5 1.5 0 0 1 2 9.5v-3z" stroke="currentColor" strokeWidth="1.4"/><path d="M5.5 8l1.8 1.8L10.5 6.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> },
    { id:'repeat-revenue', label:'Revenue Repeat', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 13V8M6 13V5M10 13V9M14 13V3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg> },
    { id:'cltv', label:'CLTV', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2 13V4M2 13h12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/><path d="M4.5 10.5l3-3 2.5 2 4-4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> },
    { id:'analisis-produk', label:'Analisis Produk', icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="2" y="9" width="3" height="5" rx="1" stroke="currentColor" strokeWidth="1.4"/><rect x="6.5" y="6" width="3" height="8" rx="1" stroke="currentColor" strokeWidth="1.4"/><rect x="11" y="3" width="3" height="11" rx="1" stroke="currentColor" strokeWidth="1.4"/><path d="M3.5 9l3-4 3 2 3-5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg> },
    { id:'report-weekly-marketplace', label:'Report Weekly', adminOnly:true, icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.4"/><path d="M2.5 6.5h11M6.5 6.5v7" stroke="currentColor" strokeWidth="1.4"/></svg> },
  ] },
  { group: 'Data & Laporan', items: [
    { id:'upload',    label:'Upload Data',icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M8 10V3M8 3l-2.5 2.5M8 3l2.5 2.5M3 12v1.5A1.5 1.5 0 0 0 4.5 15h7a1.5 1.5 0 0 0 1.5-1.5V12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>, staffOnly:true },
    { id:'laporan',   label:'Laporan',   icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h5L13 4.5v9A1.5 1.5 0 0 1 11.5 15h-7A1.5 1.5 0 0 1 3 13.5v-11z" stroke="currentColor" strokeWidth="1.4"/><path d="M9 1v3.5h4M5.5 8.5h5M5.5 11h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>, adminOnly:true },
  ] },
  { group: 'Sistem', items: [
    { id:'target-kpi', label:'Target KPI', adminOnly:true, icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="1.4"/><circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.4"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg> },
    { id:'admin',     label:'Admin',      icon:<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M8 1.5l5.5 2v4c0 3-2.3 5.5-5.5 7-3.2-1.5-5.5-4-5.5-7v-4l5.5-2z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg>, adminOrStaff:true },
  ] },
]

const CRM_SIDEBAR_STORAGE_KEY = 'crm.sidebarCollapsed'

function readCrmCollapsed() {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(CRM_SIDEBAR_STORAGE_KEY) === '1'
  } catch { return false }
}

function writeCrmCollapsed(val) {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(CRM_SIDEBAR_STORAGE_KEY, val ? '1' : '0')
  } catch { /* ignore */ }
}

function NavItem({ item, label, isActive, onClick, prominent = false, collapsed = false }) {
  const displayLabel = label ?? item.label
  return (
    <div onClick={onClick} title={displayLabel}
      style={{
        position:'relative', display:'flex', alignItems:'center', gap:10,
        justifyContent: collapsed ? 'center' : 'flex-start',
        padding: collapsed ? '8px 0' : '7px 10px', borderRadius:6,
        color: isActive ? '#F3F4F6' : (prominent ? '#D1D5DB' : MP.sidebarText),
        background: isActive ? MP.sidebarBgHover : (prominent ? 'rgba(255,255,255,0.03)' : 'transparent'),
        fontSize:12.5,
        fontWeight: isActive || prominent ? 500 : 400,
        cursor:'pointer',
      }}>
      {isActive && <span style={{ position:'absolute', left:-8, top:6, bottom:6, width:2, background:MP.accent, borderRadius:2 }} />}
      <span style={{ display:'inline-flex', flexShrink:0, color: isActive || prominent ? MP.accent : MP.sidebarText }}>{item.icon}</span>
      {!collapsed && <span style={{ flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{displayLabel}</span>}
    </div>
  )
}

function initials(name='') {
  return name.trim().split(' ').map(p => p[0]).join('').slice(0,2).toUpperCase()
}

function visibleNavGroups(user) {
  const isAdmin = user?.role === 'Admin'
  const isStaff = user?.role === 'Staff'
  return NAV_GROUPS.map(({ group, items }) => {
    const visible = items.filter(item => {
      if (item.adminOnly) return isAdmin
      if (item.adminOrStaff) return isAdmin || isStaff
      if (item.staffOnly) return isAdmin || isStaff
      return true
    })
    return { group, visible }
  }).filter(g => g.visible.length > 0)
}

export function Sidebar(props) {
  const vp = useViewport()
  if (vp === 'phone') return <MobileNav {...props} />
  return <DesktopSidebar {...props} forceCollapsed={vp === 'tablet'} />
}

// Phone navigation. The four tabs are the screens CS opens every shift
// (Beranda plus the three work queues); everything else, including the
// management and admin screens, sits one tap away in the Menu sheet.
const PHONE_TABS = ['dashboard', 'onboarding', 'followup-existing', 'followup']
const PHONE_TAB_LABEL = { dashboard:'Beranda', onboarding:'Onboarding', 'followup-existing':'Follow Up', followup:'To Do' }

function findItem(id) {
  for (const g of NAV_GROUPS) for (const it of g.items) if (it.id === id) return it
  return null
}

function MobileNav({ active, navigate, user, onLogout }) {
  const isStaff = user?.role === 'Staff'
  const tabs = PHONE_TABS.map(id => ({ id, label: PHONE_TAB_LABEL[id], icon: findItem(id).icon }))
  const groups = visibleNavGroups(user).map(({ group, visible }) => ({
    group,
    items: visible.filter(it => !PHONE_TABS.includes(it.id))
      .map(it => ({ id: it.id, icon: it.icon, label: it.id === 'admin' && isStaff ? 'Pengaturan' : it.label })),
  }))
  return <PhoneNav active={active} navigate={navigate} tabs={tabs} groups={groups}
    userName={user?.name || user?.username} userRole={user?.role} onLogout={onLogout} />
}

// Bottom tab bar plus a Menu sheet. Shared by the CRM app and the Purchasing
// app: `tabs` are the always-visible destinations, `groups` hold the rest.
export function PhoneNav({ active, navigate, tabs, groups, userName, userRole, onLogout }) {
  const [open, setOpen] = useState(false)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const onTab = tabs.some(t => t.id === active)

  React.useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const go = id => { setOpen(false); setConfirmLogout(false); navigate(id) }

  const tabStyle = isActive => ({
    flex:1, minWidth:0, height:56, border:'none', background:'transparent', padding:0,
    display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:3,
    color: isActive ? '#F3F4F6' : MP.sidebarText, fontSize:10.5, fontWeight: isActive ? 600 : 400,
    fontFamily:MP.sans, cursor:'pointer',
  })

  return (
    <>
      <nav aria-label="Navigasi utama" style={{ position:'fixed', left:0, right:0, bottom:0, zIndex:40, background:MP.sidebarBg, borderTop:'1px solid '+MP.sidebarBorder, display:'flex', paddingBottom:'env(safe-area-inset-bottom)' }}>
        {tabs.map(t => {
          const isActive = active === t.id && !open
          return (
            <button key={t.id} type="button" onClick={() => go(t.id)} aria-current={isActive ? 'page' : undefined} style={tabStyle(isActive)}>
              <span style={{ display:'inline-flex', color: isActive ? '#10B48D' : MP.sidebarText }}>{t.icon}</span>
              <span style={{ maxWidth:'100%', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{t.label}</span>
            </button>
          )
        })}
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls="mp-menu-sheet" style={tabStyle(open || !onTab)}>
          <span style={{ display:'inline-flex', color: open || !onTab ? '#10B48D' : MP.sidebarText }}>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
          </span>
          <span>Menu</span>
        </button>
      </nav>

      {open && (
        <div onClick={() => setOpen(false)} style={{ position:'fixed', inset:0, zIndex:39, background:'rgba(14,17,22,0.45)' }}>
          <div id="mp-menu-sheet" role="dialog" aria-label="Menu" onClick={e => e.stopPropagation()}
            style={{ position:'absolute', left:0, right:0, bottom:'var(--mp-bottom-nav)', maxHeight:'calc(100dvh - var(--mp-bottom-nav) - 48px)', overflowY:'auto', background:'#fff', borderRadius:'14px 14px 0 0', padding:'14px 12px 12px', fontFamily:MP.sans }}>
            <div style={{ display:'flex', alignItems:'center', gap:10, padding:'4px 6px 12px', borderBottom:'1px solid '+MP.border }}>
              <div style={{ width:36, height:36, borderRadius:18, background:'#0B7E63', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:12.5, fontWeight:700, flexShrink:0 }}>
                {initials(userName || 'U')}
              </div>
              <div style={{ flex:1, minWidth:0, lineHeight:1.25 }}>
                <div style={{ fontSize:14, fontWeight:600, color:MP.textPrimary, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{userName}</div>
                {userRole && <div style={{ fontSize:12, color:MP.textMuted }}>{userRole}</div>}
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Tutup menu"
                style={{ width:44, height:44, border:'none', background:'transparent', color:MP.textMuted, fontSize:20, cursor:'pointer' }}>×</button>
            </div>

            {groups.map(({ group, items }) => {
              if (!items.length) return null
              return (
                <div key={group} style={{ paddingTop:10 }}>
                  <div style={{ fontSize:11.5, color:MP.textMuted, fontWeight:600, padding:'2px 6px 4px' }}>{group}</div>
                  {items.map(it => {
                    const isActive = it.id === active
                    return (
                      <button key={it.id} type="button" onClick={() => go(it.id)} aria-current={isActive ? 'page' : undefined}
                        style={{ width:'100%', minHeight:44, display:'flex', alignItems:'center', gap:12, padding:'0 8px', border:'none', borderRadius:8, background: isActive ? '#E7F6F1' : 'transparent', color: isActive ? '#0B7E63' : MP.textPrimary, fontSize:14, fontWeight: isActive ? 600 : 400, fontFamily:MP.sans, textAlign:'left', cursor:'pointer' }}>
                        <span style={{ display:'inline-flex', color: isActive ? '#0B7E63' : MP.textMuted }}>{it.icon}</span>
                        {it.label}
                      </button>
                    )
                  })}
                </div>
              )
            })}

            <div style={{ marginTop:12, paddingTop:12, borderTop:'1px solid '+MP.border }}>
              {confirmLogout ? (
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <span style={{ flex:1, fontSize:13, color:MP.textPrimary }}>Yakin ingin keluar?</span>
                  <button type="button" onClick={() => setConfirmLogout(false)}
                    style={{ height:44, padding:'0 16px', borderRadius:8, border:'1px solid '+MP.border, background:'#fff', color:MP.textPrimary, fontSize:13, cursor:'pointer' }}>Batal</button>
                  <button type="button" onClick={() => { setConfirmLogout(false); setOpen(false); onLogout && onLogout() }}
                    style={{ height:44, padding:'0 16px', borderRadius:8, border:'none', background:'#DC2626', color:'#fff', fontSize:13, fontWeight:500, cursor:'pointer' }}>Ya, Keluar</button>
                </div>
              ) : (
                <button type="button" onClick={() => setConfirmLogout(true)}
                  style={{ width:'100%', height:44, borderRadius:8, border:'1px solid '+MP.border, background:'#fff', color:'#B91C1C', fontSize:13.5, fontWeight:500, cursor:'pointer' }}>Keluar</button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function DesktopSidebar({ active, navigate, user, onLogout, forceCollapsed = false }) {
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [appVersion, setAppVersion] = useState('')
  const [storedCollapsed, setCollapsed] = useState(readCrmCollapsed)
  // Tablet widths cannot spare 220px next to the content, so the sidebar stays
  // on icons there without overwriting the desktop preference.
  const collapsed = forceCollapsed || storedCollapsed

  React.useEffect(() => {
    window.electronAPI?.app?.getVersion().then(setAppVersion)
  }, [])

  React.useEffect(() => {
    writeCrmCollapsed(storedCollapsed)
  }, [storedCollapsed])

  const isAdmin = user?.role === 'Admin'
  const isStaff = user?.role === 'Staff'
  const width = collapsed ? 64 : 220

  const visibleGroups = visibleNavGroups(user)

  return (
    <aside style={{ width, flex:`0 0 ${width}px`, background:MP.sidebarBg, color:MP.sidebarText, display:'flex', flexDirection:'column', borderRight:'1px solid '+MP.sidebarBorder, fontFamily:MP.sans, transition:'width 150ms ease', overflow:'hidden' }}>
      {/* Brand */}
      <div style={{ padding: collapsed ? '14px 0 10px' : '14px 12px 12px', borderBottom:'1px solid '+MP.sidebarBorder, display:'flex', alignItems:'center', gap:10, justifyContent: collapsed ? 'center' : 'space-between', flexDirection: collapsed ? 'column' : 'row' }}>
        {collapsed ? (
          <div title="MarketPulse · Sinergi Group"><BrandLogo size={28} /></div>
        ) : (
          <div style={{ display:'flex', alignItems:'center', gap:10, minWidth:0 }}>
            <BrandLogo size={28} />
            <div style={{ display:'flex', flexDirection:'column', lineHeight:1.15, minWidth:0 }}>
              <span style={{ color:'#F3F4F6', fontWeight:600, fontSize:13.5, whiteSpace:'nowrap' }}>MarketPulse</span>
              <span style={{ color:'#6B7280', fontSize:10.5, letterSpacing:0.2, whiteSpace:'nowrap' }}>Sinergi Group</span>
            </div>
          </div>
        )}
        {!forceCollapsed && <button type="button" onClick={() => setCollapsed(c => !c)}
          title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
          aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
          style={{ width:26, height:26, flexShrink:0, borderRadius:6, border:'1px solid '+MP.sidebarBorder, background:MP.sidebarBgHover, color:MP.sidebarText, display:'inline-flex', alignItems:'center', justifyContent:'center', cursor:'pointer', padding:0 }}>
          <span style={{ display:'inline-flex', transform: collapsed ? 'none' : 'rotate(180deg)' }}>{Icon.chevron(12)}</span>
        </button>}
      </div>

      {/* Nav */}
      <nav style={{ padding:'8px 8px 10px', display:'flex', flexDirection:'column', gap:1, flex:1, overflowY:'auto', overflowX:'hidden' }}>
        {visibleGroups.map(({ group, visible }, gi) => (
          <div key={group}>
            {gi > 0 && <div style={{ height:1, background:MP.sidebarBorder, margin:'8px 6px' }} />}
            {!collapsed && (
              <div style={{ fontSize:10.5, color:'#6B7280', textTransform:'uppercase', letterSpacing:0.6, padding: gi === 0 ? '4px 10px 4px' : '6px 10px 4px', fontWeight:600 }}>{group}</div>
            )}
            {visible.map(item => (
              <NavItem
                key={item.id}
                item={item}
                label={item.id === 'admin' && isStaff ? 'Pengaturan' : item.label}
                isActive={item.id === active}
                prominent={!!item.prominent}
                collapsed={collapsed}
                onClick={() => navigate(item.id)}
              />
            ))}
          </div>
        ))}

        {!collapsed && (
          <>
            <div style={{ height:1, background:MP.sidebarBorder, margin:'8px 6px' }} />
            <div style={{ fontSize:10.5, color:'#6B7280', textTransform:'uppercase', letterSpacing:0.6, padding:'6px 10px 4px', fontWeight:600 }}>Brands</div>
            <div style={{ display:'flex', alignItems:'center', gap:10, padding:'5px 10px', fontSize:12.5 }}>
              <span style={{ width:8, height:8, borderRadius:2, background:'#A78BFA' }} />
              <span style={{ flex:1 }}>Amura</span>
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:10, padding:'5px 10px', fontSize:12.5 }}>
              <span style={{ width:8, height:8, borderRadius:2, background:'#F472B6' }} />
              <span style={{ flex:1 }}>Reglow</span>
            </div>
          </>
        )}
      </nav>

      {/* User footer */}
      <div style={{ padding: collapsed ? '8px 0' : 10, borderTop:'1px solid '+MP.sidebarBorder, display:'flex', flexDirection:'column', alignItems: collapsed ? 'center' : 'stretch', gap:6 }}>
        {collapsed ? (
          <>
            <div title={`${user?.name || user?.username} (${user?.role})`} style={{ width:28, height:28, borderRadius:14, background:'linear-gradient(135deg,#0D9373,#0B7E63)', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700 }}>
              {initials(user?.name || user?.username || 'U')}
            </div>
            <button onClick={() => onLogout && onLogout()} title="Keluar"
              style={{ width:32, height:30, borderRadius:6, border:'1px solid rgba(255,255,255,0.12)', background:'transparent', color:'#9CA3AF', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center' }}>
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M6 2.5H3.5A1.5 1.5 0 0 0 2 4v8a1.5 1.5 0 0 0 1.5 1.5H6M10.5 11.5L14 8l-3.5-3.5M14 8H6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </>
        ) : (
          <>
            <div style={{ display:'flex', alignItems:'center', gap:9, padding:'7px 8px', borderRadius:7, background:MP.sidebarBgHover }}>
              <div style={{ width:28, height:28, borderRadius:14, background:'linear-gradient(135deg,#0D9373,#0B7E63)', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700, flexShrink:0 }}>
                {initials(user?.name || user?.username || 'U')}
              </div>
              <div style={{ flex:1, display:'flex', flexDirection:'column', lineHeight:1.2, minWidth:0 }}>
                <span style={{ color:'#E5E7EB', fontSize:12, fontWeight:500, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{user?.name || user?.username}</span>
                <span style={{ color:'#6B7280', fontSize:10.5 }}>{user?.role}</span>
              </div>
            </div>

            {confirmLogout ? (
              <div style={{ display:'flex', flexDirection:'column', gap:5, padding:'8px', background:'rgba(255,255,255,0.05)', borderRadius:7, border:'1px solid rgba(255,255,255,0.08)' }}>
                <span style={{ fontSize:11.5, color:'#D1D5DB', textAlign:'center' }}>Yakin ingin keluar?</span>
                <div style={{ display:'flex', gap:5 }}>
                  <button onClick={() => setConfirmLogout(false)}
                    style={{ flex:1, height:28, borderRadius:6, border:'1px solid rgba(255,255,255,0.15)', background:'transparent', color:'#9CA3AF', fontSize:12, cursor:'pointer', fontWeight:500 }}>
                    Batal
                  </button>
                  <button onClick={() => { setConfirmLogout(false); onLogout && onLogout() }}
                    style={{ flex:1, height:28, borderRadius:6, border:'none', background:'#DC2626', color:'#fff', fontSize:12, cursor:'pointer', fontWeight:500 }}>
                    Ya, Keluar
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => setConfirmLogout(true)}
                style={{ width:'100%', height:30, borderRadius:6, border:'1px solid rgba(255,255,255,0.12)', background:'transparent', color:'#9CA3AF', fontSize:12, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:6, fontWeight:400 }}>
                <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M6 2.5H3.5A1.5 1.5 0 0 0 2 4v8a1.5 1.5 0 0 0 1.5 1.5H6M10.5 11.5L14 8l-3.5-3.5M14 8H6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
                Keluar
              </button>
            )}
            <div style={{ paddingTop:6, borderTop:'1px solid '+MP.sidebarBorder, display:'flex', flexDirection:'column', alignItems:'center' }}>
              <span style={{ fontSize:10, color:'#6B7280' }}>v{appVersion}</span>
            </div>
          </>
        )}
      </div>
    </aside>
  )
}

export function Topbar({ title, subtitle, right, breadcrumbs }) {
  const vp = useViewport()
  if (vp === 'phone') {
    // On a phone the page's filters and actions get their own scrollable row
    // under the title instead of squeezing the title to nothing.
    return (
      <div style={{ flex:'0 0 auto', borderBottom:'1px solid '+MP.border, background:'#fff', paddingTop:'env(safe-area-inset-top)' }}>
        <div style={{ minHeight:52, display:'flex', alignItems:'center', gap:10, padding:'6px 12px' }}>
          <BrandLogo size={24} />
          <div style={{ flex:1, minWidth:0, lineHeight:1.2 }}>
            <div style={{ fontSize:15, fontWeight:600, color:MP.textPrimary, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{title}</div>
            {subtitle && <div style={{ fontSize:11.5, color:MP.textMuted, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{subtitle}</div>}
          </div>
        </div>
        {right && (
          <div style={{ display:'flex', alignItems:'center', gap:8, padding:'0 12px 8px', overflowX:'auto', maxWidth:'100%' }}>{right}</div>
        )}
      </div>
    )
  }
  return (
    <div style={{ height:56, flex:'0 0 56px', borderBottom:'1px solid '+MP.border, background:'#fff', display:'flex', alignItems:'center', padding: vp === 'tablet' ? '0 20px' : '0 24px', gap:16 }}>
      <div style={{ display:'flex', flexDirection:'column', lineHeight:1.2, flex:1, minWidth:0 }}>
        {breadcrumbs && (
          <div style={{ display:'flex', alignItems:'center', gap:6, fontSize:11.5, color:MP.textMuted, marginBottom:3 }}>
            {breadcrumbs.map((b, i) => (
              <React.Fragment key={i}>
                <span style={{ color:i===breadcrumbs.length-1?MP.textPrimary:MP.textMuted, fontWeight:i===breadcrumbs.length-1?500:400 }}>{b}</span>
                {i < breadcrumbs.length-1 && <span style={{ color:MP.textSubtle }}>/</span>}
              </React.Fragment>
            ))}
          </div>
        )}
        <div style={{ display:'flex', alignItems:'baseline', gap:10 }}>
          <span style={{ fontSize:15, fontWeight:600, color:MP.textPrimary, letterSpacing:-0.2 }}>{title}</span>
          {subtitle && <span style={{ fontSize:12, color:MP.textMuted }}>{subtitle}</span>}
        </div>
      </div>
      {right}
    </div>
  )
}
