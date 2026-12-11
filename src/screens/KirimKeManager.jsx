import React, { useState, useEffect, useCallback } from 'react'
import { MP, Button, Card, Spinner, idr } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function firstOfMonthISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

function fileSize(bytes) {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

const inputStyle = {
  height: 34, border: '1px solid ' + MP.border, borderRadius: 7, padding: '0 10px',
  fontSize: 13, fontFamily: MP.sans, outline: 'none', background: '#fff',
  color: MP.textPrimary, boxSizing: 'border-box',
}

// Each step states what it is for, so an operator who has never been shown
// this screen can work out the order without being told.
function Step({ n, title, children, done }) {
  return (
    <Card padding={16} style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
      <div style={{
        width: 24, height: 24, borderRadius: 12, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 12, fontWeight: 600,
        background: done ? MP.accent : MP.border,
        color: done ? '#fff' : MP.textMuted,
      }}>{done ? '✓' : n}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{title}</div>
        {children}
      </div>
    </Card>
  )
}

function SummaryRow({ label, value }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, padding: '4px 0' }}>
      <span style={{ color: MP.textMuted }}>{label}</span>
      <span style={{ fontFamily: MP.mono }}>{value}</span>
    </div>
  )
}

export default function KirimKeManager({ user, navigate, onLogout }) {
  const [machineLabel, setMachineLabel] = useState('')
  const [labelDraft, setLabelDraft] = useState('')
  const [savingLabel, setSavingLabel] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [result, setResult] = useState(null)
  const [lastExportAt, setLastExportAt] = useState('')

  const [range, setRange] = useState({ startDate: firstOfMonthISO(), endDate: localDateISO() })
  const [summary, setSummary] = useState(null)

  useEffect(() => {
    window.electronAPI.csData.getMachineLabel().then(l => { setMachineLabel(l || ''); setLabelDraft(l || '') })
    window.electronAPI.csData.getLastExportAt().then(v => setLastExportAt(v || ''))
  }, [])

  const loadSummary = useCallback(async () => {
    try {
      setSummary(await window.electronAPI.report.getCsSelfSummary({
        username: user.username,
        startDate: range.startDate,
        endDate: range.endDate,
      }))
    } catch (e) {
      setSummary(null)
    }
  }, [user.username, range.startDate, range.endDate])

  useEffect(() => { loadSummary() }, [loadSummary])

  async function saveLabel() {
    const v = labelDraft.trim()
    if (!v) return
    setSavingLabel(true)
    await window.electronAPI.csData.setMachineLabel(v)
    setMachineLabel(v)
    setSavingLabel(false)
  }

  async function handleExport() {
    if (!machineLabel) return
    setExporting(true)
    setResult(null)
    try {
      const r = await window.electronAPI.csData.export({
        sourceLabel: machineLabel,
        exportedBy: user.username,
      })
      if (!r.canceled) {
        setResult(r)
        if (r.saved) window.electronAPI.csData.getLastExportAt().then(v => setLastExportAt(v || ''))
      }
    } catch (e) {
      setResult({ error: e.message })
    }
    setExporting(false)
  }

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="kirim" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar title="Kirim ke Manager" subtitle="Bikin file data mesin ini untuk digabung manager" />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)' }}>
          <div style={{ display:'flex', gap:20, alignItems:'flex-start', flexWrap:'wrap' }}>

            <div style={{ flex:1, minWidth:'min(100%, 380px)', display:'flex', flexDirection:'column', gap:12 }}>

              <Step n={1} title="Isi label mesin" done={!!machineLabel}>
                <div style={{ fontSize:12, color:MP.textMuted, marginBottom:10, lineHeight:1.5 }}>
                  Nama mesin ini, dipakai manager untuk tahu data ini datang dari siapa. Contoh: “CS Amura”.
                  Wajib diisi sebelum export.
                </div>
                <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                  <input value={labelDraft} onChange={e => setLabelDraft(e.target.value)}
                    placeholder="CS Amura" style={{ ...inputStyle, width:240 }} />
                  <Button variant="secondary" size="sm" onClick={saveLabel}
                    disabled={savingLabel || !labelDraft.trim() || labelDraft.trim() === machineLabel}>
                    {savingLabel ? 'Menyimpan…' : 'Simpan'}
                  </Button>
                </div>
              </Step>

              <Step n={2} title="Export file .mpx" done={!!result?.saved}>
                <div style={{ fontSize:12, color:MP.textMuted, marginBottom:10, lineHeight:1.5 }}>
                  Bikin satu file berisi seluruh data mesin ini — customer, order, onboarding, voucher dan segment.
                  File dikompres otomatis, jadi ukurannya kecil. Tidak ada yang dihapus dari mesin ini.
                </div>
                <Button variant="primary" size="sm" onClick={handleExport} disabled={exporting || !machineLabel}>
                  {exporting ? <><Spinner size={13} /><span style={{ marginLeft:8 }}>Menyimpan…</span></> : 'Export Sekarang'}
                </Button>
                {!machineLabel && (
                  <div style={{ fontSize:11.5, color:'#B45309', marginTop:8 }}>Selesaikan langkah 1 dulu.</div>
                )}
                {lastExportAt && (
                  <div style={{ fontSize:11.5, color:MP.textMuted, marginTop:8 }}>
                    Export terakhir dari mesin ini: {lastExportAt}
                  </div>
                )}
                {result?.error && (
                  <div style={{ marginTop:10, background:'#FEF2F2', border:'1px solid #FECACA', borderRadius:7, padding:'9px 12px', fontSize:12.5, color:'#B91C1C' }}>
                    {result.error}
                  </div>
                )}
                {result?.saved && (
                  <div style={{ marginTop:10, background:MP.accentSoftBg, border:'1px solid '+MP.accent+'55', borderRadius:7, padding:'9px 12px', fontSize:12.5 }}>
                    <div style={{ fontWeight:600, color:MP.accent, marginBottom:4 }}>
                      File tersimpan{result.bytes ? ` · ${fileSize(result.bytes)}` : ''}
                    </div>
                    <div style={{ color:MP.textMuted, wordBreak:'break-all', marginBottom:6 }}>{result.path}</div>
                    <div style={{ color:MP.textPrimary }}>
                      {result.counts.customers} customer · {result.counts.orders} order · {result.counts.journey} journey · {result.counts.vouchers} voucher · {result.counts.segments} segment
                    </div>
                  </div>
                )}
              </Step>

              <Step n={3} title="Kirim filenya ke manager" done={false}>
                <div style={{ fontSize:12, color:MP.textMuted, lineHeight:1.6 }}>
                  Kirim file .mpx tadi ke manager lewat WhatsApp atau drive bersama. Manager yang menggabungkannya
                  lewat menu Admin → Data CS. File yang sama boleh dikirim dua kali — tidak akan dobel.
                </div>
              </Step>

            </div>

            <Card padding={16} style={{ flex:'1 1 300px', maxWidth:'100%' }}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:4 }}>Angka Kamu</div>
              <div style={{ fontSize:11.5, color:MP.textMuted, marginBottom:12, lineHeight:1.5 }}>
                Aktivitas yang tercatat atas nama {user.name || user.username} di mesin ini.
              </div>

              <div style={{ display:'flex', gap:6, marginBottom:12 }}>
                <input type="date" value={range.startDate} style={{ ...inputStyle, flex:1, fontSize:12 }}
                  onChange={e => setRange(r => ({ ...r, startDate: e.target.value }))} />
                <input type="date" value={range.endDate} style={{ ...inputStyle, flex:1, fontSize:12 }}
                  onChange={e => setRange(r => ({ ...r, endDate: e.target.value }))} />
              </div>

              {!summary ? <Spinner /> : (
                <>
                  <div style={{ fontSize:11, fontWeight:600, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.4, margin:'10px 0 4px' }}>Onboarding New</div>
                  <SummaryRow label="Checkpoint 1" value={summary.onboarding.cp1} />
                  <SummaryRow label="Checkpoint 2" value={summary.onboarding.cp2} />
                  <SummaryRow label="Checkpoint 3" value={summary.onboarding.cp3} />
                  <SummaryRow label="Total" value={summary.onboarding.total} />

                  {/* Work on existing customers used to be missing from this
                      summary entirely — the report it reads counted only
                      is_new = 1, so a CS who spent the period on existing
                      customers handed their manager a page of zeroes. */}
                  <div style={{ fontSize:11, fontWeight:600, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.4, margin:'14px 0 4px' }}>Follow Up Existing</div>
                  <SummaryRow label="Checkpoint 1" value={summary.followUpExisting.cp1} />
                  <SummaryRow label="Checkpoint 2" value={summary.followUpExisting.cp2} />
                  <SummaryRow label="Checkpoint 3" value={summary.followUpExisting.cp3} />
                  <SummaryRow label="Total" value={summary.followUpExisting.total} />

                  <div style={{ fontSize:11, fontWeight:600, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.4, margin:'14px 0 4px' }}>To do</div>
                  <SummaryRow label="Total" value={summary.followUp.total} />

                  <div style={{ fontSize:11, fontWeight:600, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.4, margin:'14px 0 4px' }}>Voucher</div>
                  <SummaryRow label="Baris terisi" value={summary.vouchers.rows} />
                  <SummaryRow label="Claimed" value={summary.vouchers.vouchersClaimed} />
                  <SummaryRow label="Orders" value={summary.vouchers.orders} />
                  <SummaryRow label="GMV" value={idr(summary.vouchers.gmv)} />
                </>
              )}
            </Card>

          </div>
        </div>
      </div>
    </div>
  )
}
