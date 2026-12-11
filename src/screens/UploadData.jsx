import React, { useState, useRef } from 'react'
import { MP, Icon, Badge, BrandBadge, MarketplaceBadge, Button, Card, Spinner, idr } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

let _fileId = 0

function formatBytes(n) {
  if (n >= 1048576) return (n/1048576).toFixed(1)+' MB'
  if (n >= 1024)    return (n/1024).toFixed(0)+' KB'
  return n+' B'
}

export default function UploadData({ user, navigate, onLogout }) {
  const [brand, setBrand] = useState('')
  const [files, setFiles] = useState([])
  const [preview, setPreview] = useState(null)
  const [toast, setToast] = useState(null)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef(null)

  function updateFile(id, patch) {
    setFiles(prev => prev.map(f => f.id === id ? { ...f, ...patch } : f))
  }

  async function pickFile() {
    const path = await window.electronAPI.import.openFilePicker()
    if (!path) return
    await enqueueFile(path)
  }

  async function enqueueFile(path) {
    const name = path.split(/[/\\]/).pop()
    const id = ++_fileId
    setFiles(prev => [...prev, { id, path, name, state:'loading', brand }])
    const prev = await window.electronAPI.import.parsePreview(path)
    if (prev.error) {
      updateFile(id, { state:'error', errorMsg:prev.error })
    } else {
      // The brand named in the file's product titles wins over the dropdown.
      const fileBrand = prev.detectedBrand || brand
      updateFile(id, { state:'queued', preview:prev, brand:fileBrand })
      setPreview(p => p || { id, path, name, ...prev, brand:fileBrand })
    }
  }

  function handleDrop(e) {
    e.preventDefault(); setDragging(false)
    const droppedFiles = Array.from(e.dataTransfer.files).filter(f => f.name.endsWith('.xlsx'))
    droppedFiles.forEach(f => enqueueFile(f.path))
  }

  async function confirmImport() {
    if (!preview) return
    if (!preview.brand && !brand) { alert('Pilih brand terlebih dahulu.'); return }
    const useBrand = preview.brand || brand
    updateFile(preview.id, { state:'processing', progress:0 })
    setPreview(null)

    // Simulate progress (IPC is sync, no real progress events)
    const prog = setInterval(() => setFiles(prev => prev.map(f => f.id === preview.id ? { ...f, progress: Math.min(90, (f.progress||0)+15) } : f)), 200)

    const result = await window.electronAPI.import.parseAndInsert(preview.path, useBrand)
    clearInterval(prog)

    if (result.error) {
      updateFile(preview.id, { state:'error', errorMsg:result.error })
    } else {
      updateFile(preview.id, { state:'done', result })
      setToast({ added:result.added, skipped:result.skipped, updated:result.updated||0, errors:result.errors?.length||0, marketplace:result.marketplace })
      setTimeout(() => setToast(null), 6000)
    }
  }

  const canUpload = user.role === 'Admin' || user.role === 'Staff'

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary, position:'relative' }}>
      <Sidebar active="upload" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0 }}>
        <Topbar
          title="Upload Data"
          subtitle="Import .xlsx exports from Shopee or TikTok Shop"
          right={
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <Button variant="secondary" size="sm" onClick={() => navigate('admin')}>View import log</Button>
              {canUpload && <Button variant="primary" size="sm" icon={Icon.plus(13)} onClick={pickFile}>Pilih File</Button>}
            </div>
          }
        />

        <div style={{ flex:1, overflow:'hidden', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          {/* Brand selector */}
          <div style={{ display:'flex', alignItems:'flex-end', gap:12 }}>
            <label style={{ display:'flex', flexDirection:'column', gap:6, minWidth:200 }}>
              <span style={{ fontSize:12.5, fontWeight:500 }}>Brand <span style={{ color:'#EF4444' }}>*</span></span>
              <select value={brand} onChange={e => setBrand(e.target.value)}
                style={{ height:36, border:'1px solid '+(brand?MP.borderStrong:MP.border), borderRadius:7, padding:'0 10px', fontSize:13, fontFamily:MP.sans, outline:'none', background:'#fff', color:brand?MP.textPrimary:MP.textMuted }}>
                <option value="">Pilih brand…</option>
                <option value="Amura">Amura</option>
                <option value="Reglow">Reglow</option>
              </select>
              <span style={{ fontSize:11.5, color:MP.textMuted }}>Tujuan upload</span>
            </label>
            <label style={{ display:'flex', flexDirection:'column', gap:6, minWidth:200 }}>
              <span style={{ fontSize:12.5, fontWeight:500 }}>Marketplace</span>
              <div style={{ height:36, border:'1px solid '+MP.border, borderRadius:7, padding:'0 10px', fontSize:13, display:'flex', alignItems:'center', background:'#FAFBFC', color:MP.textMuted }}>Auto-detect from file</div>
              <span style={{ fontSize:11.5, color:MP.textMuted }}>Akan dideteksi dari kolom file</span>
            </label>
          </div>

          {/* Drop zone */}
          {canUpload && (
            <div
              onDragOver={e => { e.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              style={{ border:'1.5px dashed '+(dragging?MP.accent:MP.borderStrong), borderRadius:10, background:dragging?MP.accentSoftBg:'#FAFBFC', padding:'36px 24px', display:'flex', flexDirection:'column', alignItems:'center', gap:14, textAlign:'center', transition:'all .15s' }}>
              <div style={{ width:48, height:48, borderRadius:12, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center' }}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 16V4M12 4l-4 4M12 4l4 4M4 18v1a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </div>
              <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
                <span style={{ fontSize:15, fontWeight:600 }}>Tarik file .xlsx ke sini</span>
                <span style={{ fontSize:12.5, color:MP.textMuted }}>
                  Atau klik <b style={{ color:MP.accent, fontWeight:500, cursor:'pointer' }} onClick={pickFile}>Pilih File</b> · format Shopee &amp; TikTok Shop didukung
                </span>
              </div>
            </div>
          )}

          {/* File queue */}
          <Card padding={0} style={{ flex:1, minHeight:0, display:'flex', flexDirection:'column' }}>
            <div style={{ padding:'12px 16px', display:'flex', alignItems:'center', gap:10, borderBottom:'1px solid '+MP.border }}>
              <span style={{ fontSize:13, fontWeight:600 }}>File queue</span>
              <Badge tone="neutral">{files.length} files</Badge>
              {files.some(f => f.state === 'done') && (
                <Button variant="ghost" size="sm" style={{ marginLeft:'auto', color:MP.textMuted }} onClick={() => setFiles(f => f.filter(x => x.state !== 'done'))}>Clear completed</Button>
              )}
            </div>
            <div style={{ flex:1, overflow:'auto', minHeight:0 }}>
              {files.length === 0 ? (
                <div style={{ padding:'32px', textAlign:'center', color:MP.textMuted, fontSize:13 }}>Belum ada file di antrian.</div>
              ) : files.map(f => (
                <QueueRow key={f.id} file={f} navigate={navigate} onRemove={() => setFiles(prev => prev.filter(x => x.id !== f.id))}
                  onPreview={() => f.state === 'queued' && setPreview({ id:f.id, path:f.path, name:f.name, brand:f.brand, ...f.preview })} />
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Import preview modal */}
      {preview && (
        <div style={{ position:'absolute', inset:0, background:'rgba(15,23,42,0.32)', backdropFilter:'blur(2px)', display:'flex', alignItems:'center', justifyContent:'center', paddingLeft:'var(--mp-modal-offset)', paddingRight:'var(--mp-modal-gutter)', paddingTop:'var(--mp-modal-gutter)', paddingBottom:'var(--mp-modal-gutter)', zIndex:50 }}>
          <div style={{ width:'100%', maxWidth:640, maxHeight:'calc(100% - 80px)', background:'#fff', border:'1px solid '+MP.border, borderRadius:12, boxShadow:'0 24px 60px rgba(15,23,42,.25)', display:'flex', flexDirection:'column', overflow:'hidden' }}>
            <div style={{ padding:'16px 20px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:12 }}>
              <div style={{ width:32, height:32, borderRadius:8, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center' }}>{Icon.doc(15)}</div>
              <div style={{ flex:1, display:'flex', flexDirection:'column', lineHeight:1.2 }}>
                <span style={{ fontSize:14, fontWeight:600 }}>Konfirmasi import</span>
                <span style={{ fontSize:11.5, color:MP.textMuted, fontFamily:MP.mono, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{preview.name}</span>
              </div>
              <span style={{ color:MP.textMuted, cursor:'pointer' }} onClick={() => setPreview(null)}>{Icon.x(14)}</span>
            </div>

            <div style={{ padding:'14px 20px', display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap:12, borderBottom:'1px solid '+MP.border, background:'#FAFBFC' }}>
              {[
                { l:'Format',       v:preview.marketplace, tag:<MarketplaceBadge name={preview.marketplace} /> },
                { l:'Brand',        v:preview.brand || brand, tag:<BrandBadge name={preview.brand || brand} /> },
                { l:'Rows detected',v:(preview.rowCount||0).toLocaleString('id-ID'), mono:true },
                { l:'Selesai',      v:(preview.completedCount||0).toLocaleString('id-ID') + ' rows', mono:true },
              ].map((m,i) => (
                <div key={i} style={{ display:'flex', flexDirection:'column', gap:4 }}>
                  <span style={{ fontSize:10.5, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600 }}>{m.l}</span>
                  {m.tag ? m.tag : <span style={{ fontSize:13, fontWeight:500, fontFamily:m.mono?MP.mono:MP.sans }}>{m.v}</span>}
                </div>
              ))}
            </div>

            {preview.samples?.length > 0 && (
              <div style={{ padding:'14px 20px 8px', display:'flex', flexDirection:'column', gap:8, overflow:'auto', maxHeight:260 }}>
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <span style={{ fontSize:12.5, fontWeight:600 }}>Sample rows</span>
                  <Badge tone="neutral">Showing {preview.samples.length} of {(preview.rowCount||0).toLocaleString('id-ID')}</Badge>
                </div>
                <div style={{ border:'1px solid '+MP.border, borderRadius:8, overflow:'hidden' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:11.5, tableLayout:'fixed' }}>
                    <thead style={{ background:'#FAFBFC' }}>
                      <tr>
                        {['Order ID','Username','Product','Amount','Date'].map(h => (
                          <th key={h} style={{ textAlign:'left', padding:'8px 10px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.3, textTransform:'uppercase', color:MP.textMuted }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody style={{ fontFamily:MP.mono }}>
                      {preview.samples.map((s,i) => (
                        <tr key={i} style={{ borderBottom:i<preview.samples.length-1?'1px solid '+MP.border:'none' }}>
                          <td style={{ padding:'8px 10px', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>{s.order_id}</td>
                          <td style={{ padding:'8px 10px', fontFamily:MP.sans, overflow:'hidden', textOverflow:'ellipsis' }}>{s.username}</td>
                          <td style={{ padding:'8px 10px', fontFamily:MP.sans, overflow:'hidden', textOverflow:'ellipsis' }}>{s.product_name}</td>
                          <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>{idr(s.amount)}</td>
                          <td style={{ padding:'8px 10px', whiteSpace:'nowrap' }}>{s.order_date?.slice(0,10)||'—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div style={{ padding:'12px 20px', display:'flex', alignItems:'center', gap:10, borderTop:'1px solid '+MP.border, background:'#fff' }}>
              <span style={{ fontSize:11.5, color:MP.textMuted, flex:1 }}>Duplicate orders will be skipped. RFM scores recalculated after import.</span>
              <Button variant="secondary" size="sm" onClick={() => setPreview(null)}>Cancel</Button>
              <Button variant="primary" size="sm" icon={Icon.check(13)} onClick={confirmImport}>Confirm &amp; Import</Button>
            </div>
          </div>
        </div>
      )}

      {/* Success toast */}
      {toast && (
        <div style={{ position:'absolute', right:24, bottom:24, background:'#fff', border:'1px solid '+MP.border, borderRadius:9, padding:'10px 14px', boxShadow:'0 8px 24px rgba(15,23,42,.08)', display:'flex', alignItems:'flex-start', gap:10, maxWidth:320, animation:'fadeIn .2s ease', zIndex:100 }}>
          <span style={{ width:22, height:22, borderRadius:11, background:MP.accentSoftBg, color:MP.accent, display:'inline-flex', alignItems:'center', justifyContent:'center', flex:'0 0 22px', marginTop:1 }}>{Icon.check(12)}</span>
          <div style={{ display:'flex', flexDirection:'column', gap:2 }}>
            <span style={{ fontSize:13, fontWeight:600 }}>Import selesai</span>
            <span style={{ fontSize:11.5, color:MP.textMuted, lineHeight:1.45 }}>
              <b style={{ color:MP.textPrimary, fontWeight:500, fontFamily:MP.mono }}>{toast.added.toLocaleString('id-ID')}</b> rows added ·{' '}
              <b style={{ color:MP.textPrimary, fontWeight:500, fontFamily:MP.mono }}>{toast.skipped}</b> skipped ·{' '}
              <b style={{ color:MP.textPrimary, fontWeight:500, fontFamily:MP.mono }}>{toast.updated.toLocaleString('id-ID')}</b> status updated ·{' '}
              <b style={{ color:MP.textPrimary, fontWeight:500, fontFamily:MP.mono }}>{toast.errors}</b> errors
            </span>
            <span onClick={() => navigate('dashboard')} style={{ fontSize:11.5, color:MP.accent, marginTop:4, fontWeight:500, cursor:'pointer' }}>View customers →</span>
          </div>
          <span style={{ color:MP.textSubtle, cursor:'pointer' }} onClick={() => setToast(null)}>{Icon.x(12)}</span>
        </div>
      )}
    </div>
  )
}

function QueueRow({ file, onRemove, onPreview, navigate }) {
  const stateUi = {
    loading:    { fg:MP.textMuted,  label:'Reading…',  dot:'#9CA3AF' },
    queued:     { fg:'#6B7280',     label:'Queued',    dot:'#9CA3AF' },
    processing: { fg:MP.accent,     label:'Processing',dot:MP.accent },
    done:       { fg:MP.accent,     label:'Imported',  dot:MP.accent },
    error:      { fg:'#B91C1C',     label:'Error',     dot:'#DC2626' },
  }[file.state] || { fg:MP.textMuted, label:'Unknown', dot:'#9CA3AF' }

  return (
    <div style={{ display:'grid', gridTemplateColumns:'32px 1fr auto', gap:12, padding:'12px 16px', borderBottom:'1px solid '+MP.border, alignItems:'center' }}>
      <div style={{ width:32, height:32, borderRadius:7, background:'#F3F4F6', color:'#0F766E', display:'flex', alignItems:'center', justifyContent:'center', fontSize:9.5, fontWeight:700, fontFamily:MP.mono, letterSpacing:0.3 }}>XLSX</div>
      <div style={{ display:'flex', flexDirection:'column', gap:4, minWidth:0 }}>
        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          <span style={{ fontSize:13, fontWeight:500, fontFamily:MP.mono, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{file.name}</span>
          {file.brand && <BrandBadge name={file.brand} />}
          {file.preview?.marketplace && <MarketplaceBadge name={file.preview.marketplace} />}
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:11.5, color:MP.textMuted }}>
          {file.preview?.rowCount && <span>{file.preview.rowCount.toLocaleString('id-ID')} rows</span>}
          {file.preview?.rowCount && <span>·</span>}
          <span style={{ color:stateUi.fg, display:'inline-flex', alignItems:'center', gap:5 }}>
            <span style={{ width:5, height:5, borderRadius:3, background:stateUi.dot }} />
            {stateUi.label}
          </span>
          {file.errorMsg && <><span>·</span><span style={{ color:'#B91C1C' }}>{file.errorMsg}</span></>}
          {file.result && <><span>·</span><span>{file.result.added} added · {file.result.skipped} skipped</span></>}
        </div>
        {file.state === 'processing' && (
          <div style={{ height:4, borderRadius:2, background:'#F3F4F6', overflow:'hidden', marginTop:6 }}>
            <div style={{ width:(file.progress||0)+'%', height:'100%', background:MP.accent, borderRadius:2, transition:'width .2s' }} />
          </div>
        )}
      </div>
      <div style={{ display:'flex', alignItems:'center', gap:6 }}>
        {file.state === 'loading' && <Spinner size={14} />}
        {file.state === 'queued' && <Button variant="secondary" size="sm" onClick={onPreview}>Preview</Button>}
        {file.state === 'processing' && <span style={{ fontSize:11.5, color:MP.textMuted, fontFamily:MP.mono }}>{file.progress||0}%</span>}
        {file.state === 'done' && <Button variant="ghost" size="sm" style={{ color:MP.textMuted }} onClick={() => navigate('dashboard')}>View →</Button>}
        <button onClick={onRemove} style={{ width:28, height:28, borderRadius:6, border:'1px solid '+MP.border, background:'#fff', color:MP.textMuted, cursor:'pointer', display:'inline-flex', alignItems:'center', justifyContent:'center' }}>{Icon.x(12)}</button>
      </div>
    </div>
  )
}
