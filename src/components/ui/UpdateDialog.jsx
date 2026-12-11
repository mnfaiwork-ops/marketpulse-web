import React, { useState, useEffect } from 'react'

export default function UpdateDialog() {
  const [version, setVersion] = useState(null)

  useEffect(() => {
    window.electronAPI?.app?.onUpdateDownloaded((data) => setVersion(data.version))
  }, [])

  if (!version) return null

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, padding:12 }}>
      <div style={{ background:'#fff', borderRadius:10, padding:'24px 28px', width:'100%', maxWidth:340, boxShadow:'0 12px 32px rgba(0,0,0,0.2)' }}>
        <div style={{ fontSize:14.5, fontWeight:600, marginBottom:6 }}>Update ke v{version} siap</div>
        <div style={{ fontSize:12.5, color:'#6B7280', marginBottom:18 }}>Restart sekarang untuk pakai versi terbaru, atau nanti (ke-install otomatis pas app ditutup).</div>
        <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
          <button onClick={() => setVersion(null)}
            style={{ height:32, padding:'0 14px', borderRadius:6, border:'1px solid #D1D5DB', background:'#fff', color:'#374151', fontSize:12.5, cursor:'pointer' }}>
            Nanti
          </button>
          <button onClick={() => window.electronAPI.app.installUpdate()}
            style={{ height:32, padding:'0 14px', borderRadius:6, border:'none', background:'#0D9373', color:'#fff', fontSize:12.5, fontWeight:500, cursor:'pointer' }}>
            Restart sekarang
          </button>
        </div>
      </div>
    </div>
  )
}
