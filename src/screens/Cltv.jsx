import React, { useState, useEffect, useRef, useMemo } from 'react'
import { MP, Icon, Badge, BrandBadge, Button, Card, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import CltvTrendChart from '../components/ui/CltvTrendChart.jsx'
import CreateTodoDialog from '../components/ui/CreateTodoDialog.jsx'
import { cltvRupiah, cltvPct, cltvMonthLabel, CLTV_STATUS_LABEL } from '../utils/cltvFormat.js'
import { summarizeTrend, poolMonths, decomposeCltvChange, simulateCltv, rankQualityGroups, MIN_GROUP_N } from '../utils/cltvMath.mjs'
import { UPSIDE_LISTS, UPSIDE_KINDS } from '../utils/cltvUpside.mjs'

const api = window.electronAPI.cltv
const TABS = ['Ringkasan', 'Pola Beli', 'Kualitas Customer', 'Berpotensi']

function Toast({ message, tone = 'info', onClose }) {
  if (!message) return null
  const color = tone === 'error' ? '#FEE2E2' : tone === 'success' ? MP.accentSoftBg : '#1F2937'
  const fg = tone === 'error' ? '#991B1B' : tone === 'success' ? MP.accent : '#F9FAFB'
  return (
    <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: color, color: fg,
      borderRadius: 10, padding: '12px 20px', fontSize: 13, fontWeight: 500, boxShadow: '0 4px 20px rgba(0,0,0,0.25)',
      zIndex: 9999, display: 'flex', alignItems: 'center', gap: 12, maxWidth: 520 }}>
      {message}
      <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, fontSize: 15, lineHeight: 1 }}>×</button>
    </div>
  )
}

function StatCard({ label, value, hint }) {
  return (
    <Card padding={16} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: 0.5, textTransform: 'uppercase', color: MP.textMuted }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: MP.textPrimary, letterSpacing: -0.3 }}>{value}</div>
      {hint && <div style={{ fontSize: 11, color: MP.textMuted, lineHeight: 1.4 }}>{hint}</div>}
    </Card>
  )
}

