import React, { useState, useEffect, useCallback, useRef } from 'react'
import { MP, Icon, idr, idrShort, Badge, Button, Card, KPI, Spinner } from '../components/ui/index.jsx'
import { RevenueTrendChart } from '../components/ui/Charts.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const INPUT = { padding:'5px 10px', borderRadius:7, background:'#fff', border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary, outline:'none' }
const TH = { padding:'8px 14px', fontWeight:500, borderBottom:'1px solid '+MP.border, fontSize:10.5, letterSpacing:0.4, textTransform:'uppercase', color:MP.textMuted, whiteSpace:'nowrap' }
const TD = { padding:'7px 14px', fontFamily:MP.mono, textAlign:'right', whiteSpace:'nowrap' }

function pad2(n) { return String(n).padStart(2, '0') }
function monthKey(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}` }
function previousMonth(ym) {
  const [y, m] = ym.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${pad2(m - 1)}`
}
function weekdayOf(ym, day) {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m - 1, day).getDay()
}
function num(n) { return Math.round(n || 0).toLocaleString('id-ID') }
function signed(n, format = num) { return `${n > 0 ? '+' : ''}${format(n)}` }
function pct(a, b) {
  if (!b) return '—'
  const v = ((a - b) / b) * 100
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}%`
}

function Toast({ message, onClose }) {
  if (!message) return null
  return (
    <div style={{ position:'fixed', bottom:24, left:'50%', transform:'translateX(-50%)', background:'#1F2937', color:'#F9FAFB', borderRadius:10, padding:'12px 20px', fontSize:13, fontWeight:500, boxShadow:'0 4px 20px rgba(0,0,0,0.25)', zIndex:9999, display:'flex', alignItems:'center', gap:12, maxWidth:'80vw' }}>
      {message}
      <button onClick={onClose} style={{ background:'none', border:'none', color:'#9CA3AF', cursor:'pointer', padding:0, fontSize:14, lineHeight:1 }}>×</button>
    </div>
  )
}

function Notice({ tone = 'warn', children, action }) {
  const c = tone === 'error' ? { fg:'#B91C1C', bg:'#FEE2E2' } : { fg:'#C2410C', bg:'#FFEDD5' }
  return (
    <div style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 14px', borderRadius:10, background:c.bg, color:c.fg, fontSize:12.5 }}>
      <span style={{ flex:1 }}>{children}</span>
      {action}
    </div>
  )
}

function CardHeader({ title, children }) {
  return (
    <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
      <span style={{ fontSize:13, fontWeight:600 }}>{title}</span>
      <span style={{ flex:1 }} />
      {children}
    </div>
  )
}

function Toggle({ value, options, onChange }) {
  return (
    <div style={{ display:'inline-flex', border:'1px solid '+MP.border, borderRadius:7, overflow:'hidden' }}>
      {options.map(([val, label]) => (
        <span key={val} onClick={() => onChange(val)}
          style={{ padding:'5px 10px', fontSize:12, cursor:'pointer', background:value===val?MP.accent:'#fff', color:value===val?'#fff':MP.textPrimary, fontWeight:value===val?500:400 }}>
          {label}
        </span>
      ))}
    </div>
  )
}

// The month as a strip of dates, grouped into its weeks. The gap after any date is a
// button: clicking it ends a week there, or joins the week to the next one.
function WeekStrip({ month, weeks, through, onToggle }) {
  const [hovered, setHovered] = useState(null)
  const lastDay = weeks[weeks.length - 1]?.end

  function gap(day, isBoundary) {
    const active = hovered === day
    return (
      <button key={`gap-${day}`} type="button" onClick={() => onToggle(day)}
        onMouseEnter={() => setHovered(day)} onMouseLeave={() => setHovered(null)}
        aria-label={isBoundary ? `Gabungkan minggu setelah tanggal ${day}` : `Pisahkan minggu setelah tanggal ${day}`}
        title={isBoundary ? 'Klik untuk menggabungkan' : 'Klik untuk memisahkan'}
        style={{ flex:'0 0 10px', alignSelf:'stretch', padding:0, border:'none', background:'transparent', cursor:'pointer', display:'flex', justifyContent:'center' }}>
        <span style={{ width:2, height:'100%', borderRadius:1, background: isBoundary ? (active ? '#B91C1C' : MP.accent) : (active ? MP.accent : 'transparent') }} />
      </button>
    )
  }

  return (
    <div style={{ display:'flex', overflowX:'auto', paddingBottom:2 }}>
      {weeks.flatMap((w, i) => {
        const days = Array.from({ length: w.end - w.start + 1 }, (_, n) => w.start + n)
        const group = (
          <div key={`week-${w.start}`} style={{ flex:`${days.length} 0 auto`, display:'flex', flexDirection:'column', gap:6 }}>
            <div style={{ display:'flex', borderRadius:9, border:'1px solid '+MP.border, background: i % 2 === 0 ? MP.accentSoftBg : '#FAFBFC' }}>
              {days.flatMap(d => {
                const muted = d > through
                const cell = (
                  <div key={d} style={{ flex:'1 1 0', minWidth:22, padding:'7px 0', display:'flex', flexDirection:'column', alignItems:'center', gap:2, color: muted ? MP.textSubtle : MP.textPrimary }}>
                    <span style={{ fontSize:10.5, color:MP.textMuted }}>{DAY_NAMES[weekdayOf(month, d)].slice(0, 3)}</span>
                    <span style={{ fontSize:12.5, fontWeight: muted ? 400 : 600, fontFamily:MP.mono }}>{d}</span>
                  </div>
                )
                return d === w.end ? [cell] : [cell, gap(d, false)]
              })}
            </div>
            <div style={{ fontSize:11, fontWeight:600, color:MP.textMuted, whiteSpace:'nowrap' }}>
              Minggu {i + 1}: {w.start === w.end ? w.start : `${w.start}-${w.end}`}
            </div>
          </div>
        )
        return w.end === lastDay ? [group] : [group, gap(w.end, true)]
      })}
    </div>
  )
}

function pointGap(a, b) {
  const v = (a - b) * 100
  return `${v > 0 ? '+' : ''}${v.toFixed(1)} poin`
}
function share(v) { return `${((v || 0) * 100).toFixed(1)}%` }
function achieved(a, b) { return b ? `${((a / b) * 100).toFixed(1)}%` : '—' }

const VOUCHER_METRICS = [
  { key:'claimed', label:'Claimed', format:num, goal:'claimed' },
  { key:'orders', label:'Order', format:num },
  { key:'rate', label:'Redemption', format:share, goal:'rate', isRate:true },
  { key:'gmv', label:'GMV', format:idr, goal:'gmv' },
  { key:'aov', label:'AOV', format:v => idr(Math.round(v || 0)) },
]

function throughLabel(block) {
  if (!block.cut) return 'Belum ada data'
  if (block.gmvCut === block.cut) return `Sampai tanggal ${block.cut}`
  return block.gmvCut ? `Sampai tanggal ${block.cut}, GMV sampai tanggal ${block.gmvCut}` : `Sampai tanggal ${block.cut}, GMV belum masuk`
}

function VoucherPanel({ report, draft, setDraft, onSaveTarget, onCopyInstruction, onMarkChecked }) {
  const total = report.blocks.total
  const cur = total.current
  const prev = total.previous
  const groups = [
    { title:'Total', block:total, withGoal:true },
    { title:'Shopee', block:report.blocks.Shopee },
    { title:'TikTok (estimasi)', block:report.blocks['TikTok Shop'] },
  ]
  const days = report.dailyRows.filter(r => r.current || r.previous)

  return (
    <>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(210px, 1fr))', gap:12 }}>
        <KPI label="Redemption Retention" value={share(cur.rate)} delta={pointGap(cur.rate, prev.rate)} deltaTone={cur.rate >= prev.rate ? 'pos' : 'neg'} sub={`Target ${share(report.goal.rate)}`} mono />
        <KPI label="Claimed" value={num(cur.claimed)} delta={pct(cur.claimed, prev.claimed)} deltaTone={cur.claimed >= prev.claimed ? 'pos' : 'neg'} sub={`Banding ${num(prev.claimed)}`} mono />
        <KPI label="Order" value={num(cur.orders)} delta={pct(cur.orders, prev.orders)} deltaTone={cur.orders >= prev.orders ? 'pos' : 'neg'} sub={`Banding ${num(prev.orders)}`} mono />
        <KPI label="GMV" value={idrShort(cur.gmv)} delta={pct(cur.gmv, prev.gmv)} deltaTone={cur.gmv >= prev.gmv ? 'pos' : 'neg'} sub={total.gmvCut ? `Tanggal 1-${total.gmvCut}, banding ${idr(Math.round(prev.gmv))}` : 'GMV belum masuk'} mono />
      </div>

      {report.estimated && (
        <Notice>Angka TikTok estimasi. Baris yang diinput sesudah jeda dibagi rata ke tanggal yang kosong, jadi total bulannya tetap sama dengan KPI. Perbandingan berhenti di tanggal terakhir yang terisi.</Notice>
      )}
      {report.excludedShopeeDays.length > 0 && (
        <Notice>Shopee tanggal {report.excludedShopeeDays.join(', ')} kosong di salah satu bulan, jadi tanggal itu tidak dihitung di kedua bulan.</Notice>
      )}

      <Card padding={0}>
        <CardHeader title={`Baris Perlu Dicek (${report.checks.length})`}>
          {report.instructions.map(i => (
            <Button key={i.person} variant="secondary" size="sm" onClick={() => onCopyInstruction(i)}>Salin Instruksi {i.person} ({i.count})</Button>
          ))}
        </CardHeader>
        {report.checks.length === 0 ? (
          <div style={{ padding:'14px 16px', fontSize:12.5, color:MP.textMuted }}>Tidak ada baris yang perlu dicek di dua bulan ini.</div>
        ) : (
          <>
            <div style={{ padding:'10px 16px', fontSize:12.5, color:MP.textMuted, borderBottom:'1px solid '+MP.border }}>
              Angka di bawah tetap dihitung apa adanya sampai dibetulkan. CS mengecek ke Seller Center, membetulkan di menu Voucher, lalu mengirim file .mpx. Klik Sudah Dicek kalau angkanya memang benar. Baris itu muncul lagi kalau angkanya berubah.
            </div>
            <div style={{ overflow:'auto', maxHeight:360 }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                <thead style={{ background:'#FAFBFC', position:'sticky', top:0 }}>
                  <tr>
                    {['Tanggal','CS','Tercatat','Yang perlu dicek'].map(h => <th key={h} style={{ ...TH, textAlign:'left' }}>{h}</th>)}
                    <th style={TH} />
                  </tr>
                </thead>
                <tbody>
                  {report.checks.map(c => (
                    <tr key={c.key} style={{ borderBottom:'1px solid '+MP.border, verticalAlign:'top' }}>
                      <td style={{ ...TD, textAlign:'left', fontFamily:MP.sans }}>
                        <div>{c.dateLabel}</div>
                        <div style={{ color:MP.textMuted, fontSize:11.5 }}>{c.platform}</div>
                      </td>
                      <td style={{ ...TD, textAlign:'left', fontFamily:MP.sans }}>{c.person}</td>
                      <td style={{ ...TD, textAlign:'left', fontFamily:MP.sans, color:MP.textMuted }}>
                        <div>Claimed {num(c.claimed)}, order {num(c.orders)}</div>
                        <div>GMV {idr(c.gmv)}</div>
                      </td>
                      <td style={{ ...TD, textAlign:'left', fontFamily:MP.sans, whiteSpace:'normal', minWidth:220 }}>{c.reasons.join(' ')}</td>
                      <td style={TD}><Button variant="secondary" size="sm" onClick={() => onMarkChecked(c)}>Sudah Dicek</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <Card padding={0}>
        <CardHeader title="Perbandingan To Date" />
        <div style={{ overflow:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
            <thead style={{ background:'#FAFBFC' }}>
              <tr>
                <th style={{ ...TH, textAlign:'left' }}>Metrik</th>
                {['LM to date','Bulan ini','Gap','Gap %','Target to date','% Target'].map(h => <th key={h} style={{ ...TH, textAlign:'right' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {groups.map(g => (
                <React.Fragment key={g.title}>
                  <tr style={{ background:'#FAFBFC', borderBottom:'1px solid '+MP.border }}>
                    <td colSpan={7} style={{ ...TD, textAlign:'left', fontFamily:MP.sans, fontWeight:600 }}>
                      {g.title} <span style={{ fontWeight:400, color:MP.textMuted, marginLeft:8 }}>{throughLabel(g.block)}</span>
                    </td>
                  </tr>
                  {VOUCHER_METRICS.map(m => {
                    const a = g.block.current[m.key]
                    const b = g.block.previous[m.key]
                    const goal = g.withGoal && m.goal ? report.goal[m.goal] : null
                    return (
                      <tr key={m.key} style={{ borderBottom:'1px solid '+MP.border }}>
                        <td style={{ ...TD, textAlign:'left', fontFamily:MP.sans }}>{m.label}</td>
                        <td style={TD}>{m.format(b)}</td>
                        <td style={{ ...TD, fontWeight:600 }}>{m.format(a)}</td>
                        <td style={TD}>{m.isRate ? pointGap(a, b) : `${a > b ? '+' : a < b ? '-' : ''}${m.format(Math.abs(a - b))}`}</td>
                        <td style={TD}>{m.isRate ? '—' : pct(a, b)}</td>
                        <td style={TD}>{goal ? m.format(goal) : '—'}</td>
                        <td style={TD}>{goal ? achieved(a, goal) : '—'}</td>
                      </tr>
                    )
                  })}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card padding={0}>
        <CardHeader title="Target Bulan Ini">
          {!report.targetSaved && <Badge tone="neutral">Awal dari KPI</Badge>}
          <Button variant="secondary" size="sm" onClick={onSaveTarget}>Simpan</Button>
        </CardHeader>
        <div style={{ padding:'14px 16px', display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(180px, 1fr))', gap:12 }}>
          {[['ratePct','Target Redemption (%)'],['claimed','Target Claimed sebulan'],['gmv','Target GMV sebulan']].map(([key, label]) => (
            <label key={key} style={{ fontSize:11.5, color:MP.textMuted, display:'flex', flexDirection:'column', gap:6 }}>
              {label}
              <input type="number" value={draft[key]} onChange={e => setDraft(t => ({ ...t, [key]:e.target.value }))} style={{ ...INPUT, fontFamily:MP.mono }} />
            </label>
          ))}
        </div>
      </Card>

      <Card padding={0}>
        <CardHeader title="Analisis per Minggu" />
        <div style={{ overflow:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
            <thead style={{ background:'#FAFBFC' }}>
              <tr>
                <th style={{ ...TH, textAlign:'left' }}>Minggu</th>
                {['Claimed LM','Claimed','Order LM','Order','Redemption LM','Redemption','GMV LM','GMV','Target GMV'].map(h => <th key={h} style={{ ...TH, textAlign:'right' }}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {report.weekResults.map(w => (
                <tr key={w.label} style={{ borderBottom:'1px solid '+MP.border, color: w.hasData ? MP.textPrimary : MP.textSubtle }}>
                  <td style={{ ...TD, textAlign:'left' }}>{w.label}</td>
                  {w.hasData ? (
                    <>
                      <td style={TD}>{num(w.previous.claimed)}</td>
                      <td style={{ ...TD, fontWeight:600 }}>{num(w.current.claimed)}</td>
                      <td style={TD}>{num(w.previous.orders)}</td>
                      <td style={{ ...TD, fontWeight:600 }}>{num(w.current.orders)}</td>
                      <td style={TD}>{share(w.previous.rate)}</td>
                      <td style={{ ...TD, fontWeight:600 }}>{share(w.current.rate)}</td>
                      <td style={TD}>{idr(Math.round(w.previous.gmv))}</td>
                      <td style={{ ...TD, fontWeight:600 }}>{idr(Math.round(w.current.gmv))}</td>
                      <td style={TD}>{idr(Math.round(w.targetGmv))}</td>
                    </>
                  ) : <td colSpan={9} style={{ ...TD, textAlign:'left', fontFamily:MP.sans }}>Belum ada data</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card padding={0}>
        <CardHeader title="Detail Harian" />
        <div style={{ maxHeight:360, overflow:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
            <thead style={{ background:'#FAFBFC', position:'sticky', top:0 }}>
              <tr>
                <th style={{ ...TH, textAlign:'left' }}>Tanggal</th>
                {['Claimed LM','Order LM','GMV LM','Claimed','Order','Redemption','GMV'].map(h => <th key={h} style={{ ...TH, textAlign:'right' }}>{h}</th>)}
                <th style={{ ...TH, textAlign:'left' }}>Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {days.map(r => (
                <tr key={r.day} style={{ borderBottom:'1px solid '+MP.border }}>
                  <td style={{ ...TD, textAlign:'left' }}>{r.day}</td>
                  <td style={{ ...TD, color:MP.textMuted }}>{r.previous ? num(r.previous.claimed) : '—'}</td>
                  <td style={{ ...TD, color:MP.textMuted }}>{r.previous ? num(r.previous.orders) : '—'}</td>
                  <td style={{ ...TD, color:MP.textMuted }}>{r.previous ? idr(Math.round(r.previous.gmv)) : '—'}</td>
                  <td style={{ ...TD, fontWeight:600 }}>{r.current ? num(r.current.claimed) : '—'}</td>
                  <td style={TD}>{r.current ? num(r.current.orders) : '—'}</td>
                  <td style={TD}>{r.current?.claimed ? share(r.current.orders / r.current.claimed) : '—'}</td>
                  <td style={TD}>{r.current ? idr(Math.round(r.current.gmv)) : '—'}</td>
                  <td style={{ ...TD, textAlign:'left', fontFamily:MP.sans, color:MP.textMuted }}>{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  )
}

export default function ReportWeeklyMarketplace({ user, navigate, onLogout }) {
  const [brand, setBrand] = useState('Amura')
  const [month, setMonth] = useState(monthKey(new Date()))
  const [compareMonth, setCompareMonth] = useState(previousMonth(monthKey(new Date())))
  const [lastDay, setLastDay] = useState('')
  const [gmvMode, setGmvMode] = useState('gross')
  const [tab, setTab] = useState('marketplace')
  const [report, setReport] = useState(null)
  const [voucher, setVoucher] = useState(null)
  const [voucherDraft, setVoucherDraft] = useState({ ratePct:'', claimed:'', gmv:'' })
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')
  const [targetDraft, setTargetDraft] = useState({ gmv:'', aov:'' })
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)

  function showToast(msg) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 6000)
  }
  useEffect(() => () => clearTimeout(toastTimer.current), [])

  const params = { brand, month, compareMonth, lastDay, gmvMode }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (tab === 'voucher') {
        const v = await window.electronAPI.report.getVoucherRetention({ brand, month, compareMonth, lastDay })
        setVoucher(v)
        setVoucherDraft({ ratePct: String(Math.round(v.target.rate * 1000) / 10), claimed: String(v.target.claimed || ''), gmv: String(v.target.gmv || '') })
        setLoading(false)
        return
      }
      const [r, s] = await Promise.all([
        window.electronAPI.report.getMarketplaceWeekly(params),
        window.electronAPI.retention.getStatus(),
      ])
      setReport(r)
      setStatus(s)
      setTargetDraft({ gmv: String(r.targetGmv || ''), aov: String(r.targetAov || '') })
    } catch (e) {
      showToast('Gagal memuat report: ' + e.message)
    }
    setLoading(false)
  }, [tab, brand, month, compareMonth, lastDay, gmvMode])

  useEffect(() => { load() }, [load])

  function changeMonth(value) {
    if (!/^\d{4}-\d{2}$/.test(value)) return
    setMonth(value)
    setCompareMonth(previousMonth(value))
    setLastDay('')
  }

  async function importMpRetention() {
    setBusy('import')
    try {
      const res = await window.electronAPI.retention.pickAndImportMpRetention()
      if (res.canceled) return
      if (res.error) { showToast(res.error); return }
      const skipped = res.rejected ? ` ${num(res.rejected)} baris dilewati karena tanggalnya tidak valid.` : ''
      showToast(`Riwayat MP Retention masuk: ${num(res.imported)} baris.${skipped}`)
      await load()
    } catch (e) {
      showToast('Impor gagal: ' + e.message)
    } finally {
      setBusy('')
    }
  }

  async function recalculate() {
    setBusy('recalc')
    const res = await window.electronAPI.retention.recalculate()
    setBusy('')
    showToast(res.error ? 'Hitung ulang gagal: ' + res.error : 'Retention selesai dihitung ulang.')
    await load()
  }

  async function saveTarget() {
    await window.electronAPI.report.saveMarketplaceTarget({ brand, month, gmv: targetDraft.gmv, aov: targetDraft.aov })
    showToast('Target tersimpan.')
    await load()
  }

  async function changeWeekMode(mode, meetingDay) {
    await window.electronAPI.report.saveMarketplaceWeeks({ brand, month, mode, meetingDay })
    await load()
  }

  async function toggleWeek(day) {
    const res = await window.electronAPI.report.toggleMarketplaceWeek({ brand, month, day })
    if (res.limit) showToast('Maksimal 5 minggu, sesuai kolom di sheet. Gabungkan minggu lain dulu.')
    await load()
  }

  async function copyToSheet() {
    try {
      await window.electronAPI.report.copySheetTable({ text: report.pasteText, html: report.pasteHtml })
      showToast('Tersalin. Tempel di sel A1 tab New Marketplaces.')
    } catch (e) {
      showToast('Gagal menyalin: ' + e.message)
    }
  }

  async function copyVoucherToSheet() {
    try {
      await window.electronAPI.report.copySheetTable({ text: voucher.pasteText, html: voucher.pasteHtml })
      showToast('Tersalin. Tempel di sel A1 tab Voucher Retention.')
    } catch (e) {
      showToast('Gagal menyalin: ' + e.message)
    }
  }

  async function copyInstruction(item) {
    try {
      await navigator.clipboard.writeText(item.text)
      showToast(`Instruksi untuk ${item.person} tersalin.`)
    } catch (e) {
      showToast('Gagal menyalin: ' + e.message)
    }
  }

  async function saveVoucherTarget() {
    await window.electronAPI.report.saveVoucherTarget({ brand, month, ...voucherDraft })
    showToast('Target tersimpan.')
    await load()
  }

  async function markVoucherChecked(check) {
    await window.electronAPI.report.markVoucherChecked({ brand, key: check.key, signature: check.signature })
    await load()
  }

  async function exportXlsx() {
    setBusy('export')
    try {
      const res = await window.electronAPI.report.exportMarketplaceWeeklyXlsx({ ...params, fileName: report.fileName })
      if (res.error) showToast('Export gagal: ' + res.error)
      else if (res.saved) showToast('Tersimpan di: ' + res.path)
    } catch (e) {
      showToast('Export gagal: ' + e.message)
    }
    setBusy('')
  }

  const hasLedger = status && status.lines > 0
  const cur = report?.currentTotal
  const prev = report?.previousToDate
  const chartData = report
    ? report.previousRows.map(r => ({
        day: r.day,
        previous: r.gmv,
        current: report.currentRows[r.day - 1]?.gmv ?? null,
      }))
    : []
  const settings = report?.settings
  const meetingValue = settings?.mode === 'meeting' ? String(settings.meetingDay) : settings?.mode

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="report-weekly-marketplace" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar title={tab === 'voucher' ? 'Report Weekly Voucher Retention' : 'Report Weekly Marketplace'} subtitle={loading ? 'Loading…' : (tab === 'voucher' ? (voucher ? `Banding ${voucher.compareMonth}, tanggal yang sama` : '') : (report?.subtitle || ''))} />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            <Toggle value={tab} onChange={setTab} options={[['marketplace','Marketplace'],['voucher','Voucher Retention']]} />
            <select value={brand} onChange={e => { setBrand(e.target.value); setLastDay('') }} style={{ ...INPUT, cursor:'pointer' }}>
              <option value="Amura">Brand: Amura</option>
              <option value="Reglow">Brand: Reglow</option>
            </select>
            <span style={{ fontSize:11.5, color:MP.textMuted }}>Bulan</span>
            <input type="month" value={month} onChange={e => changeMonth(e.target.value)} style={INPUT} />
            <span style={{ fontSize:11.5, color:MP.textMuted }}>Banding</span>
            <input type="month" value={compareMonth} onChange={e => e.target.value && setCompareMonth(e.target.value)} style={INPUT} />
            <span style={{ fontSize:11.5, color:MP.textMuted }}>Data sampai tanggal</span>
            <input type="number" min="1" max="31" value={lastDay === '' ? ((tab === 'voucher' ? voucher?.blocks.total.cut : report?.throughDay) ?? '') : lastDay} onChange={e => setLastDay(e.target.value)} style={{ ...INPUT, width:64 }} />
            {lastDay !== '' && <span onClick={() => setLastDay('')} style={{ fontSize:11.5, color:MP.accent, cursor:'pointer' }}>Otomatis</span>}
            {tab === 'marketplace' && <Toggle value={gmvMode} onChange={setGmvMode} options={[['gross','GMV Gross'],['net','GMV Net']]} />}
            <span style={{ flex:1 }} />
            {loading && <Spinner />}
            {tab === 'voucher' && <Button variant="secondary" size="sm" disabled={!voucher} onClick={copyVoucherToSheet}>Salin ke Spreadsheet</Button>}
            {tab === 'marketplace' && <Button variant="secondary" size="sm" disabled={!report || !hasLedger} onClick={copyToSheet}>Salin ke Spreadsheet</Button>}
            {tab === 'marketplace' && <Button variant="primary" size="sm" icon={busy === 'export' ? <Spinner size={12} /> : Icon.download(13)} disabled={!report || !hasLedger || busy === 'export'} onClick={exportXlsx}>
              {busy === 'export' ? 'Mengekspor…' : 'Export .xlsx'}
            </Button>}
          </div>

          {tab === 'voucher' && voucher && (
            <VoucherPanel report={voucher} draft={voucherDraft} setDraft={setVoucherDraft}
              onSaveTarget={saveVoucherTarget} onCopyInstruction={copyInstruction} onMarkChecked={markVoucherChecked} />
          )}

          {tab === 'marketplace' && status && !hasLedger && (
            <Notice action={<Button variant="primary" size="sm" disabled={busy === 'import'} onClick={importMpRetention}>{busy === 'import' ? 'Mengimpor…' : 'Impor Riwayat MP Retention'}</Button>}>
              Data retention masih kosong. Impor dulu dari mpretention.db supaya riwayat Januari 2026 sampai sekarang ikut terhitung.
            </Notice>
          )}
          {tab === 'marketplace' && status?.recalcError && (
            <Notice tone="error" action={<Button variant="secondary" size="sm" disabled={busy === 'recalc'} onClick={recalculate}>Hitung Ulang</Button>}>
              Hitung retention terakhir gagal: {status.recalcError}
            </Notice>
          )}
          {tab === 'marketplace' && report?.missing?.orders > 0 && hasLedger && (
            <Notice>
              {num(report.missing.orders)} order {brand} di bulan ini belum punya data GMV gross, tanggal {report.missing.days.join(', ')}. Angka tanggal itu bisa kurang. Minta mesin yang mengirim data update aplikasi, lalu export .mpx ulang.
            </Notice>
          )}
          {tab === 'marketplace' && report && !report.targetGmv && (
            <Notice>Target GMV {brand} bulan ini belum diisi, jadi Target Gap dan vs Breakdown belum berarti.</Notice>
          )}

          {tab === 'marketplace' && report && (
            <>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(210px, 1fr))', gap:12 }}>
                <KPI label="GMV Retention" value={idrShort(cur.gmv)} sub={idr(cur.gmv)} delta={pct(cur.gmv, prev.gmv)} deltaTone={cur.gmv >= prev.gmv ? 'pos' : 'neg'} mono />
                <KPI label="Total TX" value={num(cur.tx)} delta={pct(cur.tx, prev.tx)} deltaTone={cur.tx >= prev.tx ? 'pos' : 'neg'} sub={`Banding ${num(prev.tx)}`} mono />
                <KPI label="AOV" value={idr(Math.round(cur.aov))} delta={pct(cur.aov, prev.aov)} deltaTone={cur.aov >= prev.aov ? 'pos' : 'neg'} sub={`Banding ${idr(Math.round(prev.aov))}`} mono />
                <KPI label="Terhadap Breakdown Target" value={signed(report.weekResults.reduce((s, w) => s + w.running - w.target, 0))} sub={`Target bulan ${idr(report.targetGmv)}`} mono />
              </div>

              <Card padding={0}>
                <CardHeader title="Rentang Minggu">
                  <span style={{ fontSize:11.5, color:MP.textMuted }}>Ikut</span>
                  <select value={meetingValue} onChange={e => {
                    const v = e.target.value
                    if (v === 'calendar') changeWeekMode('calendar')
                    else if (v !== 'custom') changeWeekMode('meeting', Number(v))
                  }} style={{ ...INPUT, cursor:'pointer' }}>
                    {[1,2,3,4,5,6].map(d => <option key={d} value={d}>Meeting {DAY_NAMES[d]}</option>)}
                    <option value="calendar">Kalender (1-7, 8-14)</option>
                    {settings.mode === 'custom' && <option value="custom">Diatur manual</option>}
                  </select>
                </CardHeader>
                <div style={{ padding:'14px 16px' }}>
                  <WeekStrip month={month} weeks={settings.weeks} through={report.throughDay} onToggle={toggleWeek} />
                </div>
              </Card>

              <Card padding={0}>
                <CardHeader title="Analisis per Minggu" />
                <div style={{ overflow:'auto' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead style={{ background:'#FAFBFC' }}>
                      <tr>
                        <th style={{ ...TH, textAlign:'left' }}>Minggu</th>
                        {['LM Achievement','Breakdown Target','Running Rate','vs LM','vs Target','% LM','% Target'].map(h => <th key={h} style={{ ...TH, textAlign:'right' }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {report.weekResults.map(w => (
                        <tr key={w.label} style={{ borderBottom:'1px solid '+MP.border, color: w.hasData ? MP.textPrimary : MP.textSubtle }}>
                          <td style={{ ...TD, textAlign:'left' }}>{w.label}</td>
                          {w.hasData ? (
                            <>
                              <td style={TD}>{idr(w.lm)}</td>
                              <td style={TD}>{idr(Math.round(w.target))}</td>
                              <td style={{ ...TD, fontWeight:600 }}>{idr(w.running)}</td>
                              <td style={TD}>{signed(w.running - w.lm)}</td>
                              <td style={TD}>{signed(w.running - w.target)}</td>
                              <td style={TD}>{pct(w.running, w.lm)}</td>
                              <td style={TD}>{pct(w.running, w.target)}</td>
                            </>
                          ) : <td colSpan={7} style={{ ...TD, textAlign:'left', fontFamily:MP.sans }}>Belum ada data</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap:12 }}>
                <Card padding={0}>
                  <CardHeader title="Target Bulan Ini">
                    {!report.targetSaved && <Badge tone="neutral">Belum disimpan</Badge>}
                    <Button variant="secondary" size="sm" onClick={saveTarget}>Simpan</Button>
                  </CardHeader>
                  <div style={{ padding:'14px 16px', display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                    <label style={{ fontSize:11.5, color:MP.textMuted, display:'flex', flexDirection:'column', gap:6 }}>
                      Target GMV
                      <input type="number" value={targetDraft.gmv} onChange={e => setTargetDraft(t => ({ ...t, gmv:e.target.value }))} style={{ ...INPUT, fontFamily:MP.mono }} />
                    </label>
                    <label style={{ fontSize:11.5, color:MP.textMuted, display:'flex', flexDirection:'column', gap:6 }}>
                      Target AOV
                      <input type="number" value={targetDraft.aov} onChange={e => setTargetDraft(t => ({ ...t, aov:e.target.value }))} style={{ ...INPUT, fontFamily:MP.mono }} />
                    </label>
                  </div>
                </Card>

                <Card padding={0}>
                  <CardHeader title="Per Platform" />
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead style={{ background:'#FAFBFC' }}>
                      <tr>
                        <th style={{ ...TH, textAlign:'left' }}>Platform</th>
                        {['TX','Product Sold','GMV'].map(h => <th key={h} style={{ ...TH, textAlign:'right' }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {['Shopee','TikTok Shop'].map(p => {
                        const v = report.platforms[p] || { tx:0, productSold:0, gmv:0 }
                        return (
                          <tr key={p} style={{ borderBottom:'1px solid '+MP.border }}>
                            <td style={{ ...TD, textAlign:'left', fontFamily:MP.sans }}>{p}</td>
                            <td style={TD}>{num(v.tx)}</td>
                            <td style={TD}>{num(v.productSold)}</td>
                            <td style={{ ...TD, fontWeight:600 }}>{idr(v.gmv)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </Card>
              </div>

              <Card padding={0}>
                <CardHeader title="GMV per Tanggal" />
                <div style={{ padding:'12px 16px 4px' }}>
                  <RevenueTrendChart data={chartData} xKey="day" series={[
                    { dataKey:'previous', name:'Pembanding', color:MP.textSubtle },
                    { dataKey:'current', name:'Bulan ini', color:MP.accent },
                  ]} />
                </div>
              </Card>

              <Card padding={0}>
                <CardHeader title="Detail Harian" />
                <div style={{ maxHeight:360, overflow:'auto' }}>
                  <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
                    <thead style={{ background:'#FAFBFC', position:'sticky', top:0 }}>
                      <tr>
                        <th style={{ ...TH, textAlign:'left' }}>Tanggal</th>
                        {['Product Sold','Total TX','GMV','AOV','RPU','GMV Banding'].map(h => <th key={h} style={{ ...TH, textAlign:'right' }}>{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {report.currentRows.map(r => (
                        <tr key={r.day} style={{ borderBottom:'1px solid '+MP.border }}>
                          <td style={{ ...TD, textAlign:'left' }}>{r.day}</td>
                          <td style={TD}>{num(r.productSold)}</td>
                          <td style={TD}>{num(r.tx)}</td>
                          <td style={{ ...TD, fontWeight:600 }}>{idr(r.gmv)}</td>
                          <td style={TD}>{r.aov != null ? idr(Math.round(r.aov)) : '—'}</td>
                          <td style={TD}>{r.rpu != null ? idr(Math.round(r.rpu)) : '—'}</td>
                          <td style={{ ...TD, color:MP.textMuted }}>{idr(report.previousRows[r.day - 1]?.gmv || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}

          {tab === 'marketplace' && status && hasLedger && (
            <Card padding={0}>
              <CardHeader title="Data Retention">
                <Button variant="secondary" size="sm" disabled={busy === 'import'} onClick={importMpRetention}>{busy === 'import' ? 'Mengimpor…' : 'Impor Ulang dari MP Retention'}</Button>
              </CardHeader>
              <div style={{ padding:'12px 16px', fontSize:12.5, color:MP.textMuted, display:'flex', gap:24, flexWrap:'wrap' }}>
                <span>Data {status.minDate?.slice(0, 10)} sampai {status.maxDate?.slice(0, 16)}</span>
                <span>Dihitung ulang {status.recalcAt?.slice(0, 16)}</span>
                <span>Tier 1 Username: {num(status.tiers.tier1)}</span>
                <span>Tier 2 Telepon: {num(status.tiers.tier2)}</span>
                <span>Tier 3 Komposit: {num(status.tiers.tier3)}</span>
                <span>Tidak teridentifikasi: {num(status.tiers.unresolved)}</span>
              </div>
            </Card>
          )}
        </div>
      </div>

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}
