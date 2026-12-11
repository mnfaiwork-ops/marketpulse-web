import React, { useState, useEffect, useCallback, useRef } from 'react'
import { MP, Icon, idr, idrShort, Badge, Button, Card, KPI, Spinner } from '../components/ui/index.jsx'
import { RevenueTrendChart } from '../components/ui/Charts.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

function Toast({ message, onClose }) {
  if (!message) return null
  return (
    <div style={{ position:'fixed', bottom:24, left:'50%', transform:'translateX(-50%)', background:'#1F2937', color:'#F9FAFB', borderRadius:10, padding:'12px 20px', fontSize:13, fontWeight:500, boxShadow:'0 4px 20px rgba(0,0,0,0.25)', zIndex:9999, display:'flex', alignItems:'center', gap:12, whiteSpace:'nowrap' }}>
      {message}
      <button onClick={onClose} style={{ background:'none', border:'none', color:'#9CA3AF', cursor:'pointer', padding:0, fontSize:14, lineHeight:1 }}>×</button>
    </div>
  )
}

const FILTER_OPTIONS = {
  brand:       ['All', 'Amura', 'Reglow'],
  marketplace: ['All', 'Shopee', 'TikTok Shop'],
}

const EMPTY_RULE = { rows: [], totalRepeatCustomers: 0 }

function pad2(n) { return String(n).padStart(2, '0') }
function monthInputValue({ year, month }) { return `${year}-${pad2(month)}` }
function parseMonthInput(v) {
  if (!/^\d{4}-\d{2}$/.test(v)) return null
  const [year, month] = v.split('-').map(Number)
  return { year, month }
}

