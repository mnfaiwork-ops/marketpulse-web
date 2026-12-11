import React, { useEffect, useState } from 'react'
import { MP, BrandLogo } from './index.jsx'
import { subscribePwa, applyUpdate, promptInstall, installSheetDue, snoozeInstall, isIos } from '../../pwa/register.js'

// Banners sit just above the bottom nav on a phone (bottom edge on desktop):
// the top of the screen holds each page's title and filters, which these
// must not cover.
const wrap = {
  position:'fixed', left:12, right:12, bottom:'calc(var(--mp-bottom-nav) + 12px)', zIndex:45,
  display:'flex', flexDirection:'column', gap:8, alignItems:'center', pointerEvents:'none',
}
const bar = {
  pointerEvents:'auto', width:'100%', maxWidth:520, borderRadius:10, padding:'10px 12px 10px 14px',
  display:'flex', alignItems:'center', gap:10, fontFamily:MP.sans, fontSize:13.5, lineHeight:1.45,
}
const barBtn = (dark) => ({
  minHeight:44, padding:'0 14px', borderRadius:8, fontSize:13, fontWeight:600, cursor:'pointer', flexShrink:0,
  border: dark ? 'none' : '1px solid #E3B873', background: dark ? '#10B48D' : '#fff', color: dark ? '#0E1116' : '#7A3E06',
})

export function PwaBanners() {
  const [online, setOnline] = useState(() => navigator.onLine)
  const [pwa, setPwa] = useState({ updateReady:false, installEvent:null })
  const [sheet, setSheet] = useState(false)

  useEffect(() => subscribePwa(setPwa), [])
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])

  // Android: wait for the browser's install event. iOS never fires it, so the
  // sheet opens on its own there with the manual steps.
  useEffect(() => {
    if (!installSheetDue()) return
    if (pwa.installEvent || isIos()) setSheet(true)
  }, [pwa.installEvent])

  useEffect(() => {
    if (!sheet) return
    const onKey = e => { if (e.key === 'Escape') { snoozeInstall(); setSheet(false) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheet])

  const later = () => { snoozeInstall(); setSheet(false) }
  const install = async () => {
    const outcome = await promptInstall()
    if (outcome !== 'accepted') snoozeInstall()
    setSheet(false)
  }
  const ios = isIos()

  return (
    <>
      {(!online || pwa.updateReady) && (
        <div style={wrap}>
          {!online && (
            <div role="status" style={{ ...bar, background:'#FFF7E6', border:'1px solid #F5D9A8', color:'#7A3E06' }}>
              <div style={{ flex:1 }}><b>Tidak ada koneksi.</b> Data customer tidak disimpan di HP, jadi daftar kosong sampai online lagi.</div>
              <button type="button" onClick={() => window.location.reload()} style={barBtn(false)}>Coba lagi</button>
            </div>
          )}
          {pwa.updateReady && (
            <div role="status" style={{ ...bar, background:'#0E1116', color:'#F3F4F6' }}>
              <div style={{ flex:1 }}>Versi baru MarketPulse siap.</div>
              <button type="button" onClick={applyUpdate} style={barBtn(true)}>Muat ulang</button>
            </div>
          )}
        </div>
      )}

      {sheet && (
        <div onClick={later} style={{ position:'fixed', inset:0, zIndex:60, background:'rgba(14,17,22,0.45)', display:'flex', alignItems:'flex-end', justifyContent:'center' }}>
          <div role="dialog" aria-modal="true" aria-label="Pasang MarketPulse" onClick={e => e.stopPropagation()}
            style={{ width:'100%', maxWidth:520, background:'#fff', borderRadius:'16px 16px 0 0', padding:'20px 20px calc(20px + env(safe-area-inset-bottom))', display:'flex', flexDirection:'column', gap:14, fontFamily:MP.sans }}>
            <div style={{ display:'flex', alignItems:'center', gap:12 }}>
              <BrandLogo size={48} />
              <div style={{ lineHeight:1.3 }}>
                <div style={{ fontSize:16, fontWeight:600, color:MP.textPrimary }}>Pasang MarketPulse di HP</div>
                <div style={{ fontSize:13, color:MP.textMuted }}>Buka dari home screen, tanpa bar browser</div>
              </div>
            </div>
            {ios ? (
              <div style={{ fontSize:13.5, lineHeight:1.6, color:'#374151' }}>Di Safari, tekan ikon Bagikan, lalu <b>Tambah ke Layar Utama</b>.</div>
            ) : null}
            <div style={{ display:'flex', gap:8 }}>
              <button type="button" onClick={later}
                style={{ minHeight:44, padding:'0 16px', borderRadius:8, border:'1px solid '+MP.border, background:'#fff', color:MP.textPrimary, fontSize:13.5, cursor:'pointer' }}>Nanti saja</button>
              {!ios && (
                <button type="button" onClick={install} autoFocus
                  style={{ flex:1, minHeight:44, borderRadius:8, border:'none', background:'#0B7E63', color:'#fff', fontSize:14, fontWeight:600, cursor:'pointer' }}>Pasang</button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