export default function Cltv({ user, navigate, onLogout, onApplyToFollowUp }) {
  const [tab, setTab] = useState('Ringkasan')
  const [trend, setTrend] = useState(null)
  const [refreshedAt, setRefreshedAt] = useState(null)
  const [earliest, setEarliest] = useState(null)
  const [hasData, setHasData] = useState(true)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)

  function showToast(message, tone = 'info') {
    clearTimeout(toastTimer.current)
    setToast({ message, tone })
    toastTimer.current = setTimeout(() => setToast(null), 5000)
  }

  function load() {
    setError(null)
    // Pastikan tabel turunan mutakhir sebelum dibaca. Murah saat sudah segar;
    // menghitung ulang saat order berubah atau tanggal berganti.
    api.ensureFresh()
      .then(() => Promise.all([api.getCohortTrend(), api.getEarliestCohortMonth(), api.getRefreshedAt(), api.hasData()]))
      .then(([t, e, r, h]) => { setTrend(t); setEarliest(e); setRefreshedAt(r); setHasData(h) })
      .catch(err => setError(err.message || String(err)))
  }

  useEffect(() => { load() }, [])

  async function handleRefresh() {
    setRefreshing(true)
    try {
      await api.refresh()
      load()
      showToast('CLTV dihitung ulang.', 'success')
    } catch (e) {
      showToast('Gagal menghitung ulang: ' + (e.message || e), 'error')
    }
    setRefreshing(false)
  }

  const summary = useMemo(() => (trend ? summarizeTrend(trend) : null), [trend])
  const recentMature = useMemo(() => (trend ?? []).filter(r => r.cltv_12m != null).slice(-3), [trend])
  const baseMature = useMemo(() => (trend ?? []).filter(r => r.cltv_12m != null).slice(-6, -3), [trend])

  return (
    <div style={{ width:'100%', height:'100dvh', display: 'flex', background: MP.mainBg, fontFamily: MP.sans, color: MP.textPrimary }}>
      <Sidebar active="cltv" navigate={navigate} user={user} onLogout={onLogout} />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
        <Topbar title="CLTV" subtitle="Nilai pelanggan seumur hidup, per bulan order pertama"
          right={
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: 11, color: MP.textMuted }}>
                {refreshedAt ? `dihitung ${new Date(refreshedAt).toLocaleString('id-ID')}` : ''}
              </span>
              <Button variant="secondary" size="sm" disabled={refreshing}
                icon={refreshing ? <Spinner size={12} /> : Icon.refresh(13)} onClick={handleRefresh}>
                {refreshing ? 'Menghitung…' : 'Hitung ulang'}
              </Button>
            </div>
          } />

        <div style={{ flex: 1, overflow: 'auto', padding: 'var(--mp-page-pad)', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {error && <Card padding={18}><div style={{ fontSize: 13, color: '#B91C1C' }}>Gagal memuat CLTV: {error}</div></Card>}

          {!error && trend === null && (
            <Card padding={24} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Spinner /> <span style={{ fontSize: 13, color: MP.textMuted }}>Memuat…</span>
            </Card>
          )}

          {!error && trend !== null && (!hasData || trend.length === 0) && (
            <Card padding={24}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>
                {refreshing ? 'CLTV sedang dihitung…' : 'Belum ada data CLTV'}
              </div>
              <div style={{ fontSize: 12.5, color: MP.textMuted }}>
                CLTV dihitung dari order yang sudah diimpor. Klik "Hitung ulang" di kanan atas.
              </div>
            </Card>
          )}

          {!error && trend !== null && trend.length > 0 && (
            <>
              <div style={{ display: 'flex', gap: 6 }}>
                {TABS.map(t => (
                  <button key={t} onClick={() => setTab(t)} style={{
                    padding: '8px 14px', borderRadius: 9, border: '1px solid ' + MP.border, cursor: 'pointer',
                    fontFamily: 'inherit', fontSize: 13, fontWeight: 600,
                    background: tab === t ? MP.accent : MP.surface, color: tab === t ? '#fff' : MP.textPrimary,
                  }}>{t}</button>
                ))}
              </div>

              {tab === 'Ringkasan' && <Ringkasan trend={trend} summary={summary} recent={recentMature} base={baseMature} />}
              {tab === 'Pola Beli' && <PolaBeli recent={recentMature} />}
              {tab === 'Kualitas Customer' && <Kualitas />}
              {tab === 'Berpotensi' && <Berpotensi showToast={showToast} user={user} onOpenTodo={seg => { onApplyToFollowUp?.(seg); navigate('followup', { tab: 'followup' }) }} />}
            </>
          )}
        </div>
      </div>

      <Toast message={toast?.message} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  )
}

