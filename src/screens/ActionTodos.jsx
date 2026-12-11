import React, { useState, useEffect, useCallback } from 'react'
import { MP, Badge, BrandBadge, Button, Card, Spinner } from '../components/ui/index.jsx'
import { Sidebar, Topbar } from '../components/ui/Sidebar.jsx'
import FollowUp from './FollowUp.jsx'

const PRIORITY_META = {
  high:   { label: 'Prioritas Tinggi', tone: 'red' },
  medium: { label: 'Prioritas Sedang', tone: 'amber' },
  low:    { label: 'Prioritas Rendah', tone: 'neutral' },
}

const STATUS_META = {
  open:        { label: 'Open', tone: 'blue' },
  in_progress: { label: 'Dikerjakan', tone: 'amber' },
  done:        { label: 'Selesai', tone: 'teal' },
  dismissed:   { label: 'Diabaikan', tone: 'neutral' },
}

const CATEGORY_LABELS = {
  followup:   'Follow Up',
  retention:  'Retensi',
  onboarding: 'Onboarding',
  voucher:    'Voucher',
  campaign:   'Campaign',
  other:      'Lainnya',
}

function fmtDate(d) {
  if (!d) return '—'
  const months = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des']
  const parts = String(d).split('T')[0].split('-')
  if (parts.length !== 3) return d
  return `${parseInt(parts[2], 10)} ${months[parseInt(parts[1], 10) - 1] || parts[1]} ${parts[0]}`
}

function isOverdue(todo) {
  if (!todo.due_date) return false
  if (todo.status === 'done' || todo.status === 'dismissed') return false
  const today = new Date().toISOString().slice(0, 10)
  return todo.due_date < today
}

