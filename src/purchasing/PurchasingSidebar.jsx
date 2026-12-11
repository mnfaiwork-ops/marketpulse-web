import React from 'react'
import { MP, Icon, BrandLogo } from '../components/ui/index.jsx'
import { PURCHASING_ICONS } from './PurchasingDesign.jsx'
import { FEATURES, NAV_GROUPS } from './navState.mjs'
import { PhoneNav } from '../components/ui/Sidebar.jsx'
import { useViewport } from '../hooks/useViewport.js'

// Sizes. Expanded matches the CRM sidebar (220px); collapsed keeps only icons.
export const SIDEBAR_WIDTH = { expanded: 220, collapsed: 64 }

const labelOf = Object.fromEntries(FEATURES.map(f => [f.id, f.label]))

// The CRM sidebar's category heading: 10.5px, uppercase, legible muted grey, letter-spaced.
const groupLabelStyle = {
  fontSize: 10.5, color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.6,
  padding: '10px 10px 4px', fontWeight: 600,
}

function Divider() {
  return <div style={{ height:1, background:MP.sidebarBorder, margin:'8px 10px' }} />
}

function NavItem({ id, active, collapsed, onClick }) {
  const label = labelOf[id]
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} aria-current={active ? 'page' : undefined}
      style={{
        display:'flex', alignItems:'center', gap:9, width:'100%', border:'none', textAlign:'left',
        padding: collapsed ? '8px 0' : '7px 10px', justifyContent: collapsed ? 'center' : 'flex-start',
        borderRadius:6, cursor:'pointer', fontSize:12.5, fontFamily:MP.sans,
        color: active ? '#F3F4F6' : MP.sidebarText,
        background: active ? MP.sidebarBgHover : 'transparent',
        fontWeight: active ? 500 : 400,
      }}>
      <span style={{ display:'inline-flex', flexShrink:0 }}>{PURCHASING_ICONS[id]}</span>
      {!collapsed && <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{label}</span>}
    </button>
  )
}

// Phone tabs: the overview plus the three pages a buyer checks before
// ordering stock. The rest of the analysis pages sit in the Menu sheet.
const PHONE_TABS = [
  { id: 'ringkasan', label: 'Ringkasan' },
  { id: 'forecast-brand', label: 'Forecast' },
  { id: 'stok', label: 'Stok' },
  { id: 'spike-alert', label: 'Alert' },
]

export default function PurchasingSidebar(props) {
  const vp = useViewport()
  if (vp !== 'phone') return <DesktopPurchasingSidebar {...props} forceCollapsed={vp === 'tablet'} />
  const { screen, onSelect, userLabel, onLogout, hideImport = false } = props
  const tabIds = PHONE_TABS.map(t => t.id)
  const tabs = PHONE_TABS.map(t => ({ ...t, icon: PURCHASING_ICONS[t.id] }))
  const groups = NAV_GROUPS.map(({ group, ids }) => ({
    group,
    items: ids.filter(id => !tabIds.includes(id) && !(hideImport && id === 'import'))
      .map(id => ({ id, label: labelOf[id], icon: PURCHASING_ICONS[id] })),
  }))
  return <PhoneNav active={screen} navigate={onSelect} tabs={tabs} groups={groups}
    userName={userLabel} userRole="Purchasing" onLogout={onLogout} />
}

