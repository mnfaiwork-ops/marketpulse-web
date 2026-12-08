import React, { useState, useEffect } from 'react'
import { MP, Icon, Badge, BrandBadge, MarketplaceBadge, Button, Card, Spinner, idr } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import UpdatePanel from '../components/ui/UpdatePanel.jsx'
import PurchasingExport from './PurchasingExport.jsx'

function RoleBadge({ role }) {
  const p = { Admin:{ fg:MP.accent, bg:MP.accentSoftBg }, Staff:{ fg:'#1D4ED8', bg:'#DBEAFE' }, Viewer:{ fg:'#475569', bg:'#E2E8F0' } }[role] || { fg:'#374151', bg:'#F3F4F6' }
  return <span style={{ display:'inline-flex', alignItems:'center', padding:'2px 8px', borderRadius:5, fontSize:11, fontWeight:600, letterSpacing:0.1, color:p.fg, background:p.bg }}>{role}</span>
}

function formatIdDate(d) {
  if (!d) return '—'
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  const [y,m,day] = d.split(' ')[0].split('-')
  return `${parseInt(day,10)} ${months[parseInt(m,10)-1]} ${y}`
}

function formatBytes(n) {
  if (n >= 1073741824) return (n/1073741824).toFixed(1)+' GB'
  if (n >= 1048576)   return (n/1048576).toFixed(1)+' MB'
  return (n/1024).toFixed(0)+' KB'
}

const EMPTY_FORM = { name:'', username:'', password:'', role:'Staff' }

