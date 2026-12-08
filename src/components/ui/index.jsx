import React, { useState } from 'react'

// ── Design tokens ────────────────────────────────────────────────────────────
export const MP = {
  sidebarBg:      '#0E1116',
  sidebarBgHover: '#171B22',
  sidebarBorder:  '#1F242C',
  sidebarText:    '#9CA3AF',
  mainBg:         '#F7F8FA',
  surface:        '#FFFFFF',
  border:         '#E5E7EB',
  borderStrong:   '#D1D5DB',
  textPrimary:    '#111827',
  textMuted:      '#6B7280',
  textSubtle:     '#9CA3AF',
  accent:         '#0D9373',
  accentHover:    '#0B7E63',
  accentSoftBg:   '#E6F4EF',
  seg: {
    Loyal:      { fg: '#0D9373', bg: '#E6F4EF', dot: '#0D9373' },
    Active:     { fg: '#1D4ED8', bg: '#DBEAFE', dot: '#2563EB' },
    Developing: { fg: '#4338CA', bg: '#E0E7FF', dot: '#6366F1' },
    New:        { fg: '#047857', bg: '#D1FAE5', dot: '#10B981' },
    'At-risk':  { fg: '#C2410C', bg: '#FFEDD5', dot: '#F97316' },
  },
  status: {
    Selesai:            { fg: '#0D9373', bg: '#E6F4EF',  label: 'Selesai' },
    'Dalam Pengiriman': { fg: '#1D4ED8', bg: '#DBEAFE',  label: 'Dalam Pengiriman' },
    Dibatalkan:         { fg: '#B91C1C', bg: '#FEE2E2',  label: 'Dibatalkan' },
  },
  brand: {
    Amura:  { fg: '#7C3AED', bg: '#F3E8FF' },
    Reglow: { fg: '#DB2777', bg: '#FCE7F3' },
  },
  marketplace: {
    Shopee:        { fg: '#EA580C', bg: '#FFF1E6' },
    'TikTok Shop': { fg: '#0F172A', bg: '#E5E7EB' },
  },
  mono: '"JetBrains Mono", ui-monospace, monospace',
  sans: '"Inter", system-ui, sans-serif',
}

export const SEGMENT_ORDER = ['Loyal', 'Active', 'Developing', 'New', 'At-risk']

// ── Brand Logo ───────────────────────────────────────────────────────────────
export function BrandLogo({ size = 28, style }) {
  return (
    <img
      src="/logo.png"
      alt="MarketPulse"
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.24),
        objectFit: 'cover',
        display: 'block',
        flexShrink: 0,
        ...style,
      }}
    />
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────
export function idr(n) {
  const num = parseInt(n, 10) || 0
  return 'Rp ' + num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}
export function idrShort(n) {
  const num = parseInt(n, 10) || 0
  if (num >= 1_000_000_000) return `Rp ${(num/1_000_000_000).toFixed(1).replace('.0','')} M`
  if (num >= 1_000_000)     return `Rp ${(num/1_000_000).toFixed(1).replace('.0','')} jt`
  if (num >= 1_000)         return `Rp ${Math.round(num/1_000)}rb`
  return `Rp ${num}`
}

