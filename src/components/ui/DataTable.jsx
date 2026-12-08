import React from 'react'
import { MP } from './index.jsx'

// The MarketPulse table: bordered card, muted sticky header, 12.5px body.
// Same look as the CRM tables (Voucher, Customers) so every screen reads alike.
// cols: [{ key, label, align, wrap, render }], rows: array of objects.
export function DataTable({ cols, rows, empty = 'Tidak ada data.', maxHeight = '70vh' }) {
  if (!rows || rows.length === 0) {
    return <div style={{ fontSize:12.5, color:MP.textMuted, padding:'8px 2px' }}>{empty}</div>
  }
  return (
    <div style={{ overflow:'auto', maxHeight, border:'1px solid '+MP.border, borderRadius:10, background:MP.surface }}>
      <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5, fontFamily:MP.sans }}>
        <thead style={{ position:'sticky', top:0, background:'#FAFBFC', zIndex:1 }}>
          <tr>
            {cols.map(c => (
              <th key={c.key} style={{ textAlign:c.align || 'left', padding:'7px 10px', borderBottom:'1px solid '+MP.border, fontSize:11.5, fontWeight:600, color:MP.textMuted, whiteSpace:'nowrap' }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} style={{ borderBottom:'1px solid '+MP.border }}>
              {cols.map(c => (
                <td key={c.key} style={{ padding:'6px 10px', textAlign:c.align || 'left', whiteSpace:c.wrap ? 'normal' : 'nowrap', color:MP.textPrimary }}>
                  {c.render ? c.render(r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
