import React, { useState, useEffect, useCallback } from 'react'
import { MP, Icon, idr, idrShort, Badge, SegmentBadge, MarketplaceBadge, BrandBadge, Button, Card, KPI, Donut, Spinner, SEGMENT_ORDER } from '../components/ui/index.jsx'
import { RevenueTrendChart, DeltaBarChart } from '../components/ui/Charts.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { useViewport, cols } from '../hooks/useViewport.js'

const FILTER_OPTIONS = {
  brand:        ['All', 'Amura', 'Reglow'],
  marketplace:  ['All', 'Shopee', 'TikTok Shop'],
  segment:      ['All', ...SEGMENT_ORDER],
}

const MONTH_LABELS = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember']

function monthLabel(year, month) {
  return `${MONTH_LABELS[month - 1]} ${year}`
}

function lastNMonths(n, referenceDate = new Date()) {
  const months = []
  for (let i = 1; i <= n; i++) {
    const d = new Date(referenceDate.getFullYear(), referenceDate.getMonth() - i, 1)
    months.push({ year: d.getFullYear(), month: d.getMonth() + 1 })
  }
  return months
}

export default function Dashboard({ user, navigate, onLogout }) {
  const vp = useViewport()
  const [filters, setFilters] = useState({ brand:'', marketplace:'', segment:'', page:1, pageSize:10 })
  const [customers, setCustomers] = useState({ rows:[], total:0, totalSpend:0 })
  const [segments, setSegments] = useState([])
  const [loading, setLoading] = useState(false)
  const [repeatRevenue, setRepeatRevenue] = useState({ rows: [] })
  const [teamActivity, setTeamActivity] = useState(null)
  const [monthBKey, setMonthBKey] = useState('')
  const now = new Date()
  const monthA = { year: now.getFullYear(), month: now.getMonth() + 1 }
  const availableMonths = lastNMonths(12, now)

  const load = useCallback(async (f) => {
    setLoading(true)
    try {
      const now = new Date()
      const [cust, segs, repeat] = await Promise.all([
        window.electronAPI.customers.list({ ...f }),
        window.electronAPI.rfm.getSegmentSummary({ brand: f.brand || undefined, marketplace: f.marketplace || undefined }),
        window.electronAPI.report.getDailyRepeatRevenue({
          year: now.getFullYear(), month: now.getMonth() + 1,
          brand: f.brand || 'All', marketplace: f.marketplace || 'All', rule: 'marketplace',
        }).catch(e => { console.error(e); return { rows: [] } }),
      ])
      setCustomers(cust)
      setSegments(segs)
      setRepeatRevenue(repeat)
    } catch(e) { console.error(e) }
    setLoading(false)
  }, [])

  useEffect(() => { load(filters) }, [filters])

  useEffect(() => {
    if (!monthBKey && availableMonths.length) {
      setMonthBKey(`${availableMonths[0].year}-${availableMonths[0].month}`)
    }
  }, [])

  useEffect(() => {
    if (!monthBKey) return
    let ignore = false
    const [by, bm] = monthBKey.split('-').map(Number)
    window.electronAPI.report.getTeamActivityMoM({
      monthA,
      monthB: { year: by, month: bm },
      brand: filters.brand || 'All', marketplace: filters.marketplace || 'All',
    }).then(res => { if (!ignore) setTeamActivity(res) })
      .catch(e => { console.error(e); if (!ignore) setTeamActivity(null) })
    return () => { ignore = true }
  }, [monthBKey, filters.brand, filters.marketplace])

  function setFilter(key, val) {
    setFilters(f => ({ ...f, [key]: val === 'All' ? '' : val, page:1 }))
  }

  const totalCustomers = customers.total
  const totalGmv = customers.totalSpend || 0
  const loyalCount = segments.find(s => s.segment === 'Loyal')?.count || 0
  const atRiskCount = segments.find(s => s.segment === 'At-risk')?.count || 0

  const donutData = SEGMENT_ORDER.map(name => ({
    count: segments.find(s => s.segment === name)?.count || 0,
    color: MP.seg[name]?.dot,
  }))

  const onboardingDeltaData = teamActivity?.days.map(d => ({ day: d.day, delta: d.onboardingDelta })) || []
  const followupDeltaData = teamActivity?.days.map(d => ({ day: d.day, delta: d.followupDelta })) || []

  function formatIdDate(d) {
    if (!d) return '—'
    const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
    const [y,m,day] = d.split(' ')[0].split('-')
    return `${parseInt(day,10)} ${months[parseInt(m,10)-1]} ${y}`
  }

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="dashboard" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar
          title="Dashboard"
          subtitle={loading ? 'Loading…' : `${totalCustomers.toLocaleString('id-ID')} customers`}
          right={
            <Button variant="primary" size="sm" icon={Icon.upload(13)} onClick={() => navigate('upload')}>Upload</Button>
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
              <b style={{ color:MP.textPrimary, fontFamily:MP.mono, fontWeight:500 }}>{totalCustomers.toLocaleString('id-ID')}</b> customers
            </span>
          </div>

          {/* KPIs */}
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap:12 }}>
            <KPI label="Total Customers" value={totalCustomers.toLocaleString('id-ID')} mono />
            <KPI label="Total GMV" value={idrShort(totalGmv)} sub={idr(totalGmv) + ' lifetime'} mono />
            <KPI label="Loyal" value={loyalCount.toLocaleString('id-ID')} sub={totalCustomers > 0 ? `${((loyalCount/totalCustomers)*100).toFixed(1)}% of total` : ''} mono />
            <KPI label="At-risk" value={atRiskCount.toLocaleString('id-ID')} deltaTone="neg" sub="Need re-engagement" mono />
          </div>

          {/* Donut + segment table */}
          <div style={{ display:'grid', gridTemplateColumns:cols(vp, '320px 1fr', '1fr'), gap:12 }}>
            <Card>
              <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', marginBottom:12 }}>
                <span style={{ fontSize:13, fontWeight:600 }}>Segment distribution</span>
                <span style={{ fontSize:11, color:MP.textMuted }}>RFM · 5 segments</span>
              </div>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'center', padding:'8px 0 4px' }}>
                <Donut data={donutData} size={184} thickness={22} />
              </div>
            </Card>

            <Card padding={0}>
              <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                <span style={{ fontSize:13, fontWeight:600 }}>Segment summary</span>
                <span style={{ fontSize:11.5, color:MP.textMuted }}>All brands</span>
              </div>
              <div style={{ maxHeight:240, overflow:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                  <thead style={{ background:'#FAFBFC' }}>
                    <tr>
                      {['Segment','Count','%','Avg spend'].map((h,i) => (
                        <th key={h} style={{ textAlign:i>0?'right':'left', padding:'8px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {SEGMENT_ORDER.map((name, i) => {
                      const s = segments.find(x => x.segment === name)
                      const count = s?.count || 0
                      const pct = totalCustomers > 0 ? ((count/totalCustomers)*100).toFixed(1) : '0.0'
                      const avg = count > 0 ? Math.round((s?.totalSpend||0) / count) : 0
                      return (
                        <tr key={name} style={{ borderBottom:i<8?'1px solid '+MP.border:'none' }}>
                          <td style={{ padding:'7px 14px' }}><SegmentBadge name={name} /></td>
                          <td style={{ padding:'7px 14px', textAlign:'right', fontFamily:MP.mono }}>{count.toLocaleString('id-ID')}</td>
                          <td style={{ padding:'7px 14px', textAlign:'right', fontFamily:MP.mono, color:MP.textMuted }}>{pct}%</td>
                          <td style={{ padding:'7px 14px', textAlign:'right', fontFamily:MP.mono }}>{idr(avg)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {/* Repeat revenue trend */}
          <Card padding={0}>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <span style={{ fontSize:13, fontWeight:600 }}>Repeat Revenue — Bulan Ini</span>
              <span style={{ fontSize:11, color:MP.textMuted }}>
                Rule Marketplace (365 hari) ·{' '}
                <span onClick={() => navigate('repeat-revenue')} style={{ color:MP.accent, cursor:'pointer', fontWeight:500 }}>Detail →</span>
              </span>
            </div>
            <div style={{ padding:'12px 16px 4px' }}>
              <RevenueTrendChart
                data={repeatRevenue.rows}
                xKey="day"
                series={[{ dataKey:'totalRevenue', name:'Repeat Revenue', color:MP.accent }]}
                height={200}
              />
            </div>
          </Card>

          {/* Team activity MoM */}
          <Card padding={0}>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
              <span style={{ fontSize:13, fontWeight:600 }}>Aktivitas Tim — Perbandingan Bulanan</span>
              <span style={{ flex:1 }} />
              <span style={{ fontSize:11.5, color:MP.textMuted }}>Bandingkan Dengan</span>
              <select value={monthBKey} onChange={e => setMonthBKey(e.target.value)}
                style={{ padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, cursor:'pointer', outline:'none' }}>
                {availableMonths.map(m => (
                  <option key={`${m.year}-${m.month}`} value={`${m.year}-${m.month}`}>{monthLabel(m.year, m.month)}</option>
                ))}
              </select>
            </div>

            {teamActivity === null ? (
              <div style={{ padding:'24px 16px', textAlign:'center', color:MP.textMuted, fontSize:12.5 }}>Memuat data...</div>
            ) : (
              <div style={{ padding:'12px 16px', display:'flex', flexDirection:'column', gap:16 }}>
                <div>
                  <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:2 }}>
                    <span style={{ fontSize:12, fontWeight:600 }}>Onboarding</span>
                    <span style={{ fontSize:11, fontWeight:600, padding:'2px 7px', borderRadius:5, color: teamActivity.onboardingTotalDelta >= 0 ? MP.accent : '#B91C1C', background: teamActivity.onboardingTotalDelta >= 0 ? MP.accentSoftBg : '#FEE2E2' }}>
                      {teamActivity.onboardingTotalDelta >= 0 ? '+' : ''}{teamActivity.onboardingTotalDelta} vs {teamActivity.monthB.label}
                    </span>
                  </div>
                  <div style={{ fontSize:10.5, color:MP.textMuted, marginBottom:4 }}>kontak checkpoint CP1+CP2+CP3 digabung</div>
                  <DeltaBarChart data={onboardingDeltaData} xKey="day" dataKey="delta" height={160} />
                </div>
                <div>
                  <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:6 }}>
                    <span style={{ fontSize:12, fontWeight:600 }}>Follow Up</span>
                    <span style={{ fontSize:11, fontWeight:600, padding:'2px 7px', borderRadius:5, color: teamActivity.followupTotalDelta >= 0 ? MP.accent : '#B91C1C', background: teamActivity.followupTotalDelta >= 0 ? MP.accentSoftBg : '#FEE2E2' }}>
                      {teamActivity.followupTotalDelta >= 0 ? '+' : ''}{teamActivity.followupTotalDelta} vs {teamActivity.monthB.label}
                    </span>
                  </div>
                  <DeltaBarChart data={followupDeltaData} xKey="day" dataKey="delta" height={160} />
                </div>
              </div>
            )}
          </Card>

          {/* Customer preview */}
          <Card padding={0}>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontSize:13, fontWeight:600 }}>Recent customers</span>
              <Badge tone="neutral">{totalCustomers.toLocaleString('id-ID')}</Badge>
              <span style={{ flex:1 }} />
              <span onClick={() => navigate('customers')}
                style={{ fontSize:12, color:MP.accent, cursor:'pointer', fontWeight:500 }}>
                View all customers →
              </span>
            </div>
            <div style={{ overflow:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead style={{ background:'#FAFBFC' }}>
                  <tr>
                    {[['Username','left'],['Marketplace','left'],['Segment','left'],['Last order','left'],['Total spend','right']].map(([h,a]) => (
                      <th key={h} style={{ textAlign:a, padding:'8px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted, whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {customers.rows.length === 0 && !loading ? (
                    <tr><td colSpan={5} style={{ padding:'32px 14px', textAlign:'center', color:MP.textMuted, fontSize:13 }}>Belum ada data pelanggan.</td></tr>
                  ) : customers.rows.map((c, i) => (
                    <tr key={c.id} onClick={() => navigate('customer', { id:c.id })}
                      style={{ borderBottom:i<customers.rows.length-1?'1px solid '+MP.border:'none', cursor:'pointer' }}
                      onMouseEnter={e => e.currentTarget.style.background='#FAFBFC'}
                      onMouseLeave={e => e.currentTarget.style.background=''}>
                      <td style={{ padding:'9px 14px', fontFamily:MP.mono, color:MP.textPrimary }}>{c.username}</td>
                      <td style={{ padding:'9px 14px' }}><MarketplaceBadge name={c.marketplace} /></td>
                      <td style={{ padding:'9px 14px' }}><SegmentBadge name={c.segment} /></td>
                      <td style={{ padding:'9px 14px', color:MP.textMuted, fontFamily:MP.mono, fontSize:11.5 }}>{formatIdDate(c.last_order_date)}</td>
                      <td style={{ padding:'9px 14px', textAlign:'right', fontFamily:MP.mono }}>{idr(c.total_spend)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