// ── Ringkasan ────────────────────────────────────────────────────────────────
function Ringkasan({ trend, summary, recent, base }) {
  const [statuses, setStatuses] = useState([])
  const [conc, setConc] = useState(null)
  const [sim, setSim] = useState(null)
  const [repeatPts, setRepeatPts] = useState(5)
  const [gapDays, setGapDays] = useState(0)

  useEffect(() => {
    Promise.all([
      api.getStatusCounts(),
      api.getConcentration(),
      recent.length > 0 ? api.getSimulatorInputs(recent[0].month, recent[recent.length - 1].month) : Promise.resolve(null),
    ]).then(([s, c, si]) => { setStatuses(s); setConc(c); setSim(si) }).catch(() => {})
  }, [JSON.stringify(recent.map(r => r.month))])

  const latest = summary.latest12m
  const delta = latest && summary.prev12mAvg != null ? latest.cltv - summary.prev12mAvg : null
  const pooledRecent = poolMonths(recent)
  const pooledBase = poolMonths(base)
  const decomp = pooledRecent && pooledBase ? decomposeCltvChange(pooledBase, pooledRecent) : null
  const simResult = sim ? simulateCltv(sim, { repeatPts, gapDaysShorter: gapDays }) : null
  const totalCustomers = statuses.reduce((s, r) => s + r.n, 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 12 }}>
        <StatCard label="CLTV 12 bulan" value={latest ? cltvRupiah(latest.cltv) : 'Belum matang'}
          hint={latest ? `Cohort ${cltvMonthLabel(latest.month)}${delta != null ? ` · ${delta >= 0 ? '+' : '−'}${cltvRupiah(Math.abs(delta))} vs rata-rata 3 bulan sebelumnya` : ''}` : 'Belum ada cohort yang genap 12 bulan'} />
        <StatCard label="Beli lagi dalam 3 bulan" value={cltvPct(summary.latestRepeat3m?.rate)} hint={summary.latestRepeat3m ? `Cohort ${cltvMonthLabel(summary.latestRepeat3m.month)}` : undefined} />
        <StatCard label="Pembelian per customer (12 bln)" value={latest ? latest.freq.toFixed(2).replace('.', ',') + '×' : '—'} />
        <StatCard label="Nilai per pembelian" value={latest ? cltvRupiah(latest.aov) : '—'} hint="Order < 7 hari dari order sebelumnya digabung ke pembelian yang sama" />
      </div>

      <Card padding={16}>
        <h3 style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>CLTV per bulan order pertama</h3>
        <CltvTrendChart rows={trend.slice(-24)} />
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 12 }}>
        <Card padding={16}>
          <h3 style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Kenapa CLTV 12 bulan berubah</h3>
          {decomp && pooledRecent && pooledBase ? (
            <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div>3 cohort terakhir ({recent.map(r => r.month).join(', ')}) vs 3 sebelumnya: <b>{decomp.total >= 0 ? '+' : '−'}{cltvRupiah(Math.abs(decomp.total))}</b></div>
              <div>• Dari frekuensi beli ({pooledBase.freq.toFixed(2)}× → {pooledRecent.freq.toFixed(2)}×): <b>{decomp.fromFrequency >= 0 ? '+' : '−'}{cltvRupiah(Math.abs(decomp.fromFrequency))}</b></div>
              <div>• Dari nilai per pembelian ({cltvRupiah(pooledBase.aov)} → {cltvRupiah(pooledRecent.aov)}): <b>{decomp.fromAov >= 0 ? '+' : '−'}{cltvRupiah(Math.abs(decomp.fromAov))}</b></div>
            </div>
          ) : <div style={{ fontSize: 12, color: MP.textMuted }}>Butuh minimal 6 cohort bulan yang genap 12 bulan.</div>}
        </Card>

        <Card padding={16}>
          <h3 style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Simulasi (perkiraan)</h3>
          {sim && simResult ? (
            <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label>Peluang beli lagi +{repeatPts} poin (sekarang {cltvPct(sim.p2)})
                <input type="range" min={0} max={20} value={repeatPts} onChange={e => setRepeatPts(Number(e.target.value))} style={{ width: '100%' }} />
              </label>
              <label>Jarak antar order {gapDays} hari lebih cepat (sekarang ±{Math.round(sim.gapDays)} hari)
                <input type="range" min={0} max={Math.max(0, Math.round(sim.gapDays) - 7)} value={gapDays} onChange={e => setGapDays(Number(e.target.value))} style={{ width: '100%' }} />
              </label>
              <div>CLTV 12 bulan: {cltvRupiah(simResult.baseline)} → <b>{cltvRupiah(simResult.projected)}</b> ({simResult.delta >= 0 ? '+' : '−'}{cltvRupiah(Math.abs(simResult.delta))} per customer)</div>
              <div style={{ fontSize: 11, color: MP.textMuted }}>Dari {sim.n.toLocaleString('id-ID')} customer di 3 cohort terakhir yang genap 12 bulan.</div>
            </div>
          ) : <div style={{ fontSize: 12, color: MP.textMuted }}>Belum ada cohort yang genap 12 bulan.</div>}
        </Card>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 12 }}>
        <Card padding={16}>
          <h3 style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Status customer hari ini</h3>
          {['baru', 'aktif', 'telat', 'berhenti'].map(s => {
            const n = statuses.find(r => r.status === s)?.n ?? 0
            return (
              <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 4 }}>
                <span style={{ width: 140 }}>{CLTV_STATUS_LABEL[s]}</span>
                <div style={{ flex: 1, background: MP.mainBg, borderRadius: 3, height: 10 }}>
                  <div style={{ width: `${totalCustomers ? (n / totalCustomers) * 100 : 0}%`, height: '100%', borderRadius: 3, background: MP.accent }} />
                </div>
                <span style={{ width: 100, textAlign: 'right' }}>{n.toLocaleString('id-ID')} {cltvPct(totalCustomers ? n / totalCustomers : null)}</span>
              </div>
            )
          })}
        </Card>
        <Card padding={16}>
          <h3 style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Sebaran nilai (CLTV sampai hari ini)</h3>
          {conc ? (
            <div style={{ fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div>10% customer teratas memegang <b>{cltvPct(conc.top10)}</b> nilai</div>
              <div>20% customer teratas memegang <b>{cltvPct(conc.top20)}</b> nilai</div>
              <div>50% customer teratas memegang <b>{cltvPct(conc.top50)}</b> nilai</div>
            </div>
          ) : <Spinner />}
        </Card>
      </div>
    </div>
  )
}

