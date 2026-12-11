import React, { useState } from 'react'
import { MP, Icon, Button } from './index.jsx'

// "Buat To Do untuk CS" di tab Berpotensi: judul, deadline, prioritas. To Do
// langsung tersimpan di MarketPulse (menu To do), tanpa file.
export default function CreateTodoDialog({ defaultTitle, kindLabel, customerCount, onConfirm, onCancel, busy }) {
  const [title, setTitle] = useState(defaultTitle || '')
  const [deadline, setDeadline] = useState('')
  const [priority, setPriority] = useState('sedang')
  const valid = title.trim() && !busy

  return (
    <div onClick={onCancel} style={{
      position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 12,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: MP.surface, borderRadius: 12, width: '100%', maxWidth: 404, padding: 24,
        boxShadow: '0 20px 48px rgba(15,23,42,0.3)', fontFamily: MP.sans,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 18 }}>
          <h2 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: MP.textPrimary }}>Buat To Do untuk CS</h2>
          <button onClick={onCancel} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: MP.textMuted, display: 'flex', padding: 0 }}>{Icon.x(18)}</button>
        </div>

        <label style={labelStyle}>Judul</label>
        <input value={title} onChange={e => setTitle(e.target.value)} style={{ ...inputStyle, marginBottom: 14 }} />

        <label style={labelStyle}>Deadline (opsional)</label>
        <input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} style={{ ...inputStyle, marginBottom: 14 }} />

        <label style={labelStyle}>Prioritas</label>
        <select value={priority} onChange={e => setPriority(e.target.value)} style={{ ...inputStyle, marginBottom: 14 }}>
          <option value="rendah">Rendah</option>
          <option value="sedang">Sedang</option>
          <option value="tinggi">Tinggi</option>
        </select>

        <p style={{ fontSize: 13, color: MP.textMuted, margin: '0 0 20px', lineHeight: 1.5 }}>
          {customerCount.toLocaleString('id-ID')} customer {kindLabel ? `dari "${kindLabel}" ` : ''}masuk ke To do dan langsung dibuka.
          Daftarnya tetap: customer yang nanti masuk Berpotensi tidak ikut, dan yang sudah order lagi tidak hilang.
          To Do ini juga tersimpan di Segmentasi › Segmen Tersimpan.
        </p>

        <div style={{ display: 'flex', gap: 10 }}>
          <Button variant="secondary" full onClick={onCancel}>Batal</Button>
          <Button variant="primary" full disabled={!valid} onClick={() => onConfirm({ title: title.trim(), deadline, priority })}>
            {busy ? 'Menyimpan…' : 'Buat To Do'}
          </Button>
        </div>
      </div>
    </div>
  )
}

const labelStyle = { display: 'block', fontSize: 12, fontWeight: 600, color: MP.textMuted, marginBottom: 5 }
const inputStyle = { width: '100%', height: 36, padding: '0 10px', borderRadius: 7, border: '1px solid ' + MP.border, fontSize: 13, outline: 'none', boxSizing: 'border-box', fontFamily: MP.sans }
