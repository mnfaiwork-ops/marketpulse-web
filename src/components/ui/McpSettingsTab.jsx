import React, { useState, useEffect, useCallback } from 'react'
import { MP, Badge, Button, Card, Spinner } from './index.jsx'

const SCOPE_META = {
  admin:      { label: 'Admin (Full + MCP Write)', tone: 'purple', desc: 'Akses penuh baca data, analisa SQL read-only, buat Action Todo & Segmen otomatis, kelola user & API key.' },
  read:       { label: 'Read-only (CRM & Laporan)', tone: 'blue', desc: 'Hanya baca data CRM, segmen, laporan, Action Todo, dan query SQL read-only.' },
  purchasing: { label: 'Purchasing Only', tone: 'amber', desc: 'Hanya data produk, stok, & forecast Purchasing. Tanpa PII pelanggan dan tanpa Action Todo.' },
}

function fmtDateTime(v) {
  if (!v) return 'Belum pernah'
  const s = typeof v === 'string' ? v : new Date(v).toISOString()
  return s.replace('T', ' ').slice(0, 16)
}

export default function McpSettingsTab({ user, showToast }) {
  const [keys, setKeys] = useState([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState('')
  const [scope, setScope] = useState('admin')
  const [creating, setCreating] = useState(false)
  const [newKey, setNewKey] = useState(null)
  const [copiedId, setCopiedId] = useState('')

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3100'
  const mcpUrl = `${origin}/mcp`
  const apiUrl = `${origin}/api/v1`

  const loadKeys = useCallback(async () => {
    setLoading(true)
    try {
      const list = await window.electronAPI.apiKeys.list()
      setKeys(Array.isArray(list) ? list : [])
    } catch (e) {
      showToast?.('error', 'Gagal memuat API keys: ' + (e?.message || e))
    }
    setLoading(false)
  }, [showToast])

  useEffect(() => { loadKeys() }, [loadKeys])

  async function copyText(id, text) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId(prev => prev === id ? '' : prev), 2000)
    } catch {
      showToast?.('error', 'Gagal menyalin ke clipboard.')
    }
  }

  async function handleCreate(e) {
    e.preventDefault()
    if (!name.trim()) {
      showToast?.('error', 'Nama API key wajib diisi.')
      return
    }
    setCreating(true)
    try {
      const res = await window.electronAPI.apiKeys.create({
        name: name.trim(),
        scope,
        createdBy: user?.username || 'admin',
      })
      if (res?.error) {
        showToast?.('error', res.error)
      } else {
        setNewKey(res)
        setName('')
        showToast?.('success', `API key "${res.name}" berhasil dibuat.`)
        await loadKeys()
      }
    } catch (e) {
      showToast?.('error', e?.message || 'Gagal membuat API key.')
    }
    setCreating(false)
  }

  async function handleRevoke(k) {
    if (!window.confirm(`Cabut API key "${k.name}" (${k.key_prefix}…)? Client yang memakai key ini tidak akan bisa mengakses MCP/API lagi.`)) return
    try {
      const res = await window.electronAPI.apiKeys.revoke(k.id)
      if (res?.error) showToast?.('error', res.error)
      else {
        showToast?.('success', `API key "${k.name}" telah dicabut.`)
        await loadKeys()
      }
    } catch (e) {
      showToast?.('error', e?.message || 'Gagal mencabut API key.')
    }
  }

  const snippetKey = newKey?.key || 'MASUKKAN_API_KEY_ANDA'
  const mcpConfigSnippet = JSON.stringify({
    mcpServers: {
      marketpulse: {
        url: mcpUrl,
        headers: {
          Authorization: `Bearer ${snippetKey}`,
        },
      },
    },
  }, null, 2)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Endpoints */}
      <Card padding={18}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Endpoint MCP &amp; REST API</div>
            <div style={{ fontSize: 12, color: MP.textMuted, marginTop: 2 }}>
              Hubungkan AI agent (Claude, Antigravity, Cursor) atau otomasi (n8n) langsung ke MarketPulse Web.
            </div>
          </div>
          <Badge tone="teal">Streamable HTTP</Badge>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 12 }}>
          {[
            { id: 'mcp', label: 'MCP Server Endpoint', url: mcpUrl, hint: 'Untuk Claude, Antigravity, Cursor (analisa DB & buat Action To Do otomatis)' },
            { id: 'api', label: 'REST API v1 Base URL', url: apiUrl, hint: 'Untuk integrasi script, dashboard eksternal, atau n8n' },
          ].map(ep => (
            <div key={ep.id} style={{ padding: '12px 14px', borderRadius: 8, background: '#FAFBFC', border: '1px solid ' + MP.border, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: MP.textMuted, textTransform: 'uppercase', letterSpacing: 0.4 }}>{ep.label}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <code style={{ flex: 1, fontSize: 12.5, fontFamily: MP.mono, color: MP.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ep.url}</code>
                <Button variant="secondary" size="sm" onClick={() => copyText(ep.id, ep.url)}>
                  {copiedId === ep.id ? 'Tersalin ✓' : 'Salin'}
                </Button>
              </div>
              <div style={{ fontSize: 11.5, color: MP.textMuted }}>{ep.hint}</div>
            </div>
          ))}
        </div>
      </Card>

      {/* Create new API key */}
      <Card padding={18}>
        <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 4 }}>Buat API Key Baru</div>
        <div style={{ fontSize: 12, color: MP.textMuted, marginBottom: 12 }}>
          Pilih scope sesuai kebutuhan. Gunakan <strong>Admin</strong> jika MCP akan dipakai membuat Action To Do, Segmen, atau akun user.
        </div>

        <form onSubmit={handleCreate} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: '1 1 240px' }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>Nama Key</span>
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="mis. Claude AI CRM Analyst"
              style={{ height: 36, border: '1px solid ' + MP.border, borderRadius: 7, padding: '0 10px', fontSize: 13, outline: 'none', color: MP.textPrimary, background: '#fff' }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, flex: '0 1 240px' }}>
            <span style={{ fontSize: 12, fontWeight: 500 }}>Scope Akses</span>
            <select
              value={scope}
              onChange={e => setScope(e.target.value)}
              style={{ height: 36, border: '1px solid ' + MP.border, borderRadius: 7, padding: '0 10px', fontSize: 13, outline: 'none', color: MP.textPrimary, background: '#fff' }}
            >
              <option value="admin">Admin (Full + MCP Write)</option>
              <option value="read">Read-only (CRM &amp; Laporan)</option>
              <option value="purchasing">Purchasing Only</option>
            </select>
          </label>
          <Button type="submit" variant="primary" size="md" disabled={creating} style={{ height: 36 }}>
            {creating ? 'Membuat…' : '+ Buat API Key'}
          </Button>
        </form>

        <div style={{ marginTop: 10, fontSize: 11.5, color: MP.textMuted }}>
          {SCOPE_META[scope]?.desc}
        </div>

        {newKey && (
          <div style={{ marginTop: 14, padding: '12px 14px', borderRadius: 8, background: '#ECFDF5', border: '1px solid #A7F3D0' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: '#065F46' }}>
                API Key berhasil dibuat — simpan sekarang, key ini hanya ditampilkan sekali!
              </span>
              <button onClick={() => setNewKey(null)} style={{ background: 'none', border: 'none', color: '#065F46', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>Tutup</button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <code style={{ flex: 1, padding: '8px 10px', borderRadius: 6, background: '#fff', border: '1px solid #A7F3D0', fontFamily: MP.mono, fontSize: 12.5, color: '#065F46', wordBreak: 'break-all' }}>
                {newKey.key}
              </code>
              <Button variant="primary" size="sm" onClick={() => copyText('newkey', newKey.key)}>
                {copiedId === 'newkey' ? 'Tersalin ✓' : 'Salin Key'}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* API Keys Table */}
      <Card padding={0}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid ' + MP.border, display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>Daftar API Keys</span>
          <Badge tone="neutral">{keys.filter(k => k.is_active).length} aktif</Badge>
          <span style={{ flex: 1 }} />
          <Button variant="secondary" size="sm" onClick={loadKeys}>Refresh</Button>
        </div>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 32 }}><Spinner size={18} /></div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead style={{ background: '#FAFBFC' }}>
              <tr>
                {[['Nama', 'left'], ['Prefix', 'left'], ['Scope', 'left'], ['Dibuat Oleh', 'left'], ['Terakhir Dipakai', 'left'], ['Status', 'left'], ['Aksi', 'right']].map(([h, a]) => (
                  <th key={h} style={{ textAlign: a, padding: '8px 14px', fontWeight: 500, borderBottom: '1px solid ' + MP.border, fontSize: 10.5, letterSpacing: 0.4, textTransform: 'uppercase', color: MP.textMuted }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {keys.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: '24px 14px', textAlign: 'center', color: MP.textMuted }}>Belum ada API key. Buat API key pertama di atas untuk menghubungkan MCP client.</td></tr>
              ) : keys.map((k, i) => {
                const sm = SCOPE_META[k.scope] || { label: k.scope, tone: 'neutral' }
                const active = Number(k.is_active) === 1
                return (
                  <tr key={k.id} style={{ borderBottom: i < keys.length - 1 ? '1px solid ' + MP.border : 'none', opacity: active ? 1 : 0.55 }}>
                    <td style={{ padding: '9px 14px', fontWeight: 500 }}>{k.name}</td>
                    <td style={{ padding: '9px 14px', fontFamily: MP.mono, fontSize: 12, color: MP.textMuted }}>{k.key_prefix}…</td>
                    <td style={{ padding: '9px 14px' }}><Badge tone={sm.tone}>{k.scope}</Badge></td>
                    <td style={{ padding: '9px 14px', fontFamily: MP.mono, fontSize: 12, color: MP.textMuted }}>{k.created_by || '—'}</td>
                    <td style={{ padding: '9px 14px', fontFamily: MP.mono, fontSize: 11.5, color: MP.textMuted }}>{fmtDateTime(k.last_used_at)}</td>
                    <td style={{ padding: '9px 14px' }}>
                      <Badge tone={active ? 'teal' : 'red'}>{active ? 'Aktif' : 'Dicabut'}</Badge>
                    </td>
                    <td style={{ padding: '9px 14px', textAlign: 'right' }}>
                      {active ? (
                        <button onClick={() => handleRevoke(k)}
                          style={{ padding: '4px 10px', borderRadius: 6, border: '1px solid #FECACA', background: '#fff', color: '#B91C1C', fontSize: 12, fontWeight: 500, cursor: 'pointer' }}>
                          Cabut
                        </button>
                      ) : (
                        <span style={{ fontSize: 11.5, color: MP.textSubtle }}>—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </Card>

      {/* MCP Config Snippet */}
      <Card padding={18}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>Konfigurasi MCP Client</div>
            <div style={{ fontSize: 12, color: MP.textMuted, marginTop: 2 }}>
              Salin konfigurasi JSON ini ke pengaturan MCP di Antigravity, Claude Desktop, atau Cursor.
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => copyText('snippet', mcpConfigSnippet)}>
            {copiedId === 'snippet' ? 'Tersalin ✓' : 'Salin JSON'}
          </Button>
        </div>
        <pre style={{ margin: 0, padding: '12px 14px', borderRadius: 8, background: '#0E1116', color: '#E5E7EB', fontFamily: MP.mono, fontSize: 12, overflowX: 'auto', lineHeight: 1.55 }}>
          {mcpConfigSnippet}
        </pre>
      </Card>
    </div>
  )
}
