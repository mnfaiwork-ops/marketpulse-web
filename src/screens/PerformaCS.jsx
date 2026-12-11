import React, { useState, useEffect, useCallback, useRef } from 'react'
import { MP, Badge, Button, Card, KPI, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import { HBarChart, CompositionBar, CsScatter, StripThreshold, HourHeatmap } from '../components/ui/CsCharts.jsx'
import { assignCsColors, csColor } from '../utils/csColors.mjs'

const FILTER_OPTIONS = {
  brand:       ['All', 'Amura', 'Reglow'],
  marketplace: ['All', 'Shopee', 'TikTok Shop'],
}

const CP_COLUMNS = [
  { key: 'cp1', label: 'Just Sent', sub: 'H+0' },
  { key: 'cp2', label: '14 Hari',   sub: 'H+14' },
  { key: 'cp3', label: '28 Hari',   sub: 'H+28' },
]

// Local calendar date, never UTC — these bounds are compared against
// date(contacted_at, 'localtime') in db/csPerformance.js, so building them
// from toISOString() would shift the "Hari Ini" preset a day back during the
// WIB early-morning hours (WIB is UTC+7).
function localDateISO(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Week starts Monday — the CS team's reporting week, not the JS default of
// Sunday (getDay() returns 0 for Sunday, which would otherwise make Sunday
// its own one-day "week").
function startOfWeek() {
  const d = new Date()
  const offset = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - offset)
  return localDateISO(d)
}

function startOfMonth() {
  const d = new Date()
  d.setDate(1)
  return localDateISO(d)
}

const PRESETS = [
  { id: 'today', label: 'Hari Ini',   range: () => ({ startDate: localDateISO(), endDate: localDateISO() }) },
  { id: 'week',  label: 'Minggu Ini', range: () => ({ startDate: startOfWeek(),  endDate: localDateISO() }) },
  { id: 'month', label: 'Bulan Ini',  range: () => ({ startDate: startOfMonth(), endDate: localDateISO() }) },
  { id: 'custom', label: 'Custom',    range: null },
]

const inputStyle = {
  padding: '5px 10px',
  borderRadius: 7,
  background: '#fff',
  border: '1px solid ' + MP.border,
  fontSize: 12,
  color: MP.textPrimary,
  outline: 'none',
}

function Toast({ message, onClose }) {
  if (!message) return null
  return (
    <div style={{ position:'fixed', bottom:24, left:'50%', transform:'translateX(-50%)', background:'#1F2937', color:'#F9FAFB', borderRadius:10, padding:'12px 20px', fontSize:13, fontWeight:500, boxShadow:'0 4px 20px rgba(0,0,0,0.25)', zIndex:9999, display:'flex', alignItems:'center', gap:12, whiteSpace:'nowrap' }}>
      {message}
      <button onClick={onClose} style={{ background:'none', border:'none', color:'#9CA3AF', cursor:'pointer', padding:0, fontSize:14, lineHeight:1 }}>×</button>
    </div>
  )
}

const thStyle = { padding:'9px 14px', textAlign:'left', fontSize:11.5, fontWeight:600, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.4, borderBottom:'1px solid '+MP.border, whiteSpace:'nowrap' }
const thNum   = { ...thStyle, textAlign:'right' }
const tdStyle = { padding:'9px 14px', fontSize:12.5, borderBottom:'1px solid '+MP.border }
const tdNum   = { ...tdStyle, textAlign:'right', fontFamily:MP.mono }

function AgentCell({ row }) {
  return (
    <div style={{ display:'flex', alignItems:'center', gap:8 }}>
      <span style={{ fontWeight:500 }}>{row.name}</span>
      <span style={{ fontSize:11, color:MP.textMuted }}>@{row.username}</span>
      {row.role === '(dihapus)' && <Badge tone="neutral">akun dihapus</Badge>}
    </div>
  )
}

// Zero rows are kept visible on purpose: an admin checking team performance
// needs to see the CS who handled nothing just as much as the top performer.
function PerformanceTable({ title, note, columns, rows, totals, loading }) {
  const hasWork = rows.some(r => r.total > 0)
  return (
    <Card padding={0}>
      <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10 }}>
        <span style={{ fontSize:13, fontWeight:600 }}>{title}</span>
        {note && <span style={{ fontSize:11.5, color:MP.textMuted }}>{note}</span>}
        <span style={{ flex:1 }} />
        {loading && <Spinner />}
      </div>

      {!loading && !hasWork ? (
        <div style={{ padding:'28px 16px', textAlign:'center', fontSize:12.5, color:MP.textMuted }}>
          Tidak ada aktivitas CS pada periode & filter ini.
        </div>
      ) : (
        <div style={{ overflowX:'auto' }}>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr>
                <th style={thStyle}>CS</th>
                <th style={thStyle}>Role</th>
                {columns.map(c => (
                  <th key={c.key} style={thNum}>
                    {c.label}
                    {c.sub && <span style={{ display:'block', fontWeight:400, color:MP.textSubtle, letterSpacing:0 }}>{c.sub}</span>}
                  </th>
                ))}
                <th style={thNum}>Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.username} style={{ opacity: row.total === 0 ? 0.55 : 1 }}>
                  <td style={tdStyle}><AgentCell row={row} /></td>
                  <td style={tdStyle}><span style={{ fontSize:11.5, color:MP.textMuted }}>{row.role}</span></td>
                  {columns.map(c => <td key={c.key} style={tdNum}>{c.get(row).toLocaleString('id-ID')}</td>)}
                  <td style={{ ...tdNum, fontWeight:600 }}>{row.total.toLocaleString('id-ID')}</td>
                </tr>
              ))}
              <tr style={{ background:MP.mainBg }}>
                <td style={{ ...tdStyle, fontWeight:600 }}>TOTAL</td>
                <td style={tdStyle} />
                {columns.map(c => <td key={c.key} style={{ ...tdNum, fontWeight:600 }}>{c.getTotal(totals).toLocaleString('id-ID')}</td>)}
                <td style={{ ...tdNum, fontWeight:700 }}>{totals.total.toLocaleString('id-ID')}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

