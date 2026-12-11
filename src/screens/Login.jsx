import React, { useState, useEffect } from 'react'
import { MP, Button, Spinner, Icon, BrandLogo, idr } from '../components/ui/index.jsx'
import { saveRememberToken } from '../utils/rememberMe.js'
import { useViewport, cols } from '../hooks/useViewport.js'

export default function Login({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [dbInfo, setDbInfo] = useState(null)
  const vp = useViewport()
  const inputH = vp === 'phone' ? 44 : 36

  useEffect(() => {
    window.electronAPI.db.info().then(setDbInfo).catch(() => {})
  }, [])

  async function handleSubmit(e) {
    e.preventDefault()
    if (!username || !password) { setError('Username dan password wajib diisi.'); return }
    setLoading(true); setError('')
    try {
      const result = await window.electronAPI.auth.login(username, password, rememberMe)
      if (result.ok) {
        if (result.rememberToken) saveRememberToken(result.rememberToken)
        onLogin(result.user)
      } else {
        setError(result.error || 'Login gagal.')
      }
    } catch (err) {
      console.error('auth:login IPC error:', err)
      setError('Tidak dapat terhubung ke database. (' + (err?.message || String(err)) + ')')
    }
    setLoading(false)
  }

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', fontFamily:MP.sans, color:MP.textPrimary }}>
      {/* Left — form */}
      <div style={{ flex:1, minWidth:0, overflowY:'auto', display:'flex', flexDirection:'column', padding:cols(vp, '40px 56px', '40px 56px', 'calc(24px + env(safe-area-inset-top)) 20px calc(20px + env(safe-area-inset-bottom))'), background:'#fff' }}>
        {/* Brand mark */}
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          <BrandLogo size={30} />
          <span style={{ fontWeight:600, fontSize:14.5 }}>MarketPulse</span>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ flex:1, display:'flex', flexDirection:'column', justifyContent:'center', width:'100%', maxWidth:380, margin: vp === 'tablet' ? '0 auto' : undefined, padding:'24px 0' }}>
          <h1 style={{ fontSize:26, fontWeight:600, letterSpacing:-0.5, margin:0, marginBottom:8 }}>Selamat datang kembali</h1>
          <p style={{ fontSize:13.5, color:MP.textMuted, margin:0, marginBottom:28, lineHeight:1.5 }}>
            Masuk untuk mengelola data pelanggan dan segmentasi RFM Amura &amp; Reglow.
          </p>

          <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
            <label style={{ display:'block' }}>
              <div style={{ fontSize:12.5, fontWeight:500, marginBottom:6 }}>Username</div>
              <input value={username} onChange={e => setUsername(e.target.value)} autoFocus
                style={{ width:'100%', height:inputH, border:'1px solid '+MP.border, borderRadius:7, padding:'0 10px', fontSize:13, fontFamily:MP.mono, outline:'none', boxSizing:'border-box', background:'#fff', color:MP.textPrimary }}
                placeholder="username"
              />
            </label>

            <label style={{ display:'block' }}>
              <div style={{ display:'flex', justifyContent:'space-between', marginBottom:6 }}>
                <span style={{ fontSize:12.5, fontWeight:500 }}>Password</span>
              </div>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)}
                style={{ width:'100%', height:inputH, border:'1px solid '+MP.border, borderRadius:7, padding:'0 10px', fontSize:13, fontFamily:MP.mono, outline:'none', boxSizing:'border-box', background:'#fff', color:MP.textPrimary }}
                placeholder="••••••••"
              />
            </label>

            <label style={{ display:'flex', alignItems:'center', gap:8, fontSize:12.5, color:MP.textMuted, marginTop:2, cursor:'pointer' }}>
              <input type="checkbox" checked={rememberMe} onChange={e => setRememberMe(e.target.checked)}
                style={{ position:'absolute', opacity:0, width:1, height:1, margin:0 }} />
              <span aria-hidden="true" style={{ width:15, height:15, borderRadius:4, border:'1.5px solid '+(rememberMe?MP.accent:MP.borderStrong), background:rememberMe?MP.accent:'#fff', display:'inline-flex', alignItems:'center', justifyContent:'center', color:'#fff', flexShrink:0 }}>
                {rememberMe && Icon.check(10)}
              </span>
              Ingat saya di komputer ini
            </label>

            {error && (
              <div style={{ background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, padding:'8px 12px', fontSize:12.5, color:'#B91C1C' }}>
                {error}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" full disabled={loading} style={{ marginTop:4 }}>
              {loading ? <Spinner size={15} /> : 'Masuk'}
            </Button>

            <div style={{ border:'1px dashed '+MP.border, borderRadius:8, padding:'10px 12px', display:'flex', gap:10, alignItems:'flex-start', background:'#FAFAFB', fontSize:11.5, color:MP.textMuted, lineHeight:1.5 }}>
              <span style={{ color:MP.accent, marginTop:1, flexShrink:0 }}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.4"/><path d="M5 7V5a3 3 0 0 1 6 0v2" stroke="currentColor" strokeWidth="1.4"/></svg>
              </span>
              <span>Terhubung ke server <b style={{ color:MP.textPrimary, fontWeight:600 }}>MarketPulse Web</b> (PostgreSQL). Semua tim mengakses data yang sama secara real-time.</span>
            </div>
          </div>
        </form>

        <div style={{ fontSize:11, color:MP.textMuted, display:'flex', flexWrap:'wrap', gap:'4px 10px' }}>
          <span>© 2026 Sinergi Group</span>
          <span>·</span><span>Amura</span><span>·</span><span>Reglow</span>
          <span style={{ marginLeft:'auto', fontFamily:MP.mono, fontSize:10.5 }}>v1.0.0</span>
        </div>
      </div>

      {/* Right — brand panel. Desktop only: on a phone or tablet the form gets the whole screen. */}
      {vp === 'desktop' && <div style={{ flex:1, background:MP.sidebarBg, color:'#E5E7EB', position:'relative', overflow:'hidden', display:'flex', flexDirection:'column', padding:'40px 48px' }}>
        <div style={{ position:'absolute', top:-120, right:-120, width:380, height:380, background:'radial-gradient(closest-side, rgba(13,147,115,0.25), transparent 70%)', pointerEvents:'none' }} />
        <div style={{ position:'absolute', bottom:-160, left:-100, width:420, height:420, background:'radial-gradient(closest-side, rgba(124,58,237,0.12), transparent 70%)', pointerEvents:'none' }} />
        <div style={{ position:'absolute', inset:0, backgroundImage:'linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)', backgroundSize:'32px 32px', maskImage:'radial-gradient(ellipse at top right, black, transparent 80%)', pointerEvents:'none' }} />

        <div style={{ position:'relative', display:'flex', alignItems:'center', gap:8, fontSize:11.5, color:'#6B7280', letterSpacing:0.4, textTransform:'uppercase', fontWeight:500 }}>
          <span style={{ width:6, height:6, borderRadius:3, background:MP.accent, boxShadow:'0 0 12px '+MP.accent }} />
          MarketPulse Web · PostgreSQL
        </div>

        <div style={{ position:'relative', flex:1, display:'flex', flexDirection:'column', justifyContent:'center', gap:18 }}>
          <h2 style={{ fontSize:56, fontWeight:600, letterSpacing:-1.8, margin:0, lineHeight:1, color:'#F9FAFB' }}>
            Market<span style={{ color:MP.accent }}>Pulse</span>
          </h2>
          <p style={{ fontSize:16, lineHeight:1.55, color:'#9CA3AF', margin:0, maxWidth:420, fontWeight:400 }}>
            RFM scoring for Shopee and TikTok Shop, in one place.
          </p>

          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 120px), 1fr))', gap:10, marginTop:16, maxWidth:460 }}>
            {[
              { v: dbInfo ? dbInfo.totalCustomers.toLocaleString('id-ID') : '—', l:'Customers',   sub:'Across 2 brands' },
              { v: dbInfo ? dbInfo.totalOrders.toLocaleString('id-ID')   : '—', l:'Orders',       sub:'All time' },
              { v: '2',                                                          l:'Brands',       sub:'Amura · Reglow' },
            ].map((s, i) => (
              <div key={i} style={{ background:'rgba(255,255,255,0.03)', border:'1px solid '+MP.sidebarBorder, borderRadius:9, padding:'12px 12px 11px', display:'flex', flexDirection:'column', gap:3 }}>
                <span style={{ fontSize:20, fontWeight:600, color:'#F3F4F6', fontFamily:MP.mono, letterSpacing:-0.5 }}>{s.v}</span>
                <span style={{ fontSize:11.5, color:'#D1D5DB', fontWeight:500 }}>{s.l}</span>
                <span style={{ fontSize:10.5, color:'#6B7280' }}>{s.sub}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ position:'relative', display:'flex', alignItems:'center', gap:14, fontSize:11, color:'#6B7280' }}>
          <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
            <span style={{ width:5, height:5, borderRadius:3, background:'#10B981' }} />
            Database connected
          </span>
          <span>·</span>
          <span style={{ fontFamily:MP.mono, fontSize:10.5, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
            {dbInfo?.path || 'Loading...'}
          </span>
        </div>
      </div>}
    </div>
  )
}
