import React, { useState, useEffect } from 'react'
import { MP, Button, Card } from './index.jsx'

// The main process owns the updater state (see electron/main.js), so a screen
// opened halfway through a download still shows where it is.
export function useUpdateState() {
  const [state, setState] = useState(null)
  useEffect(() => {
    const api = window.electronAPI?.app
    if (!api?.getUpdateState) return
    let alive = true
    api.getUpdateState().then(s => { if (alive) setState(s) })
    const off = api.onUpdateState(setState)
    return () => { alive = false; off() }
  }, [])
  return state
}

function formatMb(n) {
  return (n ? n / 1048576 : 0).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' MB'
}

export default function UpdatePanel() {
  const state = useUpdateState()
  const [version, setVersion] = useState('')
  const [checking, setChecking] = useState(false)

  useEffect(() => { window.electronAPI?.app?.getVersion().then(setVersion) }, [])

  async function check() {
    setChecking(true)
    try { await window.electronAPI.app.checkForUpdate() } catch {}
    setChecking(false)
  }

  const status = state?.status || 'idle'
  const percent = Math.max(0, Math.min(100, state?.percent || 0))
  const isLinux = state?.platform === 'linux'
  const busy = checking || status === 'checking'

  let title = 'Belum dicek'
  let detail = 'Aplikasi mengecek update otomatis saat dibuka. Klik Cek Update untuk mengecek sekarang.'
  if (status === 'unsupported') {
    title = 'Update otomatis tidak tersedia'
    detail = 'Update otomatis hanya jalan di aplikasi yang sudah diinstall (Windows atau Linux .deb).'
  } else if (busy) {
    title = 'Mengecek update…'
    detail = 'Menghubungi server update.'
  } else if (status === 'latest') {
    title = 'Sudah versi terbaru'
    detail = state?.checkedAt ? `Dicek ${new Date(state.checkedAt).toLocaleString('id-ID')}.` : ''
  } else if (status === 'downloading') {
    title = `Mengunduh v${state.version}`
    detail = state.total
      ? `${formatMb(state.transferred)} dari ${formatMb(state.total)}` + (state.bytesPerSecond ? ` · ${formatMb(state.bytesPerSecond)}/detik` : '')
      : 'Memulai unduhan…'
  } else if (status === 'downloaded') {
    title = `v${state.version} siap dipasang`
    detail = isLinux
      ? 'Klik Restart & Pasang. Linux akan meminta password komputer untuk memasang.'
      : 'Klik Restart & Pasang sekarang, atau biarkan: update terpasang otomatis saat aplikasi ditutup.'
  } else if (status === 'error') {
    title = 'Update gagal'
    detail = 'Biasanya karena koneksi internet putus. Cek koneksi, lalu klik Coba Lagi.'
  }

  const showBar = status === 'downloading' || status === 'downloaded'

  return (
    <Card padding={18}>
      <div style={{ display:'flex', alignItems:'baseline', gap:10, marginBottom:14 }}>
        <span style={{ fontSize:13, fontWeight:600 }}>Update Aplikasi</span>
        <span style={{ fontSize:12, color:MP.textMuted }}>Versi terpasang <span style={{ fontFamily:MP.mono, color:MP.textPrimary }}>v{version}</span></span>
      </div>

      <div style={{ fontSize:13.5, fontWeight:500, color: status === 'error' ? '#B91C1C' : MP.textPrimary }}>{title}</div>
      {detail && <div style={{ fontSize:12, color:MP.textMuted, marginTop:4, lineHeight:1.5, wordBreak:'break-word' }}>{detail}</div>}

      {status === 'error' && state?.error && (
        <div style={{ fontSize:11.5, color:MP.textMuted, fontFamily:MP.mono, marginTop:6, wordBreak:'break-word' }}>{state.error}</div>
      )}

      {showBar && (
        <div style={{ display:'flex', alignItems:'center', gap:10, marginTop:12, maxWidth:520 }}>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(percent)} aria-label="Progres unduhan update"
            style={{ flex:1, height:8, borderRadius:4, background:'#E5E7EB', overflow:'hidden' }}>
            <div style={{ width:percent + '%', height:'100%', background:MP.accent, transition:'width 0.3s ease' }} />
          </div>
          <span style={{ fontSize:12.5, fontFamily:MP.mono, minWidth:40, textAlign:'right' }}>{Math.floor(percent)}%</span>
        </div>
      )}

      {/* Nothing to click while a download runs or where the updater cannot run. */}
      {status !== 'downloading' && status !== 'unsupported' && (
        <div style={{ display:'flex', gap:8, marginTop:14 }}>
          {status === 'downloaded' ? (
            <Button variant="primary" size="sm" onClick={() => window.electronAPI.app.installUpdate()}>Restart &amp; Pasang</Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={check} disabled={busy}>
              {busy ? 'Mengecek…' : status === 'error' ? 'Coba Lagi' : 'Cek Update'}
            </Button>
          )}
        </div>
      )}
    </Card>
  )
}