function fmt(n) {
  return n.toLocaleString('id-ID')
}

// "2.513 dari 2.500 · 100,5%", or a plain prompt when no target is set for
// the period. A prorated target says so, since 600 for a week reads very
// differently from 600 for a month.
function targetLine(target, pct) {
  if (!target) return 'Target belum diisi di Target KPI'
  const pctText = pct === null ? '' : ` · ${String(pct).replace('.', ',')}%`
  return `target ${fmt(target.value)}${target.prorated ? ' (proporsional)' : ''}${pctText}`
}

function PctCell({ pct }) {
  if (pct === null || pct === undefined) return <span style={{ color: MP.textSubtle }}>–</span>
  const color = pct >= 100 ? MP.accent : pct >= 80 ? MP.textPrimary : '#B91C1C'
  return <span style={{ color, fontWeight: 600 }}>{String(pct).replace('.', ',')}%</span>
}

function KpiTable({ rows, loading }) {
  const visible = rows.filter(r => r.role !== 'Admin' || r.onboarding + r.followUp > 0)
  return (
    <Card padding={0}>
      <div style={{ padding:'12px 16px', borderBottom:'1px solid '+MP.border, display:'flex', alignItems:'center', gap:10 }}>
        <span style={{ fontSize:13, fontWeight:600 }}>KPI per CS</span>
        <span style={{ fontSize:11.5, color:MP.textMuted }}>Angka yang diisi ke tracker. Rinciannya ada di tabel bawah.</span>
        <span style={{ flex:1 }} />
        {loading && <Spinner />}
      </div>
      <div style={{ overflowX:'auto' }}>
        <table style={{ width:'100%', borderCollapse:'collapse' }}>
          <thead>
            <tr>
              <th style={thStyle}>CS</th>
              <th style={thNum}>Onboarding</th>
              <th style={thNum}>Target</th>
              <th style={thNum}>Capaian</th>
              <th style={thNum}>Follow Up</th>
              <th style={thNum}>Target</th>
              <th style={thNum}>Capaian</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(r => (
              <tr key={r.username}>
                <td style={tdStyle}><AgentCell row={r} /></td>
                <td style={{ ...tdNum, fontWeight:600 }}>{fmt(r.onboarding)}</td>
                <td style={tdNum}>{r.onboardingTarget ? fmt(r.onboardingTarget.value) : '–'}</td>
                <td style={tdNum}><PctCell pct={r.onboardingPct} /></td>
                <td style={{ ...tdNum, fontWeight:600 }}>{fmt(r.followUp)}</td>
                <td style={tdNum}>{r.followUpTarget ? fmt(r.followUpTarget.value) : '–'}</td>
                <td style={tdNum}><PctCell pct={r.followUpPct} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

const EMPTY = {
  kpi:              { rows: [], totals: { onboarding:0, followUp:0, rebuilt:0 } },
  onboarding:       { rows: [], totals: { cp1:0, cp2:0, cp3:0, total:0 } },
  followUpExisting: { rows: [], totals: { cp1:0, cp2:0, cp3:0, total:0 } },
  followUp:         { statuses: [], rows: [], totals: { byStatus:{}, total:0 } },
}

// An operator gets the same screen as their manager, holding one row: their
// own. getCsSelfSummary returns a single person's figures rather than every
// agent's, so a CS's machine never receives their colleagues' numbers at all —
// the filtering happens in the query, not in the browser.
function selfSummaryAsTableData(summary, user) {
  const identity = { username: user.username, name: user.name || user.username, role: user.role || '—' }
  const checkpoints = (section) => ({
    rows: [{ ...identity, ...section }],
    totals: { cp1: section.cp1, cp2: section.cp2, cp3: section.cp3, total: section.total },
  })
  const statuses = summary.statuses || []
  const byStatus = {}
  for (const st of statuses) byStatus[st] = summary.followUp.byStatus[st] || 0
  const kpiRow = summary.kpi || { ...identity, onboarding: 0, followUp: 0, rebuilt: 0 }
  return {
    kpi: {
      rows: [{ ...kpiRow, ...identity }],
      totals: { onboarding: kpiRow.onboarding, followUp: kpiRow.followUp, rebuilt: kpiRow.rebuilt },
    },
    onboarding: checkpoints(summary.onboarding),
    followUpExisting: checkpoints(summary.followUpExisting),
    followUp: {
      statuses,
      rows: [{ ...identity, byStatus, total: summary.followUp.total }],
      totals: { byStatus, total: summary.followUp.total },
    },
  }
}

export default function PerformaCS({ user, navigate, onLogout }) {
  const isAdmin = user?.role === 'Admin'
  const [filters, setFilters] = useState({ brand: '', marketplace: '' })
  const [preset, setPreset] = useState('week')
  const [range, setRange] = useState(() => PRESETS[1].range())
  const [data, setData] = useState(EMPTY)
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const [importLog, setImportLog] = useState([])
  const [analytics, setAnalytics] = useState({ outcome: { statuses: [], rows: [] }, integrity: [], hourly: [] })
  const [attributableFrom, setAttributableFrom] = useState(null)

  const load = useCallback(async () => {
    if (range.startDate > range.endDate) {
      setError('Tanggal mulai tidak boleh lebih dari tanggal akhir.')
      setData(EMPTY)
      return
    }
    setError('')
    setLoading(true)
    try {
      const query = {
        startDate: range.startDate,
        endDate: range.endDate,
        brand: filters.brand || 'All',
        marketplace: filters.marketplace || 'All',
      }
      if (isAdmin) {
        setData(await window.electronAPI.report.getCsPerformance(query))
      } else {
        const summary = await window.electronAPI.report.getCsSelfSummary({ ...query, username: user.username })
        setData(selfSummaryAsTableData(summary, user))
      }
    } catch (e) {
      console.error(e)
      setError('Gagal memuat data: ' + e.message)
      setData(EMPTY)
    }
    setLoading(false)
  }, [range.startDate, range.endDate, filters.brand, filters.marketplace, isAdmin, user])

  useEffect(() => { load() }, [load])

  // Provenance, not decoration: without it an empty table is ambiguous
  // between "this CS did nothing" and "this CS's machine was never imported".
  useEffect(() => {
    window.electronAPI.csData.getImportLog().then(setImportLog).catch(() => setImportLog([]))
  }, [])

  useEffect(() => {
    const params = { ...range, brand: filters.brand || 'All', marketplace: filters.marketplace || 'All' }
    let cancelled = false
    Promise.all([
      window.electronAPI.csAnalytics.outcomeMix(params),
      window.electronAPI.csAnalytics.integrity(params),
      window.electronAPI.csAnalytics.hourly(params),
    ]).then(([outcome, integrity, hourly]) => {
      if (!cancelled) setAnalytics({ outcome, integrity, hourly })
    })
    return () => { cancelled = true }
  }, [range.startDate, range.endDate, filters.brand, filters.marketplace])

  // Fetched once: the earliest attributable date does not change with the
  // filters above, only with what data has since been imported.
  useEffect(() => {
    window.electronAPI.csAnalytics.attributableFrom().then(setAttributableFrom).catch(() => setAttributableFrom(null))
  }, [])

  useEffect(() => () => clearTimeout(toastTimer.current), [])

  function showToast(msg) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(msg)
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }

  function applyPreset(id) {
    setPreset(id)
    const found = PRESETS.find(p => p.id === id)
    if (found && found.range) setRange(found.range())
  }

  // Editing either date box means the range no longer matches whichever
  // preset is highlighted, so the selection follows the edit to 'Custom'.
  function setDate(key, value) {
    setPreset('custom')
    setRange(r => ({ ...r, [key]: value }))
  }

  async function handleExport() {
    setExporting(true)
    try {
      const result = await window.electronAPI.report.exportCsPerformanceXlsx({
        startDate: range.startDate,
        endDate: range.endDate,
        brand: filters.brand || 'All',
        marketplace: filters.marketplace || 'All',
      })
      if (result.canceled) {
        // user dismissed the save dialog — no toast
      } else if (result.error) {
        showToast('Export gagal: ' + result.error)
      } else if (result.saved) {
        showToast('Export berhasil disimpan di: ' + result.path)
      }
    } catch (e) {
      showToast('Export gagal: ' + e.message)
    }
    setExporting(false)
  }

  const onboardingColumns = CP_COLUMNS.map(c => ({
    ...c,
    get: row => row[c.key],
    getTotal: totals => totals[c.key],
  }))

  const followUpExistingColumns = CP_COLUMNS.map(c => ({
    ...c,
    get: row => row[c.key],
    getTotal: totals => totals[c.key],
  }))

  const followUpColumns = data.followUp.statuses.map(s => ({
    key: s,
    label: s,
    get: row => row.byStatus[s] || 0,
    getTotal: totals => totals.byStatus[s] || 0,
  }))

  const withWork = rows => rows.filter(r => r.total > 0)
  const activeUsernames = new Set(
    [...withWork(data.onboarding.rows), ...withWork(data.followUpExisting.rows), ...withWork(data.followUp.rows)]
      .map(r => r.username)
  )

  // The roster, not the filtered subset: colour follows the operator, so a
  // filter that hides someone must not repaint everyone else. data.onboarding.rows
  // comes from buildAgentIndex in db/csPerformance.js, which is built from
  // every row in `users` — it always holds every operator, with zeros for
  // whoever did nothing, regardless of the brand/marketplace filter above.
  const roster = data ? data.onboarding.rows.map(r => r.username) : []
  const colors = assignCsColors(roster)
  const nameOf = {}
  if (data) for (const r of data.onboarding.rows) nameOf[r.username] = r.name || r.username

  const volumeData = (data ? data.onboarding.rows : [])
    .filter(r => r.total > 0)
    .map(r => ({ label: r.name || r.username, value: r.total, color: csColor(colors, r.username) }))

  const CP_COLORS = { cp1: '#C7E7DD', cp2: '#5FB69B', cp3: MP.accent }
  const checkpointData = (data ? data.onboarding.rows : [])
    .filter(r => r.total > 0)
    .map(r => ({
      label: r.name || r.username,
      segments: [
        { key: 'Checkpoint 1', value: r.cp1, color: CP_COLORS.cp1 },
        { key: 'Checkpoint 2', value: r.cp2, color: CP_COLORS.cp2 },
        { key: 'Checkpoint 3', value: r.cp3, color: CP_COLORS.cp3 },
      ],
    }))

  const OUTCOME_COLORS = {
    'Berhasil Reorder':   MP.accent,
    'Sudah Respon':       '#1D4ED8',
    'Pesan Telah Dikirim': '#9CA3AF',
    'Tidak Respon':       '#D1D5DB',
    'Tidak Tertarik':     '#C2410C',
  }
  const outcomeData = analytics.outcome.rows
    .filter(r => r.total > 0)
    .map(r => ({
      label: nameOf[r.agent] || r.agent,
      segments: analytics.outcome.statuses.map(s => ({
        key: s, value: r.byStatus[s] || 0, color: OUTCOME_COLORS[s] || '#9CA3AF',
      })),
    }))

  const scatterPoints = analytics.outcome.rows
    .filter(r => r.total > 0 && r.reorderRate !== null)
    .map(r => ({
      label: nameOf[r.agent] || r.agent,
      x: r.total,
      y: r.reorderRate,
      color: csColor(colors, r.agent),
    }))

  const integrityData = analytics.integrity.map(r => ({
    label: nameOf[r.agent] || r.agent,
    value: r.contactsPerCustomer,
    color: csColor(colors, r.agent),
  }))

  const showAttributionNote = attributableFrom && range.startDate < attributableFrom

  return (
    <div style={{ width:'100%', height:'100dvh', display:'flex', background:MP.mainBg, fontFamily:MP.sans, color:MP.textPrimary }}>
      <Sidebar active="performa-cs" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex:1, display:'flex', flexDirection:'column', minWidth:0, overflow:'hidden' }}>
        <Topbar
          title={isAdmin ? 'Performa CS' : 'Performa Saya'}
          subtitle={loading ? 'Loading…' : `${range.startDate} → ${range.endDate}`}
          right={
            /* The export writes every operator's rows, so it stays with the
               people who are allowed to see every operator's rows. A CS hands
               their own figures over through Kirim ke Manager instead. */
            isAdmin ? (
              <Button variant="secondary" size="sm" onClick={handleExport} disabled={exporting || loading}>
                {exporting ? 'Menyimpan…' : 'Export .xlsx'}
              </Button>
            ) : null
          }
        />

        <div style={{ flex:1, overflow:'auto', padding:'var(--mp-page-pad)', display:'flex', flexDirection:'column', gap:16 }}>
          {/* Filter bar */}
          <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            <span style={{ fontSize:11.5, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.5, fontWeight:600, marginRight:4 }}>Periode</span>
            <div style={{ display:'inline-flex', border:'1px solid '+MP.border, borderRadius:7, overflow:'hidden' }}>
              {PRESETS.map(p => (
                <span key={p.id} onClick={() => applyPreset(p.id)}
                  style={{ padding:'5px 10px', fontSize:12, cursor:'pointer', background:preset===p.id?MP.accent:'#fff', color:preset===p.id?'#fff':MP.textPrimary, fontWeight:preset===p.id?500:400 }}>
                  {p.label}
                </span>
              ))}
            </div>
            <input type="date" value={range.startDate} onChange={e => setDate('startDate', e.target.value)} style={inputStyle} />
            <span style={{ fontSize:12, color:MP.textMuted }}>→</span>
            <input type="date" value={range.endDate} onChange={e => setDate('endDate', e.target.value)} style={inputStyle} />

            {[
              { key:'brand', label:'Brand', options:FILTER_OPTIONS.brand, value: filters.brand || 'All' },
              { key:'marketplace', label:'Marketplace', options:FILTER_OPTIONS.marketplace, value: filters.marketplace || 'All' },
            ].map(({ key, label, options, value }) => (
              <select key={key} value={value}
                onChange={e => setFilters(f => ({ ...f, [key]: e.target.value === 'All' ? '' : e.target.value }))}
                style={{ ...inputStyle, cursor:'pointer' }}>
                <option value="All">{label}: All</option>
                {options.filter(o => o !== 'All').map(o => <option key={o} value={o}>{label}: {o}</option>)}
              </select>
            ))}
            <span style={{ flex:1 }} />
            {loading && <Spinner />}
          </div>

          {error && (
            <div style={{ padding:'10px 14px', borderRadius:8, background:'#FEF2F2', border:'1px solid #FECACA', color:'#B91C1C', fontSize:12.5 }}>
              {error}
            </div>
          )}

          {importLog.length === 0 ? (
            <div style={{ padding:'9px 12px', borderRadius:7, background:'#FFFBEB', border:'1px solid #FDE68A', fontSize:12, color:'#92400E' }}>
              Belum ada data CS yang di-import ke mesin ini. Angka di bawah hanya mencakup pekerjaan
              yang dilakukan di mesin ini sendiri — CS yang kerja di laptop lain akan tampil 0.
              Import lewat Admin → Data CS.
            </div>
          ) : (
            <div style={{ padding:'9px 12px', borderRadius:7, background:MP.accentSoftBg, border:'1px solid '+MP.border, fontSize:12, color:MP.textPrimary }}>
              Data CS terakhir masuk:{' '}
              {Object.entries(
                importLog.reduce((acc, r) => {
                  if (!acc[r.source_label] || r.imported_at > acc[r.source_label]) acc[r.source_label] = r.imported_at
                  return acc
                }, {})
              ).map(([label, at]) => `${label} — ${at}`).join(' · ')}
            </div>
          )}

          {/* KPIs */}
          {(() => {
            const own = !isAdmin ? data.kpi.rows[0] : null
            const prorated = data.kpi.rows.some(r => r.onboardingTarget?.prorated || r.followUpTarget?.prorated)
            return (
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap:12 }}>
                <KPI label="Onboarding" value={fmt(data.kpi.totals.onboarding)} mono
                  sub={own ? targetLine(own.onboardingTarget, own.onboardingPct) : 'Checkpoint di Onboarding New'} />
                <KPI label="Follow Up" value={fmt(data.kpi.totals.followUp)} mono
                  sub={own ? targetLine(own.followUpTarget, own.followUpPct) : 'Checkpoint di Follow Up Existing + To do'} />
                {isAdmin
                  ? <KPI label="CS Aktif" value={fmt(activeUsernames.size)} sub={`dari ${data.onboarding.rows.length} user`} mono />
                  : <KPI label="To do" value={fmt(data.followUp.totals.total)} sub="Semua follow up dari To do. KPI dihitung di tabel checkpoint" mono />}
                {(data.kpi.totals.rebuilt > 0 || prorated) && (
                  <div style={{ gridColumn:'1 / -1', fontSize:11.5, color:MP.textMuted, lineHeight:1.6 }}>
                    {data.kpi.totals.rebuilt > 0 && (
                      <>
                        {fmt(data.kpi.totals.rebuilt)} kontak di periode ini dibangun ulang dari status terakhir checkpoint
                        dan To do, karena catatan kontak aslinya tidak ada: kontak sebelum 14 Sep 2026, atau file CS dari
                        versi aplikasi lama.{' '}
                      </>
                    )}
                    {prorated && 'Periode bukan sebulan penuh, jadi target dihitung proporsional jumlah hari.'}
                  </div>
                )}
              </div>
            )
          })()}

          {isAdmin && <KpiTable rows={data.kpi.rows} loading={loading} />}

          {isAdmin && data && (
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap:16 }}>
              <Card padding={16}>
                <ChartHead title="Kontak per CS" sub="Onboarding New, checkpoint diselesaikan" />
                <HBarChart data={volumeData} valueFormatter={(v) => v.toLocaleString('id-ID')} height={180} />
              </Card>

              <Card padding={16}>
                <ChartHead title="Komposisi checkpoint" sub="Checkpoint 3 adalah kontak terakhir sebelum pelanggan lepas" />
                <CompositionBar data={checkpointData} height={180} />
                <Legend items={[['Checkpoint 1', CP_COLORS.cp1], ['Checkpoint 2', CP_COLORS.cp2], ['Checkpoint 3', CP_COLORS.cp3]]} />
              </Card>

              <Card padding={16}>
                <ChartHead title="Outcome follow up" sub="Proporsi hasil, bukan jumlah kontak" />
                <CompositionBar data={outcomeData} height={180} />
                <Legend items={analytics.outcome.statuses.map(s => [s, OUTCOME_COLORS[s] || '#9CA3AF'])} />
              </Card>

              <Card padding={16}>
                <ChartHead title="Volume vs konversi" sub="Banyak kontak tidak selalu berarti banyak hasil" />
                <CsScatter
                  points={scatterPoints}
                  xLabel="Kontak"
                  yLabel="Berhasil Reorder (%)"
                  xFormatter={(v) => v.toLocaleString('id-ID')}
                  yFormatter={(v) => `${v}%`}
                  height={240}
                />
              </Card>

              <Card padding={16} style={{ gridColumn:'1 / -1' }}>
                <ChartHead title="Kontak per pelanggan" sub="Batas sehat 1,0–1,2. Di atas itu, satu pelanggan dihubungi berulang kali dalam periode yang sama." />
                <StripThreshold
                  data={integrityData}
                  threshold={1.2}
                  thresholdLabel="batas sehat 1,2"
                  valueFormatter={(v) => String(v).replace('.', ',')}
                  height={150}
                />
              </Card>

              <Card padding={16} style={{ gridColumn:'1 / -1' }}>
                <ChartHead title="Ritme kerja" sub="Kontak per jam, waktu lokal. Angka yang tersebar sepanjang jam kerja terbaca berbeda dari yang menumpuk di satu jam." />
                <HourHeatmap rows={analytics.hourly} nameOf={nameOf} />
              </Card>
            </div>
          )}

          {isAdmin && showAttributionNote && (
            <div style={{ fontSize:11.5, color:MP.textMuted, lineHeight:1.6 }}>
              Grafik di atas hanya membaca kontak yang tercatat langsung, yang tersedia sejak {attributableFrom}.
              Angka KPI tetap mencakup periode sebelumnya.
            </div>
          )}

          <PerformanceTable
            title="Onboarding New — per Checkpoint"
            note="Customer baru. Tiap checkpoint dihitung sekali per journey. Skip otomatis tidak dihitung."
            columns={onboardingColumns}
            rows={data.onboarding.rows}
            totals={data.onboarding.totals}
            loading={loading}
          />

          <PerformanceTable
            title="Follow Up Existing — per Checkpoint"
            note="Customer existing. Masuk ke KPI Follow Up."
            columns={followUpExistingColumns}
            rows={data.followUpExisting.rows}
            totals={data.followUpExisting.totals}
            loading={loading}
          />

          <PerformanceTable
            title="To do — per Status"
            note="Semua follow up dari layar To do, satu customer sekali per bulan. Kontak yang menutup checkpoint tetap dihitung KPI-nya di tabel checkpoint."
            columns={followUpColumns}
            rows={data.followUp.rows}
            totals={data.followUp.totals}
            loading={loading}
          />

          <div style={{ fontSize:11.5, color:MP.textMuted, lineHeight:1.6, paddingBottom:8 }}>
            <strong style={{ color:MP.textPrimary }}>Cara angka ini dihitung:</strong> Onboarding adalah checkpoint
            CP1, CP2 dan CP3 di Onboarding New. Follow Up adalah checkpoint di Follow Up Existing ditambah kontak
            To do yang tidak menutup checkpoint. Checkpoint yang ditandai ulang tetap dihitung sekali, pada kontak
            pertamanya. Kontak To do yang otomatis menutup checkpoint masuk KPI sebagai checkpoint itu. Tabel To do
            menampilkan semua follow up dari layar To do sebagai jumlah kerja, tanpa menambah KPI.
          </div>
        </div>
      </div>

      <Toast message={toast} onClose={() => setToast(null)} />
    </div>
  )
}

function ChartHead({ title, sub }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 600, color: MP.textPrimary }}>{title}</div>
      {sub && <div style={{ fontSize: 11.5, color: MP.textMuted, marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

// Identity is never colour alone: the key sits beside a text label, and the
// label wears ink rather than the series colour.
function Legend({ items }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
      {items.map(([label, color]) => (
        <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: MP.textMuted }}>
          <span style={{ width: 9, height: 9, borderRadius: 2, background: color }} />
          {label}
        </span>
      ))}
    </div>
  )
}