// ── Pola Beli ────────────────────────────────────────────────────────────────
function PolaBeli({ recent }) {
  const [survival, setSurvival] = useState(null)
  const [steps, setSteps] = useState(null)

  useEffect(() => {
    Promise.all([
      recent.length > 0 ? api.getSurvival(recent[0].month, recent[recent.length - 1].month) : Promise.resolve(null),
      api.getOrderSteps(),
    ]).then(([s, st]) => { setSurvival(s); setSteps(st) }).catch(() => {})
  }, [JSON.stringify(recent.map(r => r.month))])

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 12 }}>
      <Card padding={16}>
        <h3 style={{ fontSize: 13, fontWeight: 700, margin: '0 0 4px' }}>Masih beli di bulan ke-n</h3>
        <p style={{ fontSize: 11, color: MP.textMuted, margin: '0 0 10px' }}>
          {survival && recent.length > 0 ? `${survival.cohort.toLocaleString('id-ID')} customer, cohort ${recent[0].month} s.d. ${recent[recent.length - 1].month}` : 'Belum ada cohort yang genap 12 bulan.'}
        </p>
        {survival && survival.cohort > 0 && survival.months.map(m => {
          const rate = m.active / survival.cohort
          return (
            <div key={m.month} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, marginBottom: 3 }}>
              <span style={{ width: 60 }}>Bulan {m.month}</span>
              <div style={{ flex: 1, background: MP.mainBg, borderRadius: 3, height: 10 }}>
                <div style={{ width: `${Math.min(100, rate * 100 * 4)}%`, height: '100%', borderRadius: 3, background: MP.accent }} />
              </div>
              <span style={{ width: 60, textAlign: 'right' }}>{cltvPct(rate)}</span>
            </div>
          )
        })}
      </Card>
      <Card padding={16}>
        <h3 style={{ fontSize: 13, fontWeight: 700, margin: '0 0 4px' }}>Peluang ke pembelian berikutnya</h3>
        <p style={{ fontSize: 11, color: MP.textMuted, margin: '0 0 10px' }}>Hanya customer yang pembelian ke-n-nya sudah lewat 180 hari, supaya pembeli baru tidak menurunkan angka.</p>
        <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ textAlign: 'left', color: MP.textMuted }}>
              <th style={{ padding: '4px 6px' }}>Langkah</th>
              <th style={{ padding: '4px 6px', textAlign: 'right' }}>Customer</th>
              <th style={{ padding: '4px 6px', textAlign: 'right' }}>Lanjut</th>
              <th style={{ padding: '4px 6px', textAlign: 'right' }}>Median jarak</th>
            </tr>
          </thead>
          <tbody>
            {(steps ?? []).map(s => (
              <tr key={s.step} style={{ borderTop: '1px solid ' + MP.border }}>
                <td style={{ padding: '4px 6px' }}>{s.step} → {s.step + 1}</td>
                <td style={{ padding: '4px 6px', textAlign: 'right' }}>{s.reached.toLocaleString('id-ID')}</td>
                <td style={{ padding: '4px 6px', textAlign: 'right', fontWeight: 600 }}>{cltvPct(s.reached ? s.converted / s.reached : null)}</td>
                <td style={{ padding: '4px 6px', textAlign: 'right' }}>{s.median_gap_days != null ? `${Math.round(s.median_gap_days)} hari` : '—'}</td>
              </tr>
            ))}
            {steps && steps.length === 0 && <tr><td colSpan={4} style={{ padding: 12, color: MP.textMuted }}>Belum cukup data.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  )
}