function TodoFormModal({ open, initial, assignees, segments, onClose, onSave, saving }) {
  const [form, setForm] = useState({
    title: '',
    description: '',
    analysis_summary: '',
    category: 'followup',
    priority: 'medium',
    brand: '',
    assigned_to: '',
    due_date: '',
    segment_id: '',
  })

  useEffect(() => {
    if (!open) return
    if (initial) {
      setForm({
        title: initial.title || '',
        description: initial.description || '',
        analysis_summary: initial.analysis_summary || '',
        category: initial.category || 'followup',
        priority: initial.priority || 'medium',
        brand: initial.brand || '',
        assigned_to: initial.assigned_to || '',
        due_date: initial.due_date || '',
        segment_id: initial.segment_id || '',
      })
    } else {
      setForm({
        title: '',
        description: '',
        analysis_summary: '',
        category: 'followup',
        priority: 'medium',
        brand: '',
        assigned_to: '',
        due_date: '',
        segment_id: '',
      })
    }
  }, [open, initial])

  if (!open) return null

  const fieldStyle = {
    width: '100%',
    padding: '7px 10px',
    borderRadius: 6,
    border: '1px solid ' + MP.border,
    fontSize: 13,
    color: MP.textPrimary,
    background: '#fff',
    boxSizing: 'border-box',
  }

  const labelStyle = {
    display: 'block',
    fontSize: 11.5,
    fontWeight: 600,
    color: MP.textSecondary,
    marginBottom: 4,
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.title.trim()) return
    onSave({
      ...form,
      segment_id: form.segment_id || null,
      due_date: form.due_date || null,
    })
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 560, background: '#fff', borderRadius: 10, border: '1px solid ' + MP.border, boxShadow: '0 20px 50px rgba(0,0,0,0.2)', overflow: 'hidden' }}>
        <div style={{ padding: '14px 18px', borderBottom: '1px solid ' + MP.border, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontWeight: 600, fontSize: 14.5, color: MP.textPrimary }}>
            {initial ? 'Edit Action Todo' : 'Buat Action Todo CRM & CS'}
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 18, color: MP.textMuted, cursor: 'pointer' }}>×</button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '78vh', overflowY: 'auto' }}>
          <div>
            <label style={labelStyle}>Judul Todo *</label>
            <input
              required
              value={form.title}
              onChange={(e) => setForm(f => ({ ...f, title: e.target.value }))}
              placeholder="Contoh: Follow up 25 pelanggan Loyal Amura yang telat >30 hari"
              style={fieldStyle}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 10 }}>
            <div>
              <label style={labelStyle}>Prioritas</label>
              <select value={form.priority} onChange={(e) => setForm(f => ({ ...f, priority: e.target.value }))} style={fieldStyle}>
                <option value="high">Tinggi</option>
                <option value="medium">Sedang</option>
                <option value="low">Rendah</option>
              </select>
            </div>
            <div>
              <label style={labelStyle}>Kategori</label>
              <select value={form.category} onChange={(e) => setForm(f => ({ ...f, category: e.target.value }))} style={fieldStyle}>
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Brand</label>
              <select value={form.brand} onChange={(e) => setForm(f => ({ ...f, brand: e.target.value }))} style={fieldStyle}>
                <option value="">Semua Brand</option>
                <option value="Amura">Amura</option>
                <option value="Reglow">Reglow</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 }}>
            <div>
              <label style={labelStyle}>Assign ke (CRM / CS)</label>
              <select value={form.assigned_to} onChange={(e) => setForm(f => ({ ...f, assigned_to: e.target.value }))} style={fieldStyle}>
                <option value="">Semua CS (Umum)</option>
                {assignees.map(a => (
                  <option key={a.username} value={a.username}>
                    {a.name} (@{a.username} · {a.role})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Deadline</label>
              <input type="date" value={form.due_date} onChange={(e) => setForm(f => ({ ...f, due_date: e.target.value }))} style={fieldStyle} />
            </div>
          </div>

          <div>
            <label style={labelStyle}>Tautkan Segmen Target (Opsional)</label>
            <select value={form.segment_id} onChange={(e) => setForm(f => ({ ...f, segment_id: e.target.value }))} style={fieldStyle}>
              <option value="">— Tanpa segmen tertaut —</option>
              {segments.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label style={labelStyle}>Langkah Kerja / Deskripsi</label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
              placeholder="Instruksi atau script singkat untuk tim CS..."
              style={{ ...fieldStyle, resize: 'vertical' }}
            />
          </div>

          <div>
            <label style={labelStyle}>Ringkasan Analisa / Data Pendukung</label>
            <textarea
              rows={2}
              value={form.analysis_summary}
              onChange={(e) => setForm(f => ({ ...f, analysis_summary: e.target.value }))}
              placeholder="Misal: Penurunan repeat rate Amura minggu ini -4.2%, 38 pelanggan Loyal belum beli >35 hari."
              style={{ ...fieldStyle, resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6 }}>
            <Button variant="ghost" onClick={onClose} type="button">Batal</Button>
            <Button variant="primary" type="submit" disabled={saving || !form.title.trim()}>
              {saving ? 'Menyimpan...' : (initial ? 'Simpan Perubahan' : 'Buat Todo')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function ActionTodos({ user, navigate, onLogout, activeSegment, onChangeSegment, initialTab }) {
  const isManager = user?.role === 'Admin' || user?.role === 'Staff'
  const [viewTab, setViewTab] = useState(initialTab === 'followup' ? 'followup' : 'tasks')
  useEffect(() => {
    if (initialTab === 'followup' || initialTab === 'tasks') setViewTab(initialTab)
  }, [initialTab])

  const openSegmentInFollowUp = (seg) => {
    onChangeSegment?.(seg)
    setViewTab('followup')
  }

  const [todos, setTodos] = useState([])
  const [stats, setStats] = useState({ total: 0, open: 0, in_progress: 0, done: 0, high_open: 0, overdue: 0, ai_open: 0 })
  const [assignees, setAssignees] = useState([])
  const [segments, setSegments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  const [filters, setFilters] = useState({
    status: 'active',
    priority: 'all',
    brand: 'all',
    assigned_to: 'all',
    source: 'all',
    search: '',
  })

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [noteDrafts, setNoteDrafts] = useState({})

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3000)
  }

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [listRes, statsRes] = await Promise.all([
        window.electronAPI.todos.list(filters),
        window.electronAPI.todos.stats(),
      ])
      setTodos(Array.isArray(listRes) ? listRes : [])
      setStats(statsRes || { total: 0, open: 0, in_progress: 0, done: 0, high_open: 0, overdue: 0, ai_open: 0 })
    } catch (e) {
      setError(e?.message || 'Gagal memuat Action Todo.')
    } finally {
      setLoading(false)
    }
  }, [filters])

  useEffect(() => { loadData() }, [loadData])

  useEffect(() => {
    if (!isManager) return
    Promise.all([
      window.electronAPI.todos.assignees().catch(() => []),
      window.electronAPI.segments.list().catch(() => []),
    ]).then(([aList, sList]) => {
      setAssignees(Array.isArray(aList) ? aList : [])
      setSegments(Array.isArray(sList) ? sList : [])
    })
  }, [isManager])

  const handleSaveModal = async (payload) => {
    setSaving(true)
    try {
      if (editing) {
        await window.electronAPI.todos.update(editing.id, payload)
        showToast('Todo berhasil diperbarui.')
      } else {
        await window.electronAPI.todos.create(payload)
        showToast('Todo berhasil dibuat.')
      }
      setModalOpen(false)
      setEditing(null)
      loadData()
    } catch (e) {
      setError(e?.message || 'Gagal menyimpan todo.')
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (todo, nextStatus) => {
    try {
      const note = noteDrafts[todo.id] !== undefined ? noteDrafts[todo.id] : todo.completion_note
      await window.electronAPI.todos.update(todo.id, { status: nextStatus, completion_note: note })
      showToast(`Status diubah ke ${STATUS_META[nextStatus]?.label || nextStatus}.`)
      loadData()
    } catch (e) {
      setError(e?.message || 'Gagal memperbarui status.')
    }
  }

  const handleDelete = async (todo) => {
    if (!window.confirm(`Hapus todo "${todo.title}"?`)) return
    try {
      await window.electronAPI.todos.delete(todo.id)
      showToast('Todo dihapus.')
      loadData()
    } catch (e) {
      setError(e?.message || 'Gagal menghapus todo.')
    }
  }

  const assigneeLabel = (username) => {
    if (!username) return 'Semua CS'
    const found = assignees.find(a => a.username.toLowerCase() === username.toLowerCase())
    return found ? `${found.name} (@${found.username})` : `@${username}`
  }

  const selectStyle = {
    padding: '6px 10px',
    borderRadius: 6,
    border: '1px solid ' + MP.border,
    fontSize: 12.5,
    color: MP.textPrimary,
    background: '#fff',
  }

  const activeCount = (stats.open || 0) + (stats.in_progress || 0)

  return (
    <div style={{ width:'100%', height:'100dvh', display: 'flex', background: MP.mainBg, fontFamily: MP.sans, color: MP.textPrimary, position: 'relative' }}>
      <Sidebar active="followup" navigate={navigate} user={user} onLogout={onLogout} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
        <Topbar
          title="Action To Do"
          subtitle={viewTab === 'tasks'
            ? (isManager
              ? 'Daftar tugas CRM & CS, rekomendasi AI (MCP), dan daftar follow-up pelanggan dalam satu tempat'
              : 'Menampilkan tugas yang di-assign ke Anda, tugas umum tim CS, dan daftar follow-up pelanggan')
            : 'Pilih segmen pelanggan atau buka dari Daftar Tugas, filter, lalu catat hasil follow-up'}
          right={viewTab === 'tasks' ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Button variant="ghost" onClick={loadData}>Refresh</Button>
              {isManager && (
                <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true) }}>
                  + Buat Todo
                </Button>
              )}
            </div>
          ) : null}
        />

        {/* Merged tab bar: Daftar Tugas & Follow-up Pelanggan */}
        <div style={{ padding: '0 24px', borderBottom: '1px solid ' + MP.border, background: '#fff', display: 'flex', alignItems: 'center', gap: 4, height: 42, flexShrink: 0 }}>
          {[
            { id: 'tasks', label: 'Daftar Tugas', badge: activeCount > 0 ? activeCount : null },
            { id: 'followup', label: 'Follow-up Pelanggan', badge: activeSegment?.name || null, isTextBadge: true },
          ].map(t => {
            const isActive = viewTab === t.id
            return (
              <div key={t.id} onClick={() => setViewTab(t.id)}
                style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 7, padding: '0 14px', height: 42, fontSize: 13, fontWeight: isActive ? 500 : 400, color: isActive ? MP.textPrimary : MP.textMuted, cursor: 'pointer', userSelect: 'none' }}>
                {t.label}
                {t.badge != null && (
                  <span style={{
                    fontSize: 10.5,
                    fontFamily: t.isTextBadge ? MP.sans : MP.mono,
                    padding: '1px 7px',
                    borderRadius: 4,
                    background: isActive ? MP.accentSoftBg : '#F3F4F6',
                    color: isActive ? MP.accent : MP.textMuted,
                    fontWeight: 600,
                    maxWidth: 180,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}>{t.badge}</span>
                )}
                {isActive && <span style={{ position: 'absolute', left: 8, right: 8, bottom: -1, height: 2, background: MP.accent, borderRadius: 1 }} />}
              </div>
            )
          })}
        </div>

        {viewTab === 'followup' ? (
          <FollowUp
            embedded
            user={user}
            navigate={navigate}
            onLogout={onLogout}
            activeSegment={activeSegment}
            onChangeSegment={onChangeSegment}
          />
        ) : (
        <main style={{ flex: 1, overflow: 'auto', padding: 'var(--mp-page-pad)' }}>
          {/* Summary Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 12, marginBottom: 16 }}>
            {[
              { label: 'Aktif (Open & Dikerjakan)', value: (stats.open || 0) + (stats.in_progress || 0), accent: MP.accent },
              { label: 'Prioritas Tinggi', value: stats.high_open || 0, accent: '#DC2626' },
              { label: 'Dibuat AI · MCP', value: stats.ai_open || 0, accent: '#7C3AED' },
              { label: 'Melewati Deadline', value: stats.overdue || 0, accent: '#D97706' },
              { label: 'Selesai', value: stats.done || 0, accent: '#059669' },
            ].map((item) => (
              <Card key={item.label} style={{ padding: '12px 14px' }}>
                <div style={{ fontSize: 11, color: MP.textMuted, marginBottom: 4 }}>{item.label}</div>
                <div style={{ fontSize: 22, fontWeight: 700, fontFamily: MP.mono, color: item.accent }}>{item.value}</div>
              </Card>
            ))}
          </div>

          {/* Filter Bar */}
          <Card style={{ padding: '12px 14px', marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <input
              value={filters.search}
              onChange={(e) => setFilters(f => ({ ...f, search: e.target.value }))}
              placeholder="Cari judul, instruksi, atau analisa..."
              style={{ ...selectStyle, flex: '1 1 220px', minWidth: 180 }}
            />
            <select value={filters.status} onChange={(e) => setFilters(f => ({ ...f, status: e.target.value }))} style={selectStyle}>
              <option value="active">Aktif (Open & Dikerjakan)</option>
              <option value="all">Semua Status</option>
              <option value="open">Open</option>
              <option value="in_progress">Dikerjakan</option>
              <option value="done">Selesai</option>
              <option value="dismissed">Diabaikan</option>
            </select>
            <select value={filters.priority} onChange={(e) => setFilters(f => ({ ...f, priority: e.target.value }))} style={selectStyle}>
              <option value="all">Semua Prioritas</option>
              <option value="high">Tinggi</option>
              <option value="medium">Sedang</option>
              <option value="low">Rendah</option>
            </select>
            <select value={filters.brand} onChange={(e) => setFilters(f => ({ ...f, brand: e.target.value }))} style={selectStyle}>
              <option value="all">Semua Brand</option>
              <option value="Amura">Amura</option>
              <option value="Reglow">Reglow</option>
            </select>
            <select value={filters.source} onChange={(e) => setFilters(f => ({ ...f, source: e.target.value }))} style={selectStyle}>
              <option value="all">Semua Sumber</option>
              <option value="mcp">AI · MCP</option>
              <option value="manual">Manual</option>
              <option value="api">API</option>
            </select>
            {isManager && (
              <select value={filters.assigned_to} onChange={(e) => setFilters(f => ({ ...f, assigned_to: e.target.value }))} style={selectStyle}>
                <option value="all">Semua Assignee</option>
                <option value="__unassigned__">Semua CS (Umum)</option>
                {assignees.map(a => (
                  <option key={a.username} value={a.username}>{a.name} (@{a.username})</option>
                ))}
              </select>
            )}
          </Card>

          {error && (
            <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 8, background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: 13 }}>
              {error}
            </div>
          )}

          {loading ? (
            <div style={{ padding: 48, display: 'flex', justifyContent: 'center' }}><Spinner /></div>
          ) : todos.length === 0 ? (
            <Card style={{ padding: 40, textAlign: 'center', color: MP.textMuted }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: MP.textPrimary, marginBottom: 6 }}>Belum ada Action Todo</div>
              <div style={{ fontSize: 12.5 }}>
                {isManager
                  ? 'Buat Todo baru secara manual atau minta AI menganalisa database MarketPulse lewat MCP untuk membuat Todo & Segmen otomatis.'
                  : 'Belum ada tugas yang di-assign ke Anda untuk filter ini.'}
              </div>
            </Card>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {todos.map((todo) => {
                const prio = PRIORITY_META[todo.priority] || PRIORITY_META.medium
                const st = STATUS_META[todo.status] || STATUS_META.open
                const overdue = isOverdue(todo)
                const noteValue = noteDrafts[todo.id] !== undefined ? noteDrafts[todo.id] : (todo.completion_note || '')

                return (
                  <Card key={todo.id} style={{ padding: '16px 18px', borderLeft: `3px solid ${todo.priority === 'high' ? '#DC2626' : todo.priority === 'medium' ? '#D97706' : '#9CA3AF'}` }}>
                    {/* Top badges */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                        <Badge tone={st.tone}>{st.label}</Badge>
                        <Badge tone={prio.tone}>{prio.label}</Badge>
                        <Badge tone="neutral">{CATEGORY_LABELS[todo.category] || todo.category}</Badge>
                        {todo.brand && <BrandBadge brand={todo.brand} />}
                        {todo.source === 'mcp' && <Badge tone="purple">AI · MCP</Badge>}
                        {todo.source === 'api' && <Badge tone="blue">API</Badge>}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: MP.textMuted }}>
                        <span>Assignee: <strong style={{ color: MP.textPrimary }}>{assigneeLabel(todo.assigned_to)}</strong></span>
                        {todo.due_date && (
                          <span style={{ color: overdue ? '#DC2626' : MP.textMuted, fontWeight: overdue ? 600 : 400 }}>
                            Deadline: {fmtDate(todo.due_date)}{overdue ? ' (Overdue)' : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Title & description */}
                    <div style={{ fontSize: 15, fontWeight: 600, color: MP.textPrimary, marginBottom: 6 }}>
                      {todo.title}
                    </div>
                    {todo.description && (
                      <div style={{ fontSize: 13, color: MP.textSecondary, lineHeight: 1.55, whiteSpace: 'pre-wrap', marginBottom: 10 }}>
                        {todo.description}
                      </div>
                    )}

                    {/* AI Analysis callout */}
                    {todo.analysis_summary && (
                      <div style={{ padding: '10px 12px', borderRadius: 7, background: '#F5F3FF', border: '1px solid #DDD6FE', marginBottom: 10 }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#6D28D9', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 3 }}>
                          Hasil Analisa Data
                        </div>
                        <div style={{ fontSize: 12.5, color: '#3B0764', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                          {todo.analysis_summary}
                        </div>
                      </div>
                    )}

                    {/* Linked Segment hand-off to FollowUp (To do) */}
                    {todo.segment && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '9px 12px', borderRadius: 7, background: '#ECFDF5', border: '1px solid #A7F3D0', marginBottom: 10 }}>
                        <div style={{ fontSize: 12.5, color: '#065F46' }}>
                          Segmen Target: <strong>{todo.segment.name}</strong>
                          {todo.target_count > 0 && (
                            <span style={{ marginLeft: 8, fontFamily: MP.mono, fontWeight: 600 }}>
                              ({todo.target_count.toLocaleString('id-ID')} pelanggan)
                            </span>
                          )}
                        </div>
                        <Button
                          variant="primary"
                          onClick={() => openSegmentInFollowUp(todo.segment)}
                        >
                          Buka di Follow-up →
                        </Button>
                      </div>
                    )}

                    {/* Completion note & action bar */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 8, borderTop: '1px solid ' + MP.border }}>
                      <input
                        value={noteValue}
                        onChange={(e) => setNoteDrafts(d => ({ ...d, [todo.id]: e.target.value }))}
                        placeholder="Catatan hasil pengerjaan CS (opsional)..."
                        style={{ ...selectStyle, flex: '1 1 240px', minWidth: 180, fontSize: 12 }}
                      />
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                        {todo.status === 'open' && (
                          <Button variant="ghost" onClick={() => handleStatusChange(todo, 'in_progress')}>
                            Mulai Kerjakan
                          </Button>
                        )}
                        {todo.status !== 'done' ? (
                          <Button variant="primary" onClick={() => handleStatusChange(todo, 'done')}>
                            Tandai Selesai
                          </Button>
                        ) : (
                          <Button variant="ghost" onClick={() => handleStatusChange(todo, 'open')}>
                            Buka Lagi
                          </Button>
                        )}
                        {isManager && (
                          <>
                            <Button variant="ghost" onClick={() => { setEditing(todo); setModalOpen(true) }}>
                              Edit
                            </Button>
                            <Button variant="ghost" onClick={() => handleDelete(todo)} style={{ color: '#DC2626' }}>
                              Hapus
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {todo.completed_by && todo.status === 'done' && (
                      <div style={{ marginTop: 6, fontSize: 11.5, color: '#059669' }}>
                        Diselesaikan oleh <strong>{todo.completed_by}</strong> pada {fmtDate(todo.completed_at)}
                      </div>
                    )}
                  </Card>
                )
              })}
            </div>
          )}
        </main>
        )}
      </div>

      <TodoFormModal
        open={modalOpen}
        initial={editing}
        assignees={assignees}
        segments={segments}
        onClose={() => { setModalOpen(false); setEditing(null) }}
        onSave={handleSaveModal}
        saving={saving}
      />

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', background: '#1F2937', color: '#F9FAFB', borderRadius: 8, padding: '10px 18px', fontSize: 13, fontWeight: 500, boxShadow: '0 4px 20px rgba(0,0,0,0.25)', zIndex: 9999 }}>
          {toast}
        </div>
      )}
    </div>
  )
}