export default function RepeatRevenue({ user, navigate, onLogout }) {
  const now = new Date()
  const [filters, setFilters] = useState({ brand: '', marketplace: '' })
  const [rule, setRule] = useState('marketplace')
  const [month, setMonth] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 })
  // Both rules are held at once and the toggle just picks one, so switching
  // rule is a re-render rather than another trip to the database.
  const [both, setBoth] = useState({ ours: EMPTY_RULE, marketplace: EMPTY_RULE })
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const [availableMonths, setAvailableMonths] = useState([])
  const [momRule, setMomRule] = useState('marketplace')
  const [monthA, setMonthA] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 })
  const [monthBKey, setMonthBKey] = useState('')
  const [mom, setMom] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = {
        year: month.year, month: month.month,
        brand: filters.brand || 'All', marketplace: filters.marketplace || 'All',
      }
      // One round trip for both rules: the main process reads the month once
      // and classifies from stored flags, so the second rule is free.
      setBoth(await window.electronAPI.report.getDailyRepeatRevenueBoth(params))
    } catch(e) { console.error(e) }
    setLoading(false)
  }, [month.year, month.month, filters.brand, filters.marketplace])

  useEffect(() => { load() }, [load])

  useEffect(() => () => clearTimeout(toastTimer.current), [])

  useEffect(() => {
    window.electronAPI.report.getAvailableMonths({ brand: filters.brand || 'All', marketplace: filters.marketplace || 'All' })
      .then(months => {
        setAvailableMonths(months)
        setMonthBKey(prev => {
          const keys = months.map(m => `${m.year}-${m.month}`)
          if (prev && keys.includes(prev)) return prev
          const monthAKey = `${monthA.year}-${monthA.month}`
          return keys.find(k => k !== monthAKey) || ''
        })
      })
      .catch(e => console.error(e))
  }, [filters.brand, filters.marketplace, monthA.year, monthA.month])

  useEffect(() => {
    if (!monthBKey) { setMom(null); return }
    const [by, bm] = monthBKey.split('-').map(Number)
    window.electronAPI.report.getRepeatRevenueMoM({
      monthA: { year: monthA.year, month: monthA.month },
      monthB: { year: by, month: bm },
      brand: filters.brand || 'All', marketplace: filters.marketplace || 'All',
      rule: momRule,
    }).then(setMom).catch(e => console.error(e))
  }, [monthA.year, monthA.month, monthBKey, momRule, filters.brand, filters.marketplace])

  const momChartData = mom ? Array.from(
    { length: Math.max(mom.monthA.days.length, mom.monthB.days.length) },
    (_, i) => ({
      day: i + 1,
      monthA: mom.monthA.days[i]?.cumulative ?? null,
      monthB: mom.monthB.days[i]?.cumulative ?? null,
    })
  ) : []
  const momGrowthPct = mom && mom.monthB.total > 0
    ? (((mom.monthA.total - mom.monthB.total) / mom.monthB.total) * 100).toFixed(1)
    : '0.0'
  const momGrowthDisplay = mom && mom.monthB.total === 0 && mom.monthA.total !== 0
    ? '—'
    : `${Number(momGrowthPct) >= 0 ? '+' : ''}${momGrowthPct}%`

  function setFilter(key, val) {
    setFilters(f => ({ ...f, [key]: val === 'All' ? '' : val }))
  }

  const daily = both[rule]
  const otherRuleTotal = both[rule === 'marketplace' ? 'ours' : 'marketplace']
    .rows.reduce((s, r) => s + r.totalRevenue, 0)
  const totalRevenue = daily.rows.reduce((s, r) => s + r.totalRevenue, 0)
  const totalOrders = daily.rows.reduce((s, r) => s + r.shopeeOrders + r.tiktokOrders, 0)
  const deltaPct = otherRuleTotal > 0
    ? (((totalRevenue - otherRuleTotal) / otherRuleTotal) * 100).toFixed(1)
    : '0.0'
  const deltaDisplay = otherRuleTotal === 0 && totalRevenue !== 0
    ? '—'
    : `${Number(deltaPct) >= 0 ? '+' : ''}${deltaPct}%`

  function showToast(msg) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }

  async function handleExport() {
    setExporting(true)
    try {
      const result = await window.electronAPI.report.exportRepeatRevenueXlsx({
        year: month.year, month: month.month,
        brand: filters.brand || 'All', marketplace: filters.marketplace || 'All',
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

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="repeat-revenue" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar title="Revenue Repeat" subtitle={loading ? 'Loading…' : `${totalOrders.toLocaleString('id-ID')} repeat orders`} />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          {/* Filter bar */}
          <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            <span style={{ fontSize:11.5, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600, marginRight:4 }}>Filters</span>
            {[
              { key:'brand', label:'Brand', options:FILTER_OPTIONS.brand, value: filters.brand || 'All' },
              { key:'marketplace', label:'Marketplace', options:FILTER_OPTIONS.marketplace, value: filters.marketplace || 'All' },
            ].map(({ key, label, options, value }) => (
              <select key={key} value={value} onChange={e => setFilter(key, e.target.value)}
                style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none' }}>
                <option value="All">{label}: All</option>
                {options.filter(o => o !== 'All').map(o => <option key={o} value={o}>{label}: {o}</option>)}
              </select>
            ))}
            <input type="month" value={monthInputValue(month)} onChange={e => { const parsed = parseMonthInput(e.target.value); if (parsed) setMonth(parsed) }}
              style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, outline:'none' }} />
            <div style={{ display:'inline-flex', border:'1px solid '+MP.border, borderRadius:7, overflow:'hidden' }}>
              {[['marketplace','Rule Marketplace'], ['ours','Rule Kita']].map(([val, label]) => (
                <span key={val} onClick={() => setRule(val)}
                  style={{ padding:'5px 10px', fontSize:12, cursor:'pointer', background:rule===val?MP.accent:'#fff', color:rule===val?'#fff':MP.textPrimary, fontWeight:rule===val?500:400 }}>
                  {label}
                </span>
              ))}
            </div>
            <span style={{ flex:1 }} />
            {loading && <Spinner />}
          </div>

          {/* KPIs */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap:12 }}>
            <KPI label="Total Repeat Revenue" value={idrShort(totalRevenue)} sub={idr(totalRevenue)} mono />
            <KPI label="Repeat Orders" value={totalOrders.toLocaleString('id-ID')} mono />
            <KPI label="Repeat Customers" value={daily.totalRepeatCustomers.toLocaleString('id-ID')} mono />
            <KPI label="Selisih vs rule lain" value={idrShort(totalRevenue - otherRuleTotal)} delta={deltaDisplay} deltaTone={Number(deltaPct) >= 0 ? 'pos' : 'neg'} sub={rule === 'marketplace' ? 'vs Rule Kita' : 'vs Rule Marketplace'} mono />
          </div>

          {/* Daily chart */}
          <Card padding={0}>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <span style={{ fontSize:13, fontWeight:600 }}>Repeat Revenue per Hari</span>
              <Badge tone="neutral">{rule === 'marketplace' ? 'Rule Marketplace (365 hari)' : 'Rule Kita'}</Badge>
            </div>
            <div style={{ padding:'12px 16px 4px' }}>
              <RevenueTrendChart
                data={daily.rows}
                xKey="day"
                series={[
                  { dataKey:'shopeeRevenue', name:'Shopee', color:MP.marketplace.Shopee.fg },
                  { dataKey:'tiktokRevenue', name:'TikTok Shop', color:MP.marketplace['TikTok Shop'].fg },
                  { dataKey:'totalRevenue', name:'Total', color:MP.accent },
                ]}
              />
            </div>
          </Card>

          {/* Daily table */}
          <Card padding={0}>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <span style={{ fontSize:13, fontWeight:600 }}>Detail Harian</span>
              <Button variant="secondary" size="sm" icon={exporting ? <Spinner size={12} /> : Icon.download(13)} disabled={exporting} onClick={handleExport}>
                {exporting ? 'Mengekspor…' : 'Export .xlsx'}
              </Button>
            </div>
            <div style={{ maxHeight:360, overflow:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead style={{ background:'#FAFBFC', position:'sticky', top:0 }}>
                  <tr>
                    {[['Tanggal','left'],['Shopee','right'],['TikTok Shop','right'],['Total','right'],['Repeat Orders','right']].map(([h,a]) => (
                      <th key={h} style={{ textAlign:a, padding:'8px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted, whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {daily.rows.map((r, i) => (
                    <tr key={r.date} style={{ borderBottom:i<daily.rows.length-1?'1px solid '+MP.border:'none' }}>
                      <td style={{ padding:'7px 14px', fontFamily:MP.mono }}>{r.date}</td>
                      <td style={{ padding:'7px 14px', textAlign:'right', fontFamily:MP.mono }}>{idr(r.shopeeRevenue)}</td>
                      <td style={{ padding:'7px 14px', textAlign:'right', fontFamily:MP.mono }}>{idr(r.tiktokRevenue)}</td>
                      <td style={{ padding:'7px 14px', textAlign:'right', fontFamily:MP.mono, fontWeight:600 }}>{idr(r.totalRevenue)}</td>
                      <td style={{ padding:'7px 14px', textAlign:'right', fontFamily:MP.mono, color:MP.textMuted }}>{r.shopeeOrders + r.tiktokOrders}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* MoM comparison */}
          <Card padding={0}>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
              <span style={{ fontSize:13, fontWeight:600 }}>MoM Comparison</span>
              <span style={{ flex:1 }} />
              <span style={{ fontSize:11.5, color:MP.textMuted }}>Bulan Berjalan</span>
              <input type="month" value={monthInputValue(monthA)} onChange={e => { const parsed = parseMonthInput(e.target.value); if (parsed) setMonthA(parsed) }}
                style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, outline:'none' }} />
              <span style={{ fontSize:11.5, color:MP.textMuted }}>Bandingkan Dengan</span>
              <select value={monthBKey} onChange={e => setMonthBKey(e.target.value)}
                style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none' }}>
                {availableMonths.map(m => (
                  <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>{m.label}</option>
                ))}
              </select>
              <div style={{ display:'inline-flex', border:'1px solid '+MP.border, borderRadius:7, overflow:'hidden' }}>
                {[['marketplace','Rule Marketplace'], ['ours','Rule Kita']].map(([val, label]) => (
                  <span key={val} onClick={() => setMomRule(val)}
                    style={{ padding:'5px 10px', fontSize:12, cursor:'pointer', background:momRule===val?MP.accent:'#fff', color:momRule===val?'#fff':MP.textPrimary, fontWeight:momRule===val?500:400 }}>
                    {label}
                  </span>
                ))}
              </div>
            </div>

            {mom && (
              <>
                <div style={{ padding:'12px 16px', display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap:12 }}>
                  <KPI label={mom.monthA.label} value={idrShort(mom.monthA.total)} sub={idr(mom.monthA.total)} mono />
                  <KPI label={mom.monthB.label} value={idrShort(mom.monthB.total)} sub={idr(mom.monthB.total)} mono />
                  <KPI label="Growth" value={idrShort(mom.monthA.total - mom.monthB.total)} delta={momGrowthDisplay} deltaTone={Number(momGrowthPct) >= 0 ? 'pos' : 'neg'} sub={`${mom.monthA.label} vs ${mom.monthB.label}`} mono />
                </div>
                <div style={{ padding:'0 16px 12px' }}>
                  <RevenueTrendChart
                    data={momChartData}
                    xKey="day"
                    series={[
                      { dataKey: 'monthA', name: mom.monthA.label, color: MP.accent },
                      { dataKey: 'monthB', name: mom.monthB.label, color: '#9CA3AF' },
                    ]}
                  />
                </div>
              </>
            )}
          </Card>
        </div>
      </div>

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