function DesktopPurchasingSidebar({ screen, onSelect, collapsed: storedCollapsed, onToggle, userLabel, onLogout, hideImport = false, forceCollapsed = false }) {
  const collapsed = forceCollapsed || storedCollapsed
  const width = collapsed ? SIDEBAR_WIDTH.collapsed : SIDEBAR_WIDTH.expanded
  const toggleLabel = collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'
  const groups = hideImport
    ? NAV_GROUPS.map(g => ({ ...g, ids: g.ids.filter(id => id !== 'import') })).filter(g => g.ids.length > 0)
    : NAV_GROUPS
  return (
    <aside style={{ width, flex:`0 0 ${width}px`, background:MP.sidebarBg, color:MP.sidebarText, display:'flex', flexDirection:'column',
      borderRight:'1px solid '+MP.sidebarBorder, fontFamily:MP.sans, transition:'width 150ms ease', overflow:'hidden' }}>
      <div style={{ padding: collapsed ? '14px 0 10px' : '14px 12px 12px', borderBottom:'1px solid '+MP.sidebarBorder,
        display:'flex', alignItems:'center', gap:10, justifyContent: collapsed ? 'center' : 'space-between', flexDirection: collapsed ? 'column' : 'row' }}>
        {collapsed ? (
          <div title="MarketPulse · Purchasing"><BrandLogo size={28} /></div>
        ) : (
          <div style={{ display:'flex', alignItems:'center', gap:9, minWidth:0 }}>
            <BrandLogo size={26} />
            <div style={{ display:'flex', flexDirection:'column', lineHeight:1.25, minWidth:0 }}>
              <span style={{ fontSize:13, fontWeight:600, color:'#F3F4F6', whiteSpace:'nowrap' }}>MarketPulse</span>
              <span style={{ fontSize:11, color:MP.sidebarText, whiteSpace:'nowrap' }}>Purchasing</span>
            </div>
          </div>
        )}
        {!forceCollapsed && (
          <button type="button" onClick={onToggle} title={toggleLabel} aria-label={toggleLabel} aria-expanded={!collapsed}
            style={{ width:26, height:26, flexShrink:0, borderRadius:6, border:'1px solid '+MP.sidebarBorder, background:MP.sidebarBgHover,
              color:MP.sidebarText, display:'inline-flex', alignItems:'center', justifyContent:'center', cursor:'pointer', padding:0 }}>
            <span style={{ display:'inline-flex', transform: collapsed ? 'none' : 'rotate(180deg)' }}>{Icon.chevron(12)}</span>
          </button>
        )}
      </div>

      <nav style={{ padding: collapsed ? '6px 8px' : '6px 8px 10px', display:'flex', flexDirection:'column', gap:1, flex:1, overflowY:'auto', overflowX:'hidden' }}>
        {groups.map(({ group, ids }, gi) => (
          <div key={group}>
            {gi > 0 && <Divider />}
            {collapsed ? null : <div style={groupLabelStyle}>{group}</div>}
            {ids.map(id => (
              <NavItem key={id} id={id} active={screen === id} collapsed={collapsed} onClick={() => onSelect(id)} />
            ))}
          </div>
        ))}
      </nav>

      <div style={{ padding: collapsed ? '8px 0' : 10, borderTop:'1px solid '+MP.sidebarBorder, display:'flex', flexDirection:'column', gap:6, alignItems: collapsed ? 'center' : 'stretch' }}>
        {collapsed ? (
          <>
            <div title={userLabel} style={{ width:28, height:28, borderRadius:14, background:'linear-gradient(135deg,#0D9373,#0B7E63)', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700 }}>
              {(userLabel || '?').slice(0, 1).toUpperCase()}
            </div>
            <button type="button" onClick={onLogout} title="Keluar" aria-label="Keluar"
              style={{ width:28, height:28, borderRadius:6, border:'1px solid rgba(255,255,255,0.12)', background:'transparent', color:'#9CA3AF', display:'inline-flex', alignItems:'center', justifyContent:'center', cursor:'pointer', padding:0 }}>
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M6 2.5H3.5A1.5 1.5 0 0 0 2 4v8a1.5 1.5 0 0 0 1.5 1.5H6M10.5 11.5L14 8l-3.5-3.5M14 8H6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </>
        ) : (
          <>
            <div style={{ fontSize:11.5, color:'#9CA3AF', padding:'4px 8px', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{userLabel}</div>
            <button type="button" onClick={onLogout}
              style={{ width:'100%', height:30, borderRadius:6, border:'1px solid rgba(255,255,255,0.12)', background:'transparent', color:'#9CA3AF', fontSize:12, cursor:'pointer', fontFamily:MP.sans }}>
              Keluar
            </button>
          </>
        )}
      </div>
    </aside>
  )
}
