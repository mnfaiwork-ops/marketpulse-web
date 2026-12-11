import React, { useState, useEffect } from 'react'
import { MP, Icon, idr, Badge, SegmentBadge, StatusBadge, BrandBadge, MarketplaceBadge, Button, Card, RFMChip, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { useViewport, cols } from '../hooks/useViewport.js'

const SEGMENT_INSIGHT = {
  Loyal:      'Top-tier repeat buyer with high recency, frequency, and spend. Recommended: loyalty perk & early access to new products.',
  Active:     'Frequent, recently active buyer. Recommended: cross-sell and light engagement.',
  Developing: 'Building purchase habits — moderate frequency, recent. Recommended: nudge toward a second/third purchase with a targeted offer.',
  New:        'First-time or very low-frequency recent buyer. Recommended: onboarding message and product usage tips.',
  'At-risk':  'Low recency — inactive or going cold. Recommended: re-engagement campaign with a strong incentive.',
}

function timeSince(dateStr) {
  if (!dateStr) return ''
  const then = new Date(dateStr.split(' ')[0])
  const now = new Date()
  const months = (now.getFullYear()-then.getFullYear())*12 + now.getMonth()-then.getMonth()
  if (months < 1) return 'recently'
  if (months < 12) return `${months} month${months!==1?'s':''}`
  const y = Math.floor(months/12), m = months%12
  return `${y} year${y!==1?'s':''}${m>0?`, ${m} mo`:''}`
}

function formatIdDate(d) {
  if (!d) return '—'
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  const [y,m,day] = d.split(' ')[0].split('-')
  return `${parseInt(day,10)} ${months[parseInt(m,10)-1]} ${y}`
}

function maskPhone(phone) {
  if (!phone) return '—'
  const s = String(phone).replace(/\D/g,'')
  if (s.length <= 6) return s
  return s.slice(0,4)+'••••'+s.slice(-2)
}

function maskName(name) {
  if (!name) return '—'
  const parts = String(name).trim().split(' ')
  return parts.map((p,i) => i===0 ? p : p[0]+'•'.repeat(Math.max(p.length-1,1))).join(' ')
}

function avatarInitials(name='') {
  return name.trim().split(' ').map(p=>p[0]).join('').slice(0,2).toUpperCase()
}

export default function CustomerDetail({ id, user, navigate, onLogout }) {
  const vp = useViewport()
  const [customer, setCustomer] = useState(null)
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    Promise.all([
      window.electronAPI.customers.get(id),
      window.electronAPI.orders.listByCustomer(id),
    ]).then(([c, o]) => {
      setCustomer(c)
      setOrders(o)
    }).finally(() => setLoading(false))
  }, [id])

  if (loading) return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', alignItems:'center', justifyContent:'center', background:MP.mainBg, fontFamily:MP.sans }}>
      <Spinner size={24} />
    </div>
  )

  if (!customer) return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', alignItems:'center', justifyContent:'center', background:MP.mainBg, fontFamily:MP.sans }}>
      <div style={{ textAlign:'center', color:MP.textMuted }}>Customer not found.<br /><Button variant="secondary" size="sm" style={{ marginTop:12 }} onClick={() => navigate('customers')}>Back</Button></div>
    </div>
  )

  const completedOrders = orders.filter(o => o.status === 'Selesai')
  const cancelledOrders = orders.filter(o => o.status === 'Dibatalkan')
  const rfmScore = customer.recency && customer.frequency && customer.monetary
    ? customer.recency * 100 + customer.frequency * 10 + customer.monetary
    : null

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="customers" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0 }}>
        <Topbar
          breadcrumbs={['Customers', customer.username]}
          title={customer.username}
          subtitle="Customer profile"
          right={
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <Button variant="secondary" size="sm" icon={Icon.arrowLeft(12)} onClick={() => navigate('customers')}>Back</Button>
            </div>
          }
        />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          {/* Header card */}
          <Card padding={20}>
            <div style={{ display:'flex', alignItems:'flex-start', gap:16 }}>
              <div style={{ width:56, height:56, borderRadius:14, background:'linear-gradient(135deg,#DCFCE7,#BBF7D0)', color:MP.accent, fontWeight:600, fontSize:20, letterSpacing:-0.5, display:'flex', alignItems:'center', justifyContent:'center', border:'1px solid #BBF7D0', flexShrink:0 }}>
                {avatarInitials(customer.recipient_name || customer.username)}
              </div>
              <div style={{ flex:1, display:'flex', flexDirection:'column', gap:8 }}>
                <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                  <span style={{ fontSize:20, fontWeight:600, letterSpacing:-0.3, fontFamily:MP.mono }}>{customer.username}</span>
                  <SegmentBadge name={customer.segment || 'At-risk'} />
                  <BrandBadge name={customer.brand} />
                  <MarketplaceBadge name={customer.marketplace} />
                </div>
                <div style={{ display:'flex', gap:18, fontSize:12.5, color:MP.textMuted, flexWrap:'wrap' }}>
                  <span><span style={{ color:MP.textSubtle }}>Recipient ·</span> <b style={{ color:MP.textPrimary, fontWeight:500 }}>{maskName(customer.recipient_name)}</b></span>
                  <span><span style={{ color:MP.textSubtle }}>City ·</span> <b style={{ color:MP.textPrimary, fontWeight:500 }}>{customer.city || '—'}</b></span>
                  <span><span style={{ color:MP.textSubtle }}>Province ·</span> <b style={{ color:MP.textPrimary, fontWeight:500 }}>{customer.province || '—'}</b></span>
                  <span><span style={{ color:MP.textSubtle }}>Phone ·</span> <b style={{ color:MP.textPrimary, fontWeight:500, fontFamily:MP.mono }}>{maskPhone(customer.phone)}</b></span>
                </div>
              </div>
              <div style={{ display:'flex', flexDirection:'column', gap:4, alignItems:'flex-end', flexShrink:0 }}>
                <span style={{ fontSize:11, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600 }}>Customer since</span>
                <span style={{ fontSize:14, fontWeight:500, fontFamily:MP.mono }}>{formatIdDate(customer.created_at)}</span>
                <span style={{ fontSize:11, color:MP.textMuted }}>{timeSince(customer.created_at)}</span>
              </div>
            </div>
          </Card>

          {/* RFM + Activity */}
          <div style={{ display:'grid', gridTemplateColumns:cols(vp, '1.4fr 1fr', '1fr'), gap:12 }}>
            <Card padding={20}>
              <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', marginBottom:14 }}>
                <span style={{ fontSize:13, fontWeight:600 }}>RFM Score</span>
                {customer.rfm_calculated_at && (
                  <span style={{ fontSize:11.5, color:MP.textMuted }}>Last calculated <span style={{ fontFamily:MP.mono, color:MP.textPrimary }}>{formatIdDate(customer.rfm_calculated_at)}</span></span>
                )}
              </div>
              {customer.recency ? (
                <>
                  <div style={{ display:'grid', gridTemplateColumns:cols(vp, 'repeat(3, 1fr) auto', 'repeat(3, 1fr) auto', 'repeat(3, 1fr)'), gap:cols(vp, 20, 20, 12), alignItems:'center' }}>
                    <RFMChip label="Recency"   value={customer.recency}   />
                    <RFMChip label="Frequency" value={customer.frequency} />
                    <RFMChip label="Monetary"  value={customer.monetary}  />
                    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:6, padding:'12px 18px', background:MP.accentSoftBg, border:'1px solid '+MP.accent+'33', borderRadius:10, minWidth:110, gridColumn: vp === 'phone' ? '1 / -1' : undefined }}>
                      <span style={{ fontSize:10.5, color:MP.accent, textTransform:'uppercase', letterSpacing:0.6, fontWeight:600 }}>Segment</span>
                      <span style={{ fontSize:16, fontWeight:600, color:MP.accent, letterSpacing:-0.3 }}>{customer.segment}</span>
                      {rfmScore && <span style={{ fontSize:11, color:MP.accent, fontFamily:MP.mono }}>Score {rfmScore}</span>}
                    </div>
                  </div>
                  <div style={{ marginTop:14, padding:'10px 12px', background:'#FAFBFC', border:'1px solid '+MP.border, borderRadius:8, fontSize:11.5, color:MP.textMuted, lineHeight:1.5 }}>
                    <b style={{ color:MP.textPrimary, fontWeight:600 }}>Insight ·</b> {SEGMENT_INSIGHT[customer.segment] || 'No insight available.'}
                  </div>
                </>
              ) : (
                <div style={{ color:MP.textMuted, fontSize:12.5, padding:'12px 0' }}>RFM belum dihitung. Lakukan import data dan recalculate RFM.</div>
              )}
            </Card>

            <Card padding={20}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:14 }}>Activity</div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap:16 }}>
                {[
                  { label:'Total orders', value:customer.total_orders || 0, sub:`${completedOrders.length} selesai · ${cancelledOrders.length} dibatalkan`, mono:true },
                  { label:'Total spend',  value:idr(customer.total_spend), sub:customer.total_orders > 0 ? `Avg ${idr(Math.round((customer.total_spend||0)/customer.total_orders))} / order`:'', mono:true },
                  { label:'First order',  value:formatIdDate(orders[orders.length-1]?.order_date), mono:true },
                  { label:'Last order',   value:formatIdDate(customer.last_order_date), mono:true },
                ].map(s => (
                  <div key={s.label} style={{ display:'flex', flexDirection:'column', gap:4 }}>
                    <span style={{ fontSize:10.5, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.6, fontWeight:600 }}>{s.label}</span>
                    <span style={{ fontSize:16, fontWeight:600, color:MP.textPrimary, fontFamily:s.mono?MP.mono:MP.sans, letterSpacing:-0.3 }}>{s.value}</span>
                    {s.sub && <span style={{ fontSize:11, color:MP.textMuted }}>{s.sub}</span>}
                  </div>
                ))}
              </div>
            </Card>
          </div>

          {/* Order history */}
          <Card padding={0}>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10 }}>
              <span style={{ fontSize:13, fontWeight:600 }}>Order history</span>
              <Badge tone="neutral">{orders.length} orders</Badge>
            </div>
            <div style={{ overflow:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead style={{ background:'#FAFBFC' }}>
                  <tr>
                    {[['Date','left'],['Product','left'],['SKU','left'],['Amount','right'],['Status','left'],['Payment','left']].map(([h,a]) => (
                      <th key={h} style={{ textAlign:a, padding:'8px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted, whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {orders.length === 0 ? (
                    <tr><td colSpan={6} style={{ padding:'24px 14px', textAlign:'center', color:MP.textMuted }}>Belum ada order.</td></tr>
                  ) : orders.map((o, i) => (
                    <tr key={o.id} style={{ borderBottom:i<orders.length-1?'1px solid '+MP.border:'none' }}>
                      <td style={{ padding:'9px 14px', fontFamily:MP.mono, color:MP.textMuted, fontSize:11.5, whiteSpace:'nowrap' }}>{formatIdDate(o.order_date)}</td>
                      <td style={{ padding:'9px 14px', maxWidth:280, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{o.product_name}</td>
                      <td style={{ padding:'9px 14px', fontFamily:MP.mono, color:MP.textMuted, fontSize:11.5 }}>{o.sku}</td>
                      <td style={{ padding:'9px 14px', textAlign:'right', fontFamily:MP.mono }}>{idr(o.amount)}</td>
                      <td style={{ padding:'9px 14px' }}><StatusBadge status={o.status} /></td>
                      <td style={{ padding:'9px 14px', color:MP.textMuted }}>{o.payment_method || '—'}</td>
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
