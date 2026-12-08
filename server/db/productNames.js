const { getPool } = require('./pool')

const FAMILIES = {
  Amura: [
    { family: 'Paket/Set Flek Hitam', label: 'Amura Paket Flek Hitam',          rx: /paket flek|series set|flek hitam series/ },
    { family: 'Day & Night Set',      label: 'Amura Day & Night Cream Set',     rx: /day & night cream set/ },
    { family: 'Dark Spot Treatment',  label: 'Amura Spotless Radiance Dark Spot Treatment', rx: /dark spot treatment/, low: true },
    { family: 'Gold Serum',           label: 'Amura Vibrant Plus Gold Serum',   rx: /gold serum/ },
    { family: 'Sunscreen',            label: 'Amura Sunscreen',                 rx: /sunscreen/, low: true },
    { family: 'Eye Serum',            label: 'Amura Eye-See Peptide Serum',     rx: /eye/, low: true },
    { family: 'Cleanser',             label: 'Amura Gentle Cleanser',           rx: /cleanser(?! toner)/ },
    { family: 'Toner',                label: 'Amura Stay Young Cleanser Toner', rx: /toner/ },
    { family: 'Day/Night Cream',      label: 'Amura Ageless Ultra Cream',       rx: /day cream|night cream/ },
    { family: 'Moisture Pudding',     label: 'Amura Ultimate Moisture Pudding', rx: /pudding/ },
  ],
  Reglow: [
    { family: 'Paket Dark Spot/PDRN', label: 'Reglow Paket Dark Spot',          rx: /\[bundling\]|series lengkap|dark spot treatment/, low: true },
    { family: 'Combo Serum+Night',    label: 'Reglow Combo Serum & Night Cream', rx: /combo|serum & (intensive )?whitening night|whitening serum & intensive|kombo/, low: true },
    { family: 'Peeling',              label: 'Reglow 5 Second Peeling Solution', rx: /peeling/, low: true },
    { family: 'Serum',                label: 'Reglow Perfect Glowing and Whitening Serum', rx: /serum/ },
    { family: 'Facial Wash',          label: 'Reglow Facial Wash',              rx: /facial wash/ },
    { family: 'Night Cream',          label: 'Reglow Intensive Whitening Night Cream', rx: /night cream/ },
    { family: 'Rejuvenating Cream',   label: 'Reglow Rejuvenating Intensive Cream', rx: /rejuvenating/ },
    { family: 'Sunscreen',            label: 'Reglow Sunscreen',                rx: /sunscreen/ },
    { family: 'Wrapping Mask',        label: 'Reglow Glow & Glazed Wrapping Mask', rx: /mask/, low: true },
  ],
}

function matchFamily(brand, name) {
  const n = String(name || '').toLowerCase()
  return (FAMILIES[brand] || []).find(f => f.rx.test(n)) || null
}

function isLowRepurchase(brand, name) {
  const f = matchFamily(brand, name)
  return f && f.low ? 1 : 0
}

const MAX_SHORT = 60

function cleanTitle(name) {
  let s = String(name || '').replace(/\s+/g, ' ').trim()
  s = s.replace(/^(\[[^\]]*\]\s*-?\s*)+/, '').replace(/^-\s*/, '')
  s = s.replace(/\bRegow\b/, 'Reglow')
  const parts = s.split(/\s+[-–|]\s+|\s*\|\s*/).filter(Boolean)
  let out = parts[0] || ''
  if (parts.length > 1 && out.length < 12) out += ' ' + parts[1]
  return out.trim()
}

function shortProductName(brand, name) {
  const cleaned = cleanTitle(name)
  if (cleaned && cleaned.length <= MAX_SHORT) return cleaned
  const f = matchFamily(brand, name)
  if (f) return f.label
  return cleaned.length > MAX_SHORT ? cleaned.slice(0, MAX_SHORT).replace(/\s+\S*$/, '') : cleaned
}

async function productsForOrders(clientOrIds, maybeOrderIds) {
  const hasRunner = clientOrIds && typeof clientOrIds.query === 'function'
  const runner = hasRunner ? clientOrIds : getPool()
  const orderIds = hasRunner ? maybeOrderIds : clientOrIds

  const out = new Map()
  const ids = [...new Set((orderIds || []).filter(Boolean))]
  if (ids.length === 0) return out

  const { rows } = await runner.query(
    `SELECT o.order_id, o.brand, COALESCE(pi.name, po.name) AS product_name
     FROM orders o
     LEFT JOIN products_dim po ON po.id = o.product_id
     LEFT JOIN order_items i ON i.order_id = o.order_id
     LEFT JOIN products_dim pi ON pi.id = i.product_id
     WHERE o.order_id = ANY($1::text[])
     ORDER BY o.order_id, i.id`,
    [ids]
  )
  for (const r of rows) {
    const name = shortProductName(r.brand, r.product_name)
    if (!name) continue
    const list = out.get(r.order_id) || []
    if (!list.includes(name)) list.push(name)
    out.set(r.order_id, list)
  }
  return out
}

module.exports = { matchFamily, isLowRepurchase, shortProductName, cleanTitle, productsForOrders }