// ── Kualitas Customer ────────────────────────────────────────────────────────
const DIMENSIONS = [
  { id: 'product', label: 'Produk utama order pertama' },
  { id: 'value_band', label: 'Nilai order pertama' },
  { id: 'province', label: 'Provinsi' },
  { id: 'city', label: 'Kota/Kabupaten' },
  { id: 'payment', label: 'Cara bayar order pertama' },
]
const MAX_ROWS = 100

function Kualitas() {
  const [dim, setDim] = useState('product')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    setRows(null); setError(null)
    let cancelled = false
    api.getQualityByGroup(dim).then(r => { if (!cancelled) setRows(r) }).catch(e => { if (!cancelled) setError(e.message || String(e)) })
    return () => { cancelled = true }
  }, [dim])

  const ranked = rows ? rankQualityGroups(rows) : []
  const shown = ranked.slice(0, MAX_ROWS)
  const th = { padding: '6px 8px', textAlign: 'right', fontWeight: 600 }
  const td = { padding: '6px 8px', textAlign: 'right' }

  return (
    <Card padding={16} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>Kelompokkan menurut</span>
        <select value={dim} onChange={e => setDim(e.target.value)}
          style={{ height: 34, padding: '0 10px', borderRadius: 7, border: '1px solid ' + MP.border, fontSize: 13, minWidth: 240, outline: 'none' }}>
          {DIMENSIONS.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
      </div>
      <p style={{ fontSize: 11, color: MP.textMuted, margin: 0, lineHeight: 1.5 }}>
        CLTV 3/6/12 bulan hanya dari customer yang sudah genap 3/6/12 bulan sejak order pertama (n di bawah angka).
        Kelompok di bawah {MIN_GROUP_N} customer ditaruh paling bawah dan dibuat pudar karena rata-ratanya mudah berubah oleh satu-dua orang.
      </p>

      {error && <div style={{ fontSize: 12, color: '#B91C1C' }}>Gagal memuat data: {error}</div>}
      {!error && rows === null && <div style={{ padding: 20, textAlign: 'center' }}><Spinner /></div>}
      {!error && rows !== null && rows.length === 0 && <div style={{ fontSize: 13, color: MP.textMuted }}>Belum ada data CLTV.</div>}
      {!error && shown.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ color: MP.textMuted }}>
                <th style={{ ...th, textAlign: 'left' }}>{DIMENSIONS.find(d => d.id === dim).label}</th>
                <th style={th}>Customer</th>
                <th style={th}>CLTV 3 bln</th>
                <th style={th}>CLTV 6 bln</th>
                <th style={th}>CLTV 12 bln</th>
                <th style={th}>Beli lagi ≤3 bln</th>
                <th style={th}>Nilai per pembelian</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.grp} style={{ borderTop: '1px solid ' + MP.border, opacity: r.small ? 0.5 : 1 }}>
                  <td style={{ ...td, textAlign: 'left' }}>{r.grp}</td>
                  <td style={td}>{r.customers.toLocaleString('id-ID')}</td>
                  <WindowCell value={r.cltv_3m} n={r.n3} />
                  <WindowCell value={r.cltv_6m} n={r.n6} />
                  <WindowCell value={r.cltv_12m} n={r.n12} />
                  <td style={td}>{cltvPct(r.repeat_3m)}</td>
                  <td style={td}>{cltvRupiah(r.aov)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ranked.length > MAX_ROWS && (
            <div style={{ fontSize: 11, color: MP.textMuted, marginTop: 8 }}>
              {(ranked.length - MAX_ROWS).toLocaleString('id-ID')} kelompok terkecil lainnya tidak ditampilkan.
            </div>
          )}
        </div>
      )}
    </Card>
  )
}

function WindowCell({ value, n }) {
  return (
    <td style={{ padding: '6px 8px', textAlign: 'right' }}>
      <div>{n > 0 ? cltvRupiah(value) : '—'}</div>
      <div style={{ fontSize: 10, color: MP.textMuted }}>n={(n || 0).toLocaleString('id-ID')}</div>
    </td>
  )
}

// ── Berpotensi ───────────────────────────────────────────────────────────────
const PAGE_SIZE = 25