export default function AdminPanel({ user, navigate, onLogout, tab }) {
  const isAdmin = user?.role === 'Admin'
  const [activeTab, setActiveTab] = useState(tab || (isAdmin ? 'users' : 'log'))
  // The sidebar links straight to a tab, also while this screen is already open.
  useEffect(() => { if (tab) setActiveTab(tab) }, [tab])
  const [users, setUsers] = useState([])
  const [uploadLog, setUploadLog] = useState([])
  const [dbInfo, setDbInfo] = useState(null)
  const [loading, setLoading] = useState(false)
  const [showAddModal, setShowAddModal] = useState(false)
  const [editUser, setEditUser] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [recalcLoading, setRecalcLoading] = useState(false)
  const [backupLoading, setBackupLoading] = useState(false)
  const [restoreConfirm, setRestoreConfirm] = useState(false)
  const [csPending, setCsPending] = useState(null)   // validated files awaiting confirmation
  const [csImporting, setCsImporting] = useState(null) // { done, total, current } while merging
  const [csImportLog, setCsImportLog] = useState([])
  const [csBackup, setCsBackup] = useState(false)      // backup before merge is opt-in: each copy is the full DB size
  const [csMessages, setCsMessages] = useState([])     // one { tone, text } per file
  const [restoreLoading, setRestoreLoading] = useState(false)
  const [toast, setToast] = useState(null)

  // Danger Zone state
  const [deleteDialog, setDeleteDialog]           = useState(null) // { platform, step }
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('')
  const [deleteLoading, setDeleteLoading]           = useState(false)

  // Column mapping state
  const [cmPlatform, setCmPlatform] = useState('Shopee')
  const [cmMappings, setCmMappings] = useState([])
  const [cmLoading, setCmLoading] = useState(false)
  const [cmEditField, setCmEditField] = useState(null)  // { fieldName, value }
  const [cmSaving, setCmSaving] = useState(false)
  const [cmTestResult, setCmTestResult] = useState(null)
  const [cmTestLoading, setCmTestLoading] = useState(false)
  const [cmResetConfirm, setCmResetConfirm] = useState(false)

  useEffect(() => { loadAll() }, [])

  useEffect(() => {
    if (isAdmin) window.electronAPI.csData.getImportLog().then(setCsImportLog)
  }, [isAdmin])

  useEffect(() => { if (activeTab === 'colmap') loadColMappings(cmPlatform) }, [activeTab, cmPlatform])

  async function loadAll() {
    setLoading(true)
    try {
      const [u, log, info] = await Promise.all([
        isAdmin ? window.electronAPI.users.list() : Promise.resolve([]),
        window.electronAPI.uploadLog.list(),
        window.electronAPI.db.info(),
      ])
      setUsers(u)
      setUploadLog(log)
      setDbInfo(info)
    } catch(e) { console.error(e) }
    setLoading(false)
  }

  async function handleCreate(e) {
    e.preventDefault()
    setFormError('')
    if (!form.name || !form.username || !form.password) { setFormError('Semua field wajib diisi.'); return }
    if (form.password.length < 6) { setFormError('Password minimal 6 karakter.'); return }
    const result = await window.electronAPI.users.create(form)
    if (result.error) { setFormError(result.error); return }
    setUsers(prev => [...prev, result])
    setShowAddModal(false); setForm(EMPTY_FORM)
  }

  async function handleEdit(e) {
    e.preventDefault()
    setFormError('')
    if (!form.name) { setFormError('Nama wajib diisi.'); return }
    if (form.password && form.password.length < 6) { setFormError('Password minimal 6 karakter.'); return }
    const result = await window.electronAPI.users.update(editUser.id, form)
    if (result.error) { setFormError(result.error); return }
    setUsers(prev => prev.map(u => u.id === editUser.id ? result : u))
    setEditUser(null); setForm(EMPTY_FORM)
  }

  async function handleDelete(u) {
    if (u.id === user.id) { alert('Tidak bisa menghapus akun sendiri.'); return }
    if (!confirm(`Hapus user "${u.username}"?`)) return
    await window.electronAPI.users.delete(u.id)
    setUsers(prev => prev.filter(x => x.id !== u.id))
  }

  function showToast(type, message, duration = 4000) {
    setToast({ type, message })
    setTimeout(() => setToast(null), duration)
  }

  async function handleCsPick() {
    setCsMessages([])
    const res = await window.electronAPI.csData.pickAndValidate()
    if (res.canceled) return
    setCsPending(res.files)
  }

  async function handleCsImport() {
    const files = (csPending || []).filter(f => !f.error)
    if (!files.length) return
    const messages = []
    if (csBackup) {
      // Each merge is one transaction, so a failed file already rolls back.
      // The backup only guards against a merge that succeeds with bad data.
      const b = await window.electronAPI.db.backup()
      if (b.canceled) return
      if (b.error) { setCsMessages([{ tone: 'error', text: 'Backup gagal, import tidak dijalankan: ' + b.error }]); return }
    }
    setCsImporting({ done: 0, total: files.length, current: files[0].fileName })
    try {
      // One at a time: each merge is a single transaction over the same tables.
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        setCsImporting({ done: i, total: files.length, current: f.fileName })
        const label = `${f.meta.source_label} (${f.fileName})`
        try {
          const res = await window.electronAPI.csData.import(f.filePath)
          if (res.error) messages.push({ tone: 'error', text: `${label}: ${res.error}` })
          else {
            const w = res.warnings && res.warnings.length ? ' Peringatan: ' + res.warnings.join(' ') : ''
            messages.push({ tone: 'ok', text:
              `${label}: ${res.stats.customers_new} customer baru, ${res.stats.orders_new} order baru, ${res.stats.orders_updated || 0} status order diperbarui, ${res.stats.journey_new} journey baru.` + w })
          }
        } catch (e) {
          messages.push({ tone: 'error', text: `${label}: import gagal, ${e.message}` })
        }
        setCsMessages([...messages])
      }
      setCsImportLog(await window.electronAPI.csData.getImportLog())
    } catch (e) {
      messages.push({ tone: 'error', text: 'Import gagal: ' + e.message })
      setCsMessages([...messages])
    }
    setCsPending(null)
    setCsImporting(null)
  }

  async function handleBackup() {
    setBackupLoading(true)
    try {
      const result = await window.electronAPI.db.backup()
      if (result.canceled) return
      if (result.error) showToast('error', 'Backup gagal: ' + result.error)
      else showToast('success', `Backup berhasil disimpan di ${result.path}`)
    } catch(e) { showToast('error', e.message) }
    setBackupLoading(false)
  }

  async function handleRestore() {
    setRestoreLoading(true)
    setRestoreConfirm(false)
    try {
      const result = await window.electronAPI.db.restore()
      if (result.canceled) { setRestoreLoading(false); return }
      if (result.error) {
        showToast('error', result.error)
      } else {
        showToast('success', 'Database berhasil dipulihkan. App akan dimuat ulang…', 2500)
        setTimeout(() => window.location.reload(), 2000)
      }
    } catch(e) { showToast('error', e.message) }
    setRestoreLoading(false)
  }

  async function loadColMappings(platform) {
    setCmLoading(true)
    setCmTestResult(null)
    setCmEditField(null)
    try {
      const data = await window.electronAPI.columnMapping.list(platform)
      setCmMappings(data)
    } catch(e) { console.error(e) }
    setCmLoading(false)
  }

  async function saveCmEdit() {
    if (!cmEditField) return
    setCmSaving(true)
    try {
      await window.electronAPI.columnMapping.update(cmPlatform, cmEditField.fieldName, cmEditField.value)
      await loadColMappings(cmPlatform)
      setCmEditField(null)
    } catch(e) { console.error(e) }
    setCmSaving(false)
  }

  async function resetColMapping() {
    setCmResetConfirm(false)
    setCmLoading(true)
    try {
      await window.electronAPI.columnMapping.reset(cmPlatform)
      await loadColMappings(cmPlatform)
    } catch(e) { console.error(e) }
    setCmLoading(false)
  }

  async function testColMapping() {
    setCmTestLoading(true)
    setCmTestResult(null)
    try {
      const result = await window.electronAPI.columnMapping.test(cmPlatform)
      if (!result.canceled) setCmTestResult(result)
    } catch(e) { console.error(e) }
    setCmTestLoading(false)
  }

  async function handleDeleteData() {
    if (!deleteDialog) return
    setDeleteLoading(true)
    try {
      const result = await window.electronAPI.admin.deleteAllData(deleteDialog.platform, user.username)
      if (result.error) {
        showToast('error', result.error)
      } else {
        const d = result.deleted
        const label = deleteDialog.platform === 'TikTokShop' ? 'TikTok Shop' : 'Shopee'
        showToast('success', `Semua data ${label} berhasil dihapus.`)
        setDeleteDialog(null)
        setDeleteConfirmInput('')
        await loadAll()
      }
    } catch(e) { showToast('error', e.message) }
    setDeleteLoading(false)
  }

  async function recalcRfm() {
    setRecalcLoading(true)
    const result = await window.electronAPI.rfm.recalculateAll()
    setRecalcLoading(false)
    alert(`RFM dihitung ulang: ${result.updated} customers diperbarui.`)
  }

  const modalForm = showAddModal || !!editUser

  return (
    <div style={{ width:'100vw', height:'100vh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary, position:'relative' }}>
      <Sidebar active="admin" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0 }}>
        <Topbar
          title={isAdmin ? 'Admin' : 'Pengaturan'}
          subtitle={isAdmin ? 'Users, import history & database' : 'Upload log & database'}
          right={isAdmin ? <Button variant="primary" size="sm" icon={Icon.plus(13)} onClick={() => { setForm(EMPTY_FORM); setFormError(''); setShowAddModal(true) }}>Add User</Button> : null}
        />

        {/* Tab bar */}
        <div style={{ padding:'0 24px', borderBottom:'1px solid '+MP.border, background:'#fff', display:'flex', alignItems:'center', gap:4, height:42 }}>
          {[
            { id:'users',  label:'Users',          count:users.length,       adminOnly:true },
            { id:'log',    label:'Upload Log',      count:uploadLog.length },
            { id:'update', label:'Update Aplikasi' },
            { id:'csdata', label:'Data CS',                                adminOnly:true },
            { id:'purchasing', label:'Data Purchasing',                       adminOnly:true },
            { id:'colmap', label:'Column Mapping',                            adminOnly:true },
            { id:'danger', label:'Danger Zone',     danger:true,              adminOnly:true },
          ].filter(t => isAdmin || !t.adminOnly).map(t => {
            const isActive = activeTab === t.id
            const isDanger = !!t.danger
            return (
              <div key={t.id} onClick={() => setActiveTab(t.id)}
                style={{ position:'relative', display:'inline-flex', alignItems:'center', gap:6, padding:'0 12px', height:42, fontSize:13, fontWeight:isActive?500:400, color:isDanger?(isActive?'#B91C1C':MP.textMuted):isActive?MP.textPrimary:MP.textMuted, cursor:'pointer' }}>
                {isDanger && (
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" style={{ color:isActive?'#B91C1C':'#9CA3AF' }}>
                    <path d="M8 1.5L14.5 13.5H1.5L8 1.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
                    <path d="M8 6.5V9.5M8 11V11.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                  </svg>
                )}
                {t.label}
                {t.count != null && <span style={{ fontSize:10.5, fontFamily:MP.mono, padding:'1px 6px', borderRadius:4, background:isActive?MP.accentSoftBg:'#F3F4F6', color:isActive?MP.accent:MP.textMuted, fontWeight:600 }}>{t.count}</span>}
                {isActive && <span style={{ position:'absolute', left:8, right:8, bottom:-1, height:2, background:isDanger?'#B91C1C':MP.accent, borderRadius:1 }} />}
              </div>
            )
          })}
        </div>

        <div style={{ flex:1, overflow:'auto', padding:'20px 24px', display:'flex', flexDirection:'column', gap:16 }}>
          {loading && <div style={{ display:'flex', justifyContent:'center', padding:'40px 0' }}><Spinner size={20} /></div>}

          {!loading && activeTab === 'users' && (
            <Card padding={0}>
              <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10 }}>
                <span style={{ fontSize:13, fontWeight:600 }}>Users</span>
                <Badge tone="neutral">{users.length} active</Badge>
              </div>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead style={{ background:'#FAFBFC' }}>
                  <tr>
                    {[['Name','left'],['Username','left'],['Role','left'],['Created','left'],['Actions','right']].map(([h,a]) => (
                      <th key={h} style={{ textAlign:a, padding:'8px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {users.map((u, i) => (
                    <tr key={u.id} style={{ borderBottom:i<users.length-1?'1px solid '+MP.border:'none' }}>
                      <td style={{ padding:'9px 14px' }}>
                        <div style={{ display:'flex', alignItems:'center', gap:9 }}>
                          <div style={{ width:26, height:26, borderRadius:13, background:'#F3F4F6', color:MP.textPrimary, display:'flex', alignItems:'center', justifyContent:'center', fontSize:10.5, fontWeight:600, flexShrink:0 }}>
                            {u.name.split(' ').map(s=>s[0]).join('').slice(0,2).toUpperCase()}
                          </div>
                          <span style={{ fontWeight:500 }}>{u.name}</span>
                        </div>
                      </td>
                      <td style={{ padding:'9px 14px', fontFamily:MP.mono, color:MP.textMuted }}>{u.username}</td>
                      <td style={{ padding:'9px 14px' }}><RoleBadge role={u.role} /></td>
                      <td style={{ padding:'9px 14px', color:MP.textMuted, fontFamily:MP.mono, fontSize:11.5 }}>{formatIdDate(u.created_at)}</td>
                      <td style={{ padding:'9px 14px', textAlign:'right' }}>
                        <span style={{ display:'inline-flex', gap:4 }}>
                          <button onClick={() => { setEditUser(u); setForm({ name:u.name, username:u.username, password:'', role:u.role }); setFormError('') }}
                            style={{ width:26, height:26, borderRadius:6, border:'1px solid '+MP.border, background:'#fff', color:MP.textMuted, cursor:'pointer', display:'inline-flex', alignItems:'center', justifyContent:'center' }}>{Icon.edit(12)}</button>
                          <button onClick={() => handleDelete(u)} disabled={u.id === user.id}
                            style={{ width:26, height:26, borderRadius:6, border:'1px solid '+MP.border, background:'#fff', color:'#B91C1C', cursor:'pointer', display:'inline-flex', alignItems:'center', justifyContent:'center', opacity:u.id===user.id?0.3:1 }}>{Icon.trash(12)}</button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {!loading && activeTab === 'update' && <UpdatePanel />}

          {!loading && activeTab === 'log' && (
            <Card padding={0}>
              <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10 }}>
                <span style={{ fontSize:13, fontWeight:600 }}>Upload Log</span>
                <Badge tone="neutral">{uploadLog.length} entries</Badge>
              </div>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead style={{ background:'#FAFBFC' }}>
                  <tr>
                    {[['Date','left'],['Brand','left'],['Marketplace','left'],['Added','right'],['Skipped','right'],['By','left'],['Duration','right']].map(([h,a]) => (
                      <th key={h} style={{ textAlign:a, padding:'8px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted, whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {uploadLog.length === 0 ? (
                    <tr><td colSpan={7} style={{ padding:'24px 14px', textAlign:'center', color:MP.textMuted }}>Belum ada log import.</td></tr>
                  ) : uploadLog.map((l, i) => (
                    <tr key={l.id} style={{ borderBottom:i<uploadLog.length-1?'1px solid '+MP.border:'none' }}>
                      <td style={{ padding:'9px 14px', fontFamily:MP.mono, color:MP.textMuted, fontSize:11.5, whiteSpace:'nowrap' }}>{l.imported_at?.replace('T',' ').slice(0,16) || '—'}</td>
                      <td style={{ padding:'9px 14px' }}><BrandBadge name={l.brand} /></td>
                      <td style={{ padding:'9px 14px' }}><MarketplaceBadge name={l.marketplace} /></td>
                      <td style={{ padding:'9px 14px', textAlign:'right', fontFamily:MP.mono }}>{(l.rows_added||0).toLocaleString('id-ID')}</td>
                      <td style={{ padding:'9px 14px', textAlign:'right', fontFamily:MP.mono, color:l.rows_skipped>0?'#B45309':MP.textMuted }}>{l.rows_skipped||0}</td>
                      <td style={{ padding:'9px 14px', fontFamily:MP.mono, color:MP.textMuted }}>{l.imported_by}</td>
                      <td style={{ padding:'9px 14px', textAlign:'right', fontFamily:MP.mono, color:MP.textMuted }}>{l.duration_ms ? (l.duration_ms/1000).toFixed(1)+'s' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {/* Purchasing tab — builds the clean file for Team Purchasing */}
          {!loading && activeTab === 'purchasing' && <PurchasingExport user={user} />}

          {/* Data CS tab — import only; export lives on Kirim ke Manager */}
          {!loading && activeTab === 'csdata' && (
            <Card>
              <div style={{ fontSize:12, color:MP.textMuted, marginBottom:16, lineHeight:1.5 }}>
                Export data mesin ini pindah ke menu <strong>Kirim ke Manager</strong> di sidebar.
                Tab ini sekarang khusus untuk menggabungkan file dari mesin CS.
              </div>
                <div style={{ fontSize:13, fontWeight:600, marginBottom:4 }}>Import Data CS</div>
                <div style={{ fontSize:12, color:MP.textMuted, marginBottom:10 }}>
                  Gabungkan file .mpx dari mesin CS ke database ini. Data digabung, bukan ditimpa —
                  tidak ada yang dihapus. Import file yang sama dua kali aman. Beberapa file bisa dipilih sekaligus.
                </div>

                {csPending ? (
                  <div style={{ padding:'10px 14px', borderRadius:8, background:'#FFFBEB', border:'1px solid #FDE68A', fontSize:12.5 }}>
                    <div style={{ fontWeight:600, marginBottom:6 }}>Konfirmasi import ({csPending.length} file)</div>
                    {csPending.map(f => (
                      <div key={f.filePath} style={{ padding:'6px 0', borderTop:'1px solid #FDE68A' }}>
                        <div style={{ fontWeight:600, wordBreak:'break-all' }}>{f.fileName}</div>
                        {f.error ? (
                          <div style={{ color:'#B91C1C' }}>Tidak bisa digabung: {f.error}</div>
                        ) : (
                          <>
                            <div>Sumber: {f.meta.source_label} (oleh {f.meta.exported_by}) · Brand: {f.meta.brands || '—'} · Dibuat: {f.meta.exported_at}</div>
                            <div>Isi: {f.counts.customers} customer, {f.counts.orders} order, {f.counts.journey} journey.</div>
                          </>
                        )}
                      </div>
                    ))}
                    {csImporting && (
                      <div style={{ marginTop:6, color:MP.textMuted }}>
                        Menggabungkan {csImporting.done + 1} dari {csImporting.total}: {csImporting.current}
                      </div>
                    )}
                    <label style={{ display:'flex', alignItems:'flex-start', gap:8, marginTop:10, cursor: csImporting ? 'default' : 'pointer' }}>
                      <input type="checkbox" checked={csBackup} onChange={e => setCsBackup(e.target.checked)} disabled={!!csImporting}
                        style={{ width:14, height:14, marginTop:2, cursor:'inherit', accentColor:MP.accent }} />
                      <span>
                        Backup database dulu sebelum digabung
                        <span style={{ display:'block', color:MP.textMuted }}>
                          Tiap backup butuh ruang kosong seukuran database{dbInfo?.size ? ` (${formatBytes(dbInfo.size)})` : ''}. File yang gagal digabung otomatis dibatalkan, jadi backup tidak wajib.
                        </span>
                      </span>
                    </label>
                    <div style={{ display:'flex', gap:8, marginTop:10 }}>
                      <Button variant="primary" size="sm" onClick={handleCsImport}
                        disabled={!!csImporting || !csPending.some(f => !f.error)}>
                        {csImporting ? 'Menggabungkan…' : `Gabungkan ${csPending.filter(f => !f.error).length} File`}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setCsPending(null)} disabled={!!csImporting}>Batal</Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="secondary" size="sm" onClick={handleCsPick}>Pilih File .mpx…</Button>
                )}

                {csImportLog.length > 0 && (
                  <div style={{ marginTop:18 }}>
                    <div style={{ fontSize:12.5, fontWeight:600, marginBottom:6 }}>Riwayat Import</div>
                    <div style={{ overflowX:'auto' }}>
                      <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                        <thead>
                          <tr>
                            {['Waktu','Sumber','Brand','Customer Baru','Order Baru','Journey Baru','Voucher Baru','Segment Baru'].map(h => (
                              <th key={h} style={{ textAlign:'left', padding:'6px 10px', color:MP.textMuted, fontWeight:600, borderBottom:'1px solid '+MP.border, whiteSpace:'nowrap' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {csImportLog.map(r => (
                            <tr key={r.id}>
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border, whiteSpace:'nowrap' }}>{r.imported_at}</td>
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border }}>{r.source_label}</td>
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border }}>{r.brands}</td>
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border }}>{r.customers_new}</td>
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border }}>{r.orders_new}</td>
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border }}>{r.journey_new}</td>
                              {/* NULL means the import predates voucher support, which is a
                                  different statement from "carried no vouchers" — so it is
                                  never rendered as 0. */}
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border }}>{r.vouchers_new ?? '—'}</td>
                              <td style={{ padding:'6px 10px', borderBottom:'1px solid '+MP.border }}>{r.segments_new ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

              {csMessages.map((m, i) => (
                <div key={i} style={{ marginTop:i ? 8 : 14, padding:'9px 12px', borderRadius:7, fontSize:12.5,
                  background: m.tone === 'error' ? '#FEF2F2' : '#ECFDF5',
                  border: '1px solid ' + (m.tone === 'error' ? '#FECACA' : '#A7F3D0'),
                  color: m.tone === 'error' ? '#B91C1C' : '#047857' }}>
                  {m.text}
                </div>
              ))}
            </Card>
          )}

          {!loading && activeTab === 'colmap' && (
            <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
              {/* Platform sub-tabs + actions */}
              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                <div style={{ display:'flex', gap:4, background:'#F3F4F6', padding:3, borderRadius:8 }}>
                  {['Shopee','TikTokShop'].map(p => (
                    <button key={p} onClick={() => { setCmPlatform(p); setCmTestResult(null); setCmEditField(null); setCmResetConfirm(false) }}
                      style={{ padding:'5px 14px', borderRadius:6, border:'none', background:cmPlatform===p?'#fff':'transparent', color:cmPlatform===p?MP.textPrimary:MP.textMuted, fontSize:12.5, fontWeight:cmPlatform===p?500:400, cursor:'pointer', boxShadow:cmPlatform===p?'0 1px 3px rgba(0,0,0,0.08)':'none' }}>
                      {p === 'TikTokShop' ? 'TikTok Shop' : p}
                    </button>
                  ))}
                </div>
                <span style={{ flex:1 }} />
                {cmResetConfirm ? (
                  <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                    <span style={{ fontSize:12, color:'#B91C1C' }}>Reset ke default?</span>
                    <Button variant="danger" size="sm" onClick={resetColMapping}>Ya, Reset</Button>
                    <Button variant="secondary" size="sm" onClick={() => setCmResetConfirm(false)}>Batal</Button>
                  </div>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => setCmResetConfirm(true)}>Reset to Default</Button>
                )}
                <Button variant="secondary" size="sm" icon={cmTestLoading ? undefined : Icon.check(12)} disabled={cmTestLoading} onClick={testColMapping}>
                  {cmTestLoading ? <Spinner size={12} /> : 'Test Mapping'}
                </Button>
              </div>

              {/* Mapping table */}
              <Card padding={0}>
                <div style={{ padding:'10px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:8 }}>
                  <span style={{ fontSize:13, fontWeight:600 }}>Column Headers</span>
                  <Badge tone="neutral">{cmMappings.length} fields</Badge>
                  <span style={{ fontSize:11.5, color:MP.textMuted, marginLeft:4 }}>
                    Edit header strings to match your .xlsx export
                  </span>
                </div>
                {cmLoading ? (
                  <div style={{ display:'flex', justifyContent:'center', padding:32 }}><Spinner size={18} /></div>
                ) : (
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead style={{ background:'#FAFBFC' }}>
                      <tr>
                        {[['Field','left'],['Current Column Header','left'],['Default','left'],['','right']].map(([h,a]) => (
                          <th key={h} style={{ textAlign:a, padding:'7px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted, whiteSpace:'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {cmMappings.map((m, i) => {
                        const isEditing = cmEditField?.fieldName === m.field_name
                        const isModified = m.column_header !== m.default_header
                        return (
                          <tr key={m.field_name} style={{ borderBottom:i<cmMappings.length-1?'1px solid '+MP.border:'none' }}>
                            <td style={{ padding:'8px 14px', whiteSpace:'nowrap' }}>
                              <div style={{ display:'flex', alignItems:'center', gap:7 }}>
                                <span style={{ fontWeight:500 }}>{m.label}</span>
                                {m.required && <span style={{ fontSize:10, fontWeight:600, padding:'1px 5px', borderRadius:4, color:MP.accent, background:MP.accentSoftBg }}>required</span>}
                              </div>
                              <div style={{ fontSize:11, color:MP.textMuted, fontFamily:MP.mono, marginTop:1 }}>{m.field_name}</div>
                            </td>
                            <td style={{ padding:'8px 14px', minWidth:220 }}>
                              {isEditing ? (
                                <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                                  <input autoFocus value={cmEditField.value}
                                    onChange={e => setCmEditField(f => ({ ...f, value:e.target.value }))}
                                    onKeyDown={e => { if (e.key==='Enter') saveCmEdit(); if (e.key==='Escape') setCmEditField(null) }}
                                    style={{ flex:1, height:30, border:'1px solid '+MP.accent, borderRadius:6, padding:'0 8px', fontSize:12.5, fontFamily:MP.mono, outline:'none', color:MP.textPrimary }} />
                                  <button onClick={saveCmEdit} disabled={cmSaving}
                                    style={{ height:28, padding:'0 10px', borderRadius:6, border:'none', background:MP.accent, color:'#fff', fontSize:12, cursor:'pointer', fontWeight:500 }}>
                                    {cmSaving ? '…' : 'Save'}
                                  </button>
                                  <button onClick={() => setCmEditField(null)}
                                    style={{ height:28, padding:'0 8px', borderRadius:6, border:'1px solid '+MP.border, background:'#fff', fontSize:12, cursor:'pointer', color:MP.textMuted }}>
                                    ✕
                                  </button>
                                </div>
                              ) : (
                                <span style={{ fontFamily:MP.mono, fontSize:12, color:isModified?'#1D4ED8':MP.textPrimary, background:isModified?'#EFF6FF':'transparent', padding:isModified?'2px 6px':'0', borderRadius:isModified?4:0 }}>
                                  {m.column_header}
                                </span>
                              )}
                            </td>
                            <td style={{ padding:'8px 14px', fontFamily:MP.mono, fontSize:11.5, color:MP.textMuted, whiteSpace:'nowrap' }}>
                              {isModified ? m.default_header : '—'}
                            </td>
                            <td style={{ padding:'8px 14px', textAlign:'right' }}>
                              {!isEditing && (
                                <button onClick={() => setCmEditField({ fieldName:m.field_name, value:m.column_header })}
                                  style={{ height:26, padding:'0 10px', borderRadius:5, border:'1px solid '+MP.border, background:'#fff', fontSize:11.5, color:MP.textMuted, cursor:'pointer', display:'inline-flex', alignItems:'center', gap:5 }}>
                                  {Icon.edit(11)} Edit
                                </button>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </Card>

              {/* Test result */}
              {cmTestResult && (
                <Card padding={0}>
                  {cmTestResult.error ? (
                    <div style={{ padding:'12px 16px', display:'flex', alignItems:'center', gap:10, color:'#B91C1C' }}>
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4"/><path d="M8 5v3.5M8 10.5v.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
                      <span style={{ fontSize:12.5 }}>{cmTestResult.error}</span>
                    </div>
                  ) : (
                    <>
                      <div style={{ padding:'10px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10 }}>
                        <span style={{ fontSize:13, fontWeight:600 }}>Test Result</span>
                        <Badge tone="teal">{cmTestResult.matched.length} matched</Badge>
                        {cmTestResult.missing.length > 0 && <Badge tone="red">{cmTestResult.missing.length} missing</Badge>}
                        <span style={{ fontSize:11.5, color:MP.textMuted }}>{cmTestResult.totalHeaders} total headers in file</span>
                      </div>
                      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:0 }}>
                        <div style={{ padding:'10px 14px', borderRight:'1px solid '+MP.border }}>
                          <div style={{ fontSize:11, fontWeight:600, color:'#0D9373', textTransform:'uppercase', letterSpacing:0.5, marginBottom:8 }}>Matched</div>
                          {cmTestResult.matched.map(r => (
                            <div key={r.field} style={{ display:'flex', alignItems:'center', gap:8, padding:'4px 0', fontSize:12 }}>
                              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-6" stroke="#0D9373" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                              <span style={{ color:MP.textMuted, minWidth:110 }}>{r.field}</span>
                              <span style={{ fontFamily:MP.mono, fontSize:11.5, color:MP.textPrimary }}>{r.header}</span>
                            </div>
                          ))}
                        </div>
                        <div style={{ padding:'10px 14px' }}>
                          <div style={{ fontSize:11, fontWeight:600, color:cmTestResult.missing.length>0?'#B91C1C':MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, marginBottom:8 }}>
                            {cmTestResult.missing.length > 0 ? 'Missing — update mapping' : 'Missing (none)'}
                          </div>
                          {cmTestResult.missing.length === 0 ? (
                            <div style={{ fontSize:12, color:MP.textMuted }}>All fields matched ✓</div>
                          ) : cmTestResult.missing.map(r => (
                            <div key={r.field} style={{ display:'flex', alignItems:'center', gap:8, padding:'4px 0', fontSize:12 }}>
                              <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="#B91C1C" strokeWidth="1.6" strokeLinecap="round"/></svg>
                              <span style={{ color:MP.textMuted, minWidth:110 }}>{r.field}</span>
                              <span style={{ fontFamily:MP.mono, fontSize:11.5, color:'#B91C1C' }}>{r.header}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </Card>
              )}
            </div>
          )}

          {/* Danger Zone tab */}
          {!loading && activeTab === 'danger' && (
            <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
              {/* Section header */}
              <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                <div style={{ width:32, height:32, borderRadius:8, background:'#FEF2F2', color:'#B91C1C', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M8 1.5L14.5 13.5H1.5L8 1.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/><path d="M8 6.5V9.5M8 11V11.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
                </div>
                <div>
                  <div style={{ fontSize:14, fontWeight:600, color:'#B91C1C' }}>Danger Zone</div>
                  <div style={{ fontSize:12, color:MP.textMuted }}>Tindakan ini tidak dapat dibatalkan.</div>
                </div>
              </div>

              {/* Two delete cards */}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
                {[
                  {
                    platform:    'Shopee',
                    label:       'Hapus Semua Data Shopee',
                    description: 'Menghapus semua data orders dan customers yang berasal dari Shopee.',
                    badge:       { fg:'#EA580C', bg:'#FFF1E6', text:'Shopee' },
                  },
                  {
                    platform:    'TikTokShop',
                    label:       'Hapus Semua Data TikTok Shop',
                    description: 'Menghapus semua data orders dan customers yang berasal dari TikTok Shop.',
                    badge:       { fg:'#0F172A', bg:'#E5E7EB', text:'TikTok Shop' },
                  },
                ].map(({ platform, label, description, badge }) => (
                  <div key={platform} style={{ background:'#fff', border:'1px solid #FECACA', borderRadius:10, padding:18, display:'flex', flexDirection:'column', gap:12 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                      <span style={{ display:'inline-flex', alignItems:'center', padding:'3px 10px', borderRadius:6, fontSize:12, fontWeight:600, color:badge.fg, background:badge.bg }}>
                        {badge.text}
                      </span>
                    </div>
                    <div>
                      <div style={{ fontSize:13, fontWeight:600, color:MP.textPrimary, marginBottom:4 }}>{label}</div>
                      <div style={{ fontSize:12, color:MP.textMuted, lineHeight:1.55 }}>{description}</div>
                    </div>
                    <button
                      onClick={() => { setDeleteDialog({ platform, step: 1 }); setDeleteConfirmInput('') }}
                      style={{ alignSelf:'flex-start', padding:'6px 14px', borderRadius:7, border:'1px solid #FECACA', background:'#fff', color:'#B91C1C', fontSize:12.5, fontWeight:500, cursor:'pointer' }}>
                      Hapus Data {platform === 'TikTokShop' ? 'TikTok Shop' : 'Shopee'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* DB info card */}
          {!loading && dbInfo && (
            <Card padding={18}>
              <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
                <div style={{ width:28, height:28, borderRadius:7, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center' }}>{Icon.db(14)}</div>
                <div style={{ display:'flex', flexDirection:'column', lineHeight:1.2 }}>
                  <span style={{ fontSize:13, fontWeight:600 }}>Local database</span>
                  <span style={{ fontSize:11.5, color:MP.textMuted }}>SQLite · offline-first storage</span>
                </div>
                <span style={{ marginLeft:'auto', display:'inline-flex', alignItems:'center', gap:6, fontSize:11.5, color:MP.accent, fontWeight:500 }}>
                  <span style={{ width:6, height:6, borderRadius:3, background:MP.accent }} />Healthy
                </span>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(5, 1fr)', gap:16 }}>
                {[
                  { label:'File path',       value:dbInfo.path,                                          small:true },
                  { label:'Size',            value:formatBytes(dbInfo.size||0) },
                  { label:'Last import',     value:dbInfo.lastImport ? dbInfo.lastImport.slice(0,16) : 'Never' },
                  { label:'Total customers', value:(dbInfo.totalCustomers||0).toLocaleString('id-ID') },
                  { label:'Total orders',    value:(dbInfo.totalOrders||0).toLocaleString('id-ID') },
                ].map(s => (
                  <div key={s.label} style={{ display:'flex', flexDirection:'column', gap:5, minWidth:0 }}>
                    <span style={{ fontSize:10.5, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.6, fontWeight:600 }}>{s.label}</span>
                    <span style={{ fontSize:s.small?11.5:13.5, fontWeight:500, fontFamily:MP.mono, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{s.value}</span>
                  </div>
                ))}
              </div>
              <div style={{ display:'flex', gap:8, marginTop:14, flexWrap:'wrap', alignItems:'center' }}>
                <Button variant="secondary" size="sm" onClick={recalcRfm} disabled={recalcLoading}>
                  {recalcLoading ? <Spinner size={13} /> : 'Recalculate RFM'}
                </Button>
                {(isAdmin || user?.role === 'Staff') && (
                  <>
                    <div style={{ width:1, height:20, background:MP.border }} />
                    <Button variant="secondary" size="sm" disabled={backupLoading} onClick={handleBackup}
                      icon={<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M3 11v2.5A1.5 1.5 0 0 0 4.5 15h7a1.5 1.5 0 0 0 1.5-1.5V11M8 1v8M8 9l-2.5-2.5M8 9l2.5-2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>}>
                      {backupLoading ? 'Menyimpan…' : 'Backup Database'}
                    </Button>
                    {restoreConfirm ? (
                      <div style={{ display:'flex', alignItems:'center', gap:7, padding:'6px 10px', background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, fontSize:12 }}>
                        <span style={{ color:'#B91C1C', fontWeight:500 }}>Restore akan mengganti SEMUA data yang ada. Lanjutkan?</span>
                        <button onClick={handleRestore} disabled={restoreLoading}
                          style={{ padding:'4px 10px', borderRadius:5, border:'none', background:'#B91C1C', color:'#fff', fontSize:12, fontWeight:500, cursor:'pointer' }}>
                          {restoreLoading ? 'Memproses…' : 'Lanjutkan'}
                        </button>
                        <button onClick={() => setRestoreConfirm(false)}
                          style={{ padding:'4px 8px', borderRadius:5, border:'1px solid #FECACA', background:'#fff', fontSize:12, color:'#B91C1C', cursor:'pointer' }}>
                          Batal
                        </button>
                      </div>
                    ) : (
                      <Button variant="secondary" size="sm" disabled={restoreLoading}
                        icon={<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M13 5v-2.5A1.5 1.5 0 0 0 11.5 1h-7A1.5 1.5 0 0 0 3 2.5V5M8 15V7M8 7l-2.5 2.5M8 7l2.5 2.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                        onClick={() => setRestoreConfirm(true)}>
                        Restore Database
                      </Button>
                    )}
                  </>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div style={{ position:'fixed', bottom:24, right:24, zIndex:200, maxWidth:480, display:'flex', alignItems:'flex-start', gap:10, padding:'12px 16px', borderRadius:10, boxShadow:'0 8px 24px rgba(15,23,42,0.18)', background:toast.type==='success'?'#0D9373':'#B91C1C', color:'#fff', fontSize:13, fontWeight:500, lineHeight:1.4 }}>
          <span style={{ flexShrink:0, marginTop:1 }}>
            {toast.type === 'success'
              ? <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3 8l4 4 6-6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
              : <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round"/></svg>}
          </span>
          <span>{toast.message}</span>
          <span onClick={() => setToast(null)} style={{ marginLeft:8, cursor:'pointer', opacity:0.7, flexShrink:0 }}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="#fff" strokeWidth="1.6" strokeLinecap="round"/></svg>
          </span>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleteDialog && (
        <div style={{ position:'absolute', inset:0, background:'rgba(15,23,42,0.4)', display:'flex', alignItems:'center', justifyContent:'center', paddingLeft:220, zIndex:50 }}>
          <div style={{ width:480, background:'#fff', border:'1px solid '+MP.border, borderRadius:12, boxShadow:'0 24px 60px rgba(15,23,42,.3)', display:'flex', flexDirection:'column', overflow:'hidden' }}>

            {/* Header */}
            <div style={{ padding:'16px 20px 12px', borderBottom:'1px solid #FECACA', background:'#FEF2F2', display:'flex', alignItems:'flex-start', gap:12 }}>
              <div style={{ width:32, height:32, borderRadius:8, background:'#FEE2E2', color:'#B91C1C', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none"><path d="M8 1.5L14.5 13.5H1.5L8 1.5Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/><path d="M8 6.5V9.5M8 11V11.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
              </div>
              <div style={{ flex:1, lineHeight:1.3 }}>
                <div style={{ fontSize:14, fontWeight:600, color:'#B91C1C' }}>
                  {deleteDialog.step === 1
                    ? `Hapus Semua Data ${deleteDialog.platform === 'TikTokShop' ? 'TikTok Shop' : 'Shopee'}?`
                    : 'Konfirmasi Penghapusan'}
                </div>
                <div style={{ fontSize:12, color:'#9B1C1C', marginTop:2 }}>Tindakan ini tidak dapat dibatalkan.</div>
              </div>
              <span onClick={() => { setDeleteDialog(null); setDeleteConfirmInput('') }}
                style={{ color:MP.textMuted, cursor:'pointer', marginTop:2 }}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
              </span>
            </div>

            {/* Body */}
            <div style={{ padding:'18px 20px', display:'flex', flexDirection:'column', gap:14 }}>
              {deleteDialog.step === 1 ? (
                <>
                  <div style={{ fontSize:13, color:MP.textPrimary }}>Tindakan ini akan menghapus:</div>
                  <ul style={{ margin:0, paddingLeft:18, display:'flex', flexDirection:'column', gap:6 }}>
                    {[
                      `Semua data orders dari ${deleteDialog.platform === 'TikTokShop' ? 'TikTok Shop' : 'Shopee'}`,
                      `Semua data customers yang hanya memiliki riwayat order dari ${deleteDialog.platform === 'TikTokShop' ? 'TikTok Shop' : 'Shopee'}`,
                      'Semua RFM scores terkait',
                      'Semua data follow up status dan onboarding terkait',
                    ].map(item => (
                      <li key={item} style={{ fontSize:12.5, color:MP.textPrimary, lineHeight:1.5 }}>{item}</li>
                    ))}
                  </ul>
                  <div style={{ padding:'10px 12px', background:'#EFF6FF', border:'1px solid #BFDBFE', borderRadius:7, fontSize:12, color:'#1D4ED8', lineHeight:1.5 }}>
                    Customers yang memiliki order dari platform lain tidak akan dihapus.
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontSize:13, color:MP.textPrimary }}>Ketik <strong>HAPUS</strong> untuk mengkonfirmasi:</div>
                  <input
                    autoFocus
                    value={deleteConfirmInput}
                    onChange={e => setDeleteConfirmInput(e.target.value)}
                    placeholder="HAPUS"
                    style={{ height:38, border:'1px solid #FECACA', borderRadius:7, padding:'0 12px', fontSize:14, fontFamily:MP.mono, outline:'none', color:'#B91C1C', letterSpacing:1, boxSizing:'border-box', width:'100%' }}
                  />
                </>
              )}
            </div>

            {/* Footer */}
            <div style={{ padding:'12px 20px', display:'flex', gap:8, borderTop:'1px solid '+MP.border, background:'#FAFBFC', justifyContent:'flex-end' }}>
              <button onClick={() => { setDeleteDialog(null); setDeleteConfirmInput('') }}
                style={{ padding:'7px 16px', borderRadius:7, border:'1px solid '+MP.border, background:'#fff', color:MP.textPrimary, fontSize:13, fontWeight:500, cursor:'pointer' }}>
                Batal
              </button>
              {deleteDialog.step === 1 ? (
                <button onClick={() => setDeleteDialog(d => ({ ...d, step: 2 }))}
                  style={{ padding:'7px 16px', borderRadius:7, border:'none', background:'#B91C1C', color:'#fff', fontSize:13, fontWeight:500, cursor:'pointer', display:'inline-flex', alignItems:'center', gap:6 }}>
                  Lanjutkan →
                </button>
              ) : (
                <button
                  onClick={handleDeleteData}
                  disabled={deleteConfirmInput !== 'HAPUS' || deleteLoading}
                  style={{ padding:'7px 16px', borderRadius:7, border:'none', background:'#B91C1C', color:'#fff', fontSize:13, fontWeight:500, cursor:deleteConfirmInput === 'HAPUS' && !deleteLoading ? 'pointer' : 'not-allowed', opacity:deleteConfirmInput === 'HAPUS' && !deleteLoading ? 1 : 0.5 }}>
                  {deleteLoading ? 'Menghapus…' : 'Hapus Sekarang'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit user modal */}
      {modalForm && (
        <div style={{ position:'absolute', inset:0, background:'rgba(15,23,42,0.32)', display:'flex', alignItems:'center', justifyContent:'center', paddingLeft:220, zIndex:50 }}>
          <form onSubmit={editUser ? handleEdit : handleCreate}
            style={{ width:440, background:'#fff', border:'1px solid '+MP.border, borderRadius:12, boxShadow:'0 24px 60px rgba(15,23,42,.25)', display:'flex', flexDirection:'column', overflow:'hidden' }}>
            <div style={{ padding:'16px 20px 12px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'flex-start', gap:12 }}>
              <div style={{ width:32, height:32, borderRadius:8, background:MP.accentSoftBg, color:MP.accent, display:'flex', alignItems:'center', justifyContent:'center' }}>{Icon.user(15)}</div>
              <div style={{ flex:1, display:'flex', flexDirection:'column', lineHeight:1.3 }}>
                <span style={{ fontSize:14, fontWeight:600 }}>{editUser ? 'Edit user' : 'Add user'}</span>
                <span style={{ fontSize:11.5, color:MP.textMuted }}>Account on this device.</span>
              </div>
              <span style={{ color:MP.textMuted, cursor:'pointer' }} onClick={() => { setShowAddModal(false); setEditUser(null) }}>{Icon.x(14)}</span>
            </div>

            <div style={{ padding:20, display:'flex', flexDirection:'column', gap:14 }}>
              {[
                { label:'Name',     key:'name',     type:'text',     mono:false, placeholder:'e.g. Sinta Mahesa' },
                { label:'Username', key:'username', type:'text',     mono:true,  placeholder:'sinta.mahesa', disabled:!!editUser },
                { label:'Password', key:'password', type:'password', mono:true,  placeholder:editUser?'Leave blank to keep current':'Minimum 6 characters' },
              ].map(f => (
                <label key={f.key} style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  <span style={{ fontSize:12.5, fontWeight:500 }}>{f.label}</span>
                  <input type={f.type} value={form[f.key]} onChange={e => setForm(x => ({ ...x, [f.key]:e.target.value }))} placeholder={f.placeholder} disabled={f.disabled}
                    style={{ height:36, border:'1px solid '+MP.border, borderRadius:7, padding:'0 10px', fontSize:13, fontFamily:f.mono?MP.mono:MP.sans, outline:'none', background:f.disabled?'#F9FAFB':'#fff', color:MP.textPrimary, boxSizing:'border-box', width:'100%' }} />
                </label>
              ))}
              <label style={{ display:'flex', flexDirection:'column', gap:6 }}>
                <span style={{ fontSize:12.5, fontWeight:500 }}>Role</span>
                <select value={form.role} onChange={e => setForm(x => ({ ...x, role:e.target.value }))}
                  style={{ height:36, border:'1px solid '+MP.border, borderRadius:7, padding:'0 10px', fontSize:13, fontFamily:MP.sans, outline:'none', background:'#fff', color:MP.textPrimary }}>
                  <option value="Admin">Admin</option>
                  <option value="Staff">Staff</option>
                  <option value="Viewer">Viewer</option>
                </select>
              </label>
              {formError && <div style={{ background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, padding:'8px 12px', fontSize:12.5, color:'#B91C1C' }}>{formError}</div>}
            </div>

            <div style={{ padding:'12px 20px', display:'flex', gap:8, borderTop:'1px solid '+MP.border, background:'#FAFBFC', justifyContent:'flex-end' }}>
              <Button variant="secondary" size="sm" type="button" onClick={() => { setShowAddModal(false); setEditUser(null) }}>Cancel</Button>
              <Button variant="primary" size="sm" type="submit">{editUser ? 'Save changes' : 'Create user'}</Button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