// ── Icons ────────────────────────────────────────────────────────────────────
export const Icon = {
  search: (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><circle cx="7" cy="7" r="5" stroke="currentColor" strokeWidth="1.5"/><path d="M11 11l3 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>,
  upload: (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M8 10V3M8 3l-3 3M8 3l3 3M3 12v1.5A1.5 1.5 0 0 0 4.5 15h7a1.5 1.5 0 0 0 1.5-1.5V12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  plus:   (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>,
  chevron:(s=12) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  arrowLeft:(s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M10 4l-4 4 4 4M6 8h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  refresh:(s=13) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M13 8a5 5 0 1 1-1.5-3.5M13 3v2.5h-2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  download:(s=13) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M8 3v8M8 11l-3-3M8 11l3-3M3 13h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  doc:    (s=16) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h5L13 4.5v9A1.5 1.5 0 0 1 11.5 15h-7A1.5 1.5 0 0 1 3 13.5v-11z" stroke="currentColor" strokeWidth="1.4"/><path d="M9 1v3.5h4" stroke="currentColor" strokeWidth="1.4"/></svg>,
  check:  (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M3 8l3.5 3.5L13 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  x:      (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>,
  edit:   (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M10.5 2.5l3 3-8 8H2.5v-3l8-8z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/></svg>,
  trash:  (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><path d="M2.5 4.5h11M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5M4 4.5l.6 8.4A1.5 1.5 0 0 0 6.1 14.4h3.8a1.5 1.5 0 0 0 1.5-1.5L12 4.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  user:   (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><circle cx="8" cy="5.5" r="2.5" stroke="currentColor" strokeWidth="1.4"/><path d="M3 14c.5-2.5 2.5-4 5-4s4.5 1.5 5 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>,
  whatsapp:(s=16) => <svg width={s} height={s} viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9s-.5-.1-.7.1-.8.9-.9 1.1-.3.2-.6.1c-.3-.1-1.2-.5-2.3-1.5-.8-.7-1.4-1.6-1.6-1.9-.2-.3 0-.4.1-.6.1-.1.3-.3.4-.5.1-.1.2-.3.3-.5.1-.2.1-.3 0-.5-.1-.1-.7-1.6-.9-2.2-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1.1 1-1.1 2.5s1.1 3 1.3 3.2c.2.2 2.3 3.4 5.5 4.7.8.3 1.4.5 1.9.6.8.3 1.5.2 2.1.1.6-.1 1.7-.7 2-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3z"/><path d="M20.5 3.5C18.2 1.3 15.2 0 12 0 5.4 0 0 5.4 0 12c0 2.1.6 4.2 1.6 6L0 24l6.2-1.6c1.7.9 3.7 1.4 5.8 1.4 6.6 0 12-5.4 12-12 0-3.2-1.3-6.2-3.5-8.3zM12 22c-1.8 0-3.6-.5-5.1-1.4l-.4-.2-3.7 1 1-3.6-.2-.4C2.5 15.8 2 13.9 2 12 2 6.5 6.5 2 12 2c2.7 0 5.2 1 7.1 2.9C21 6.8 22 9.3 22 12c0 5.5-4.5 10-10 10z"/></svg>,
  db:     (s=14) => <svg width={s} height={s} viewBox="0 0 16 16" fill="none"><ellipse cx="8" cy="3.5" rx="5" ry="1.8" stroke="currentColor" strokeWidth="1.4"/><path d="M3 3.5v9c0 1 2.2 1.8 5 1.8s5-.8 5-1.8v-9M3 8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8" stroke="currentColor" strokeWidth="1.4"/></svg>,
}

// ── Badge components ──────────────────────────────────────────────────────────
export function Badge({ children, tone = 'neutral', mono, style }) {
  const palette = {
    neutral: { fg: '#374151', bg: '#F3F4F6' },
    teal:    { fg: MP.accent, bg: MP.accentSoftBg },
    red:     { fg: '#B91C1C', bg: '#FEE2E2' },
    blue:    { fg: '#1D4ED8', bg: '#DBEAFE' },
    amber:   { fg: '#B45309', bg: '#FEF3C7' },
    slate:   { fg: '#475569', bg: '#E2E8F0' },
  }
  const c = palette[tone] || palette.neutral
  return (
    <span style={{ display:'inline-flex', alignItems:'center', padding:'3px 9px', borderRadius:999, fontSize:11.5, fontWeight:500, color:c.fg, background:c.bg, fontFamily:mono?MP.mono:MP.sans, whiteSpace:'nowrap', lineHeight:1.4, ...style }}>
      {children}
    </span>
  )
}

export function SegmentBadge({ name, style }) {
  const c = MP.seg[name] || { fg:'#374151', bg:'#F3F4F6', dot:'#9CA3AF' }
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'3px 9px', borderRadius:999, fontSize:11.5, fontWeight:500, color:c.fg, background:c.bg, whiteSpace:'nowrap', ...style }}>
      <span style={{ width:6, height:6, borderRadius:3, background:c.dot, flexShrink:0 }} />
      {name}
    </span>
  )
}

export function StatusBadge({ status }) {
  const c = MP.status[status] || MP.status['Dalam Pengiriman']
  return (
    <span style={{ display:'inline-flex', alignItems:'center', padding:'3px 9px', borderRadius:999, fontSize:11.5, fontWeight:500, color:c.fg, background:c.bg, whiteSpace:'nowrap' }}>
      {c.label}
    </span>
  )
}

export function BrandBadge({ name }) {
  const c = MP.brand[name] || { fg:'#374151', bg:'#F3F4F6' }
  return (
    <span style={{ display:'inline-flex', alignItems:'center', padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:600, letterSpacing:0.1, color:c.fg, background:c.bg }}>
      {name}
    </span>
  )
}

export function MarketplaceBadge({ name }) {
  const c = MP.marketplace[name] || { fg:'#374151', bg:'#F3F4F6' }
  return (
    <span style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'2px 8px', borderRadius:6, fontSize:11, fontWeight:500, color:c.fg, background:c.bg }}>
      <span style={{ width:5, height:5, borderRadius:3, background:c.fg, opacity:0.7 }} />
      {name}
    </span>
  )
}

// ── Button ───────────────────────────────────────────────────────────────────
export function Button({ children, variant='primary', size='md', icon, full, style, onClick, disabled=false, type='button' }) {
  const sizes = { sm:{ padding:'6px 10px', fontSize:12, height:28 }, md:{ padding:'8px 14px', fontSize:13, height:34 }, lg:{ padding:'10px 18px', fontSize:14, height:40 } }
  const variants = {
    primary:  { background:MP.accent,       color:'#fff',           border:'1px solid '+MP.accent },
    secondary:{ background:'#fff',          color:MP.textPrimary,   border:'1px solid '+MP.border },
    ghost:    { background:'transparent',   color:MP.textPrimary,   border:'1px solid transparent' },
    danger:   { background:'#fff',          color:'#B91C1C',        border:'1px solid '+MP.border },
  }
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{ ...sizes[size], ...variants[variant], width:full?'100%':'auto', borderRadius:7, fontWeight:500, fontFamily:MP.sans, cursor:disabled?'not-allowed':'pointer', display:'inline-flex', alignItems:'center', justifyContent:'center', gap:7, opacity:disabled?0.5:1, ...style }}>
      {icon && <span style={{ display:'inline-flex' }}>{icon}</span>}
      {children}
    </button>
  )
}

// ── CopyBtn ──────────────────────────────────────────────────────────────────
export function CopyBtn({ text, label }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      onClick={e => {
        e.stopPropagation()
        navigator.clipboard.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
      title={`Salin ${label}`}
      style={{
        display:'inline-flex', alignItems:'center', justifyContent:'center',
        width:18, height:18, padding:0, flexShrink:0,
        border:'none', background:'transparent', cursor:'pointer',
        color: copied ? '#10B981' : MP.textSubtle,
      }}>
      {copied ? (
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M3 8l3.5 3.5L13 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
      ) : (
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.3"/><path d="M3 10.5V3.5a1 1 0 0 1 1-1H10.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/></svg>
      )}
    </button>
  )
}

// ── Card & KPI ────────────────────────────────────────────────────────────────
export function Card({ children, padding=16, style }) {
  return <div style={{ background:MP.surface, border:'1px solid '+MP.border, borderRadius:10, padding, ...style }}>{children}</div>
}

export function KPI({ label, value, delta, deltaTone='pos', sub, mono }) {
  return (
    <Card padding={16} style={{ display:'flex', flexDirection:'column', gap:8 }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <span style={{ fontSize:12, color:MP.textMuted, fontWeight:500 }}>{label}</span>
        {delta && <span style={{ fontSize:11, fontWeight:600, color:deltaTone==='pos'?MP.accent:'#B91C1C', background:deltaTone==='pos'?MP.accentSoftBg:'#FEE2E2', padding:'2px 6px', borderRadius:5 }}>{delta}</span>}
      </div>
      <div style={{ fontSize:24, fontWeight:600, color:MP.textPrimary, fontFamily:mono?MP.mono:MP.sans, letterSpacing:-0.3 }}>{value}</div>
      {sub && <div style={{ fontSize:11.5, color:MP.textMuted }}>{sub}</div>}
    </Card>
  )
}

// ── Donut chart (SVG) ────────────────────────────────────────────────────────
export function Donut({ data, size=184, thickness=22, centerText, centerSub='Total customers' }) {
  const r = size/2 - thickness/2 - 2
  const c = 2 * Math.PI * r
  const total = data.reduce((s, d) => s + (d.count||0), 0)
  let acc = 0
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#F1F2F4" strokeWidth={thickness} />
      {total > 0 && data.map((d, i) => {
        const frac = d.count / total
        const dash = frac * c
        const offset = -acc * c
        acc += frac
        return (
          <circle key={i} cx={size/2} cy={size/2} r={r} fill="none"
            stroke={d.color} strokeWidth={thickness}
            strokeDasharray={`${dash} ${c - dash}`}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size/2} ${size/2})`}
          />
        )
      })}
      <text x={size/2} y={size/2-4} textAnchor="middle" fontSize="20" fontWeight="600" fill={MP.textPrimary} fontFamily={MP.sans} letterSpacing="-0.5">
        {centerText || total.toLocaleString('id-ID')}
      </text>
      <text x={size/2} y={size/2+14} textAnchor="middle" fontSize="10.5" fill={MP.textMuted} fontFamily={MP.sans}>
        {centerSub}
      </text>
    </svg>
  )
}

// ── RFM chip (CustomerDetail) ────────────────────────────────────────────────
export function RFMChip({ label, value, max=5 }) {
  return (
    <div style={{ display:'flex', flexDirection:'column', gap:6, alignItems:'flex-start' }}>
      <span style={{ fontSize:10.5, color:MP.textMuted, textTransform:'uppercase', letterSpacing:0.6, fontWeight:600 }}>{label}</span>
      <div style={{ display:'flex', alignItems:'center', gap:4 }}>
        {Array.from({ length:max }).map((_,i) => (
          <span key={i} style={{ width:20, height:22, borderRadius:4, display:'inline-flex', alignItems:'center', justifyContent:'center', background:i<value?MP.accent:'#F1F2F4', color:i<value?'#fff':MP.textSubtle, fontSize:11, fontWeight:600, fontFamily:MP.mono }}>{i+1}</span>
        ))}
        <span style={{ marginLeft:6, fontSize:18, fontWeight:600, color:MP.textPrimary, fontFamily:MP.mono, letterSpacing:-0.3 }}>{value}</span>
        <span style={{ fontSize:11, color:MP.textMuted }}>/ {max}</span>
      </div>
    </div>
  )
}

// ── Spinner ───────────────────────────────────────────────────────────────────
export function Spinner({ size=16 }) {
  return <div style={{ width:size, height:size, border:'2px solid #E5E7EB', borderTopColor:MP.accent, borderRadius:'50%', animation:'spin 0.7s linear infinite', flexShrink:0 }} />
}