function Berpotensi({ showToast, user, onOpenTodo }) {
  const [kind, setKind] = useState('telat_repeat')
  const [counts, setCounts] = useState({})
  const [rows, setRows] = useState(null)
  const [page, setPage] = useState(1)
  const [limitText, setLimitText] = useState('')
  const [error, setError] = useState(null)
  const [todoOpen, setTodoOpen] = useState(false)
  const [todoBusy, setTodoBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all(UPSIDE_KINDS.map(k => window.electronAPI.segments.preview([{ id: 'x', field: 'cltv_upside', operator: 'eq', value: k }], 'AND')))
      .then(rs => { if (!cancelled) setCounts(Object.fromEntries(UPSIDE_KINDS.map((k, i) => [k, rs[i]?.count ?? 0]))) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    setRows(null); setError(null); setPage(1)
    window.electronAPI.segments.getMatching([{ id: 'x', field: 'cltv_upside', operator: 'eq', value: kind }], 'AND')
      .then(r => { if (!cancelled) setRows(r || []) })
      .catch(e => { if (!cancelled) setError(e.message || String(e)) })
    return () => { cancelled = true }
  }, [kind])

  const meta = UPSIDE_LISTS[kind]
  const limit = parseLimitLocal(limitText)
  const sorted = rows ? sortUpside(kind, rows) : []
  const picked = limit == null ? sorted : sorted.slice(0, limit)
  const totalPages = Math.max(1, Math.ceil(picked.length / PAGE_SIZE))
  const pageRows = picked.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  // The To Do is a saved segment over the exact customers picked here, so it
  // opens in To do and stays in Segmentasi › Segmen Tersimpan. The list is
  // fixed: a customer who leaves Berpotensi after buying again stays on it,
  // so CS can still see who was contacted.
  async function handleTodo(fields) {
    if (picked.length === 0 || todoBusy) return
    setTodoBusy(true)
    try {
      const notes = [`Dari CLTV Berpotensi: ${meta.label}`, `${picked.length.toLocaleString('id-ID')} customer`]
      if (fields.deadline) notes.push('Deadline ' + new Date(fields.deadline + 'T00:00:00').toLocaleDateString('id-ID'))
      notes.push('Prioritas ' + fields.priority)
      const seg = {
        name: fields.title,
        description: notes.join(' · '),
        logic: 'AND',
        conditions: [{ id: 'cltv-todo', field: 'customer_ids', operator: 'in', value: picked.map(r => r.id) }],
        created_by: user?.username,
      }
      const res = await window.electronAPI.segments.save(seg)
      if (res?.error) throw new Error(res.error)
      setTodoOpen(false)
      setTodoBusy(false)
      onOpenTodo({ id: res.id, ...seg })
      return
    } catch (e) {
      showToast('Gagal membuat To Do: ' + (e.message || e), 'error')
    }
    setTodoBusy(false)
  }

  async function handleSaveSegment() {
    const name = `Berpotensi: ${meta.label}`
    try {
      await window.electronAPI.segments.save({
        name,
        description: meta.description,
        logic: 'AND',
        conditions: [{ id: 'cltv-upside', field: 'cltv_upside', operator: 'eq', value: kind }],
      })
      showToast(`Segmen "${name}" tersimpan. Buka di Segmentasi › Segmen Tersimpan.`, 'success')
    } catch (e) {
      showToast('Gagal menyimpan segmen: ' + (e.message || e), 'error')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10 }}>
        {UPSIDE_KINDS.map(k => (
          <button key={k} onClick={() => setKind(k)} style={{
            background: MP.surface, borderRadius: 10, padding: 14, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
            border: k === kind ? '2px solid ' + MP.accent : '1px solid ' + MP.border,
          }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: MP.textPrimary }}>{UPSIDE_LISTS[k].label}</div>
            <div style={{ fontSize: 22, fontWeight: 700, margin: '4px 0' }}>{counts[k] != null ? counts[k].toLocaleString('id-ID') : '…'}</div>
            <div style={{ fontSize: 11, color: MP.textMuted, lineHeight: 1.4 }}>{UPSIDE_LISTS[k].description}</div>
          </button>
        ))}
      </div>

      <Card padding={0}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', flexWrap: 'wrap', borderBottom: '1px solid ' + MP.border }}>
          <div style={{ fontSize: 13, fontWeight: 700 }}>{meta.label}</div>
          <div style={{ fontSize: 11, color: MP.textMuted }}>Urut: {meta.sortLabel}</div>
          <div style={{ flex: 1 }} />
          <label style={{ fontSize: 12, color: MP.textMuted, display: 'flex', alignItems: 'center', gap: 6 }}>
            Ambil
            <input value={limitText} onChange={e => { setLimitText(e.target.value); setPage(1) }} placeholder="semua" inputMode="numeric"
              style={{ width: 80, height: 32, padding: '0 8px', borderRadius: 7, border: '1px solid ' + MP.border, fontSize: 12, outline: 'none' }} />
            teratas
          </label>
          <Button variant="primary" size="sm" disabled={!rows || picked.length === 0} onClick={() => setTodoOpen(true)}>Buat To Do</Button>
          <Button variant="secondary" size="sm" onClick={handleSaveSegment}>Simpan sebagai segmen</Button>
        </div>

        {error && <div style={{ padding: 14, fontSize: 12, color: '#B91C1C' }}>Gagal memuat daftar: {error}</div>}
        {!error && rows === null && <div style={{ padding: 20, textAlign: 'center' }}><Spinner /></div>}
        {!error && rows !== null && rows.length === 0 && (
          <div style={{ padding: 14, fontSize: 13, color: MP.textMuted }}>
            {kind === 'bawah_kelompok'
              ? 'Belum ada customer di daftar ini. Daftar ini butuh customer yang sudah genap 12 bulan sejak order pertama dan punya kelompok pembanding minimal 30 orang.'
              : 'Tidak ada customer di daftar ini hari ini.'}
          </div>
        )}
        {!error && pageRows.length > 0 && (
          <>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ color: MP.textMuted, textAlign: 'left' }}>
                    <th style={{ padding: '6px 14px' }}>Nama</th>
                    <th style={{ padding: '6px 8px' }}>No. Telp</th>
                    <th style={{ padding: '6px 8px' }}>Status</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>CLTV sampai hari ini</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>CLTV 12 bln</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right' }}>{kind === 'bawah_kelompok' ? 'Selisih vs kelompok' : kind === 'kandidat_order_2' ? 'Nilai order pertama' : 'Order terakhir'}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map(r => (
                    <tr key={r.id} style={{ borderTop: '1px solid ' + MP.border }}>
                      <td style={{ padding: '6px 14px' }}>{r.recipient_name || r.username || '—'}</td>
                      <td style={{ padding: '6px 8px' }}>{r.phone || '—'}</td>
                      <td style={{ padding: '6px 8px' }}>{r.cltv_status ? (CLTV_STATUS_LABEL[r.cltv_status] || r.cltv_status) : '—'}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{cltvRupiah(r.cltv_to_date)}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>{cltvRupiah(r.cltv_12m)}</td>
                      <td style={{ padding: '6px 8px', textAlign: 'right' }}>
                        {kind === 'bawah_kelompok' ? cltvRupiah(r.peer_gap)
                          : kind === 'kandidat_order_2' ? cltvRupiah(r.first_order_value)
                          : r.days_since_last != null ? `${r.days_since_last} hari lalu` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, padding: '10px 14px', borderTop: '1px solid ' + MP.border }}>
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Sebelumnya</Button>
                <span style={{ fontSize: 12, color: MP.textMuted }}>Halaman {page} / {totalPages} · {picked.length.toLocaleString('id-ID')} customer</span>
                <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Berikutnya</Button>
              </div>
            )}
          </>
        )}
      </Card>

      {todoOpen && (
        <CreateTodoDialog
          defaultTitle={`${meta.label} ${new Date().toLocaleDateString('id-ID')}`}
          kindLabel={meta.label}
          customerCount={picked.length}
          busy={todoBusy}
          onConfirm={handleTodo}
          onCancel={() => setTodoOpen(false)}
        />
      )}
    </div>
  )
}

// Helper kecil (dipisah agar tidak mengimpor modul Node dari renderer).
function parseLimitLocal(text) {
  const n = Number(String(text).replace(/[.,\s]/g, ''))
  return String(text).trim() === '' || !Number.isFinite(n) || n <= 0 ? null : Math.floor(n)
}
function sortUpside(kind, rows) {
  const { sortKey, sortDir } = UPSIDE_LISTS[kind]
  const sign = sortDir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = a[sortKey], y = b[sortKey]
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return (x - y) * sign
  })
}
