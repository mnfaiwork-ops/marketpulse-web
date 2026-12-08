const { query, queryOne, queryRows } = require('./pool')
const segmentsDb = require('./segments')

const VALID_PRIORITIES = new Set(['high', 'medium', 'low'])
const VALID_STATUSES = new Set(['open', 'in_progress', 'done', 'dismissed'])
const VALID_CATEGORIES = new Set(['followup', 'retention', 'onboarding', 'voucher', 'campaign', 'other'])
const VALID_SOURCES = new Set(['manual', 'mcp', 'api'])

function httpError(statusCode, message) {
  const err = new Error(message)
  err.statusCode = statusCode
  return err
}

function isManagerActor(actor) {
  if (!actor) return false
  if (actor.user?.role) return actor.user.role === 'Admin' || actor.user.role === 'Staff'
  if (actor.scope) return actor.scope === 'admin' || actor.scope === 'read'
  return actor.role === 'Admin' || actor.role === 'Staff'
}

function canManageTodos(actor) {
  if (!actor) return false
  if (actor.user?.role) return actor.user.role === 'Admin' || actor.user.role === 'Staff'
  if (actor.scope) return actor.scope === 'admin'
  return actor.role === 'Admin' || actor.role === 'Staff'
}

function assertNotPurchasing(actor) {
  if (actor?.role === 'Purchasing' || actor?.scope === 'purchasing') {
    throw httpError(403, 'Akses Todo khusus untuk tim CRM & CS (tidak tersedia untuk Purchasing).')
  }
}

function actorUsername(actor) {
  return String(actor?.username || actor?.name || '').trim()
}

function normalizeDate(val) {
  if (val === undefined || val === null || val === '') return null
  const s = String(val).trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw httpError(400, 'Format due_date harus YYYY-MM-DD.')
  }
  return s
}

function mapTodoRow(r) {
  if (!r) return null
  let segmentConditions = null
  if (r.segment_conditions_json) {
    try { segmentConditions = JSON.parse(r.segment_conditions_json) } catch { segmentConditions = [] }
  }
  return {
    id: r.id,
    title: r.title,
    description: r.description || '',
    analysis_summary: r.analysis_summary || '',
    category: r.category || 'followup',
    priority: r.priority || 'medium',
    status: r.status || 'open',
    brand: r.brand || '',
    assigned_to: r.assigned_to || '',
    due_date: r.due_date || null,
    segment_id: r.segment_id || null,
    target_count: Number(r.target_count || 0),
    source: r.source || 'manual',
    created_by: r.created_by || '',
    completed_by: r.completed_by || '',
    completed_at: r.completed_at || null,
    completion_note: r.completion_note || '',
    created_at: r.created_at,
    updated_at: r.updated_at,
    segment: r.segment_id && r.segment_name ? {
      id: r.segment_id,
      name: r.segment_name,
      description: r.segment_description || '',
      logic: r.segment_logic || 'AND',
      conditions: segmentConditions || [],
    } : null,
  }
}

async function list(filters = {}, actor = null) {
  assertNotPurchasing(actor)
  const where = []
  const params = []
  let idx = 1

  const manager = isManagerActor(actor)
  if (!manager) {
    const uname = actorUsername(actor)
    if (!uname) return []
    where.push(`(t.assigned_to IS NULL OR t.assigned_to = '' OR LOWER(t.assigned_to) = LOWER($${idx++}))`)
    params.push(uname)
  } else if (filters.assigned_to !== undefined && filters.assigned_to !== '' && filters.assigned_to !== 'all') {
    if (filters.assigned_to === '__unassigned__') {
      where.push(`(t.assigned_to IS NULL OR t.assigned_to = '')`)
    } else {
      where.push(`LOWER(t.assigned_to) = LOWER($${idx++})`)
      params.push(String(filters.assigned_to).trim())
    }
  }

  if (filters.status && filters.status !== 'all') {
    if (filters.status === 'active') {
      where.push(`t.status IN ('open', 'in_progress')`)
    } else if (VALID_STATUSES.has(filters.status)) {
      where.push(`t.status = $${idx++}`)
      params.push(filters.status)
    }
  }

  if (filters.priority && filters.priority !== 'all' && VALID_PRIORITIES.has(filters.priority)) {
    where.push(`t.priority = $${idx++}`)
    params.push(filters.priority)
  }

  if (filters.category && filters.category !== 'all' && VALID_CATEGORIES.has(filters.category)) {
    where.push(`t.category = $${idx++}`)
    params.push(filters.category)
  }

  if (filters.brand && filters.brand !== 'all' && filters.brand !== 'All') {
    where.push(`t.brand = $${idx++}`)
    params.push(String(filters.brand).trim())
  }

  if (filters.source && filters.source !== 'all' && VALID_SOURCES.has(filters.source)) {
    where.push(`t.source = $${idx++}`)
    params.push(filters.source)
  }

  if (filters.search && String(filters.search).trim()) {
    const q = `%${String(filters.search).trim().toLowerCase()}%`
    where.push(`(LOWER(t.title) LIKE $${idx} OR LOWER(t.description) LIKE $${idx} OR LOWER(t.analysis_summary) LIKE $${idx})`)
    params.push(q)
    idx++
  }

  const limit = Math.min(Math.max(Number(filters.limit) || 200, 1), 500)
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const rows = await queryRows(
    `SELECT t.*,
            s.name AS segment_name,
            s.description AS segment_description,
            s.logic AS segment_logic,
            s.conditions_json AS segment_conditions_json
     FROM crm_todos t
     LEFT JOIN segments s ON s.id = t.segment_id
     ${whereSql}
     ORDER BY
       CASE t.status WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'done' THEN 3 ELSE 4 END,
       CASE t.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
       COALESCE(t.due_date, '9999-12-31') ASC,
       t.id DESC
     LIMIT $${idx}`,
    [...params, limit]
  )
  return rows.map(mapTodoRow)
}

async function getById(id, actor = null) {
  assertNotPurchasing(actor)
  const todoId = Number(id)
  if (!Number.isInteger(todoId) || todoId <= 0) return null

  const row = await queryOne(
    `SELECT t.*,
            s.name AS segment_name,
            s.description AS segment_description,
            s.logic AS segment_logic,
            s.conditions_json AS segment_conditions_json
     FROM crm_todos t
     LEFT JOIN segments s ON s.id = t.segment_id
     WHERE t.id = $1`,
    [todoId]
  )
  if (!row) return null

  if (!isManagerActor(actor)) {
    const uname = actorUsername(actor).toLowerCase()
    const assigned = String(row.assigned_to || '').trim().toLowerCase()
    if (assigned && assigned !== uname) {
      throw httpError(403, 'Anda tidak memiliki akses ke todo milik CS lain.')
    }
  }
  return mapTodoRow(row)
}

async function stats(actor = null) {
  assertNotPurchasing(actor)
  const where = []
  const params = []
  if (!isManagerActor(actor)) {
    const uname = actorUsername(actor)
    if (!uname) {
      return { total: 0, open: 0, in_progress: 0, done: 0, dismissed: 0, high_open: 0, overdue: 0, ai_open: 0 }
    }
    where.push(`(assigned_to IS NULL OR assigned_to = '' OR LOWER(assigned_to) = LOWER($1))`)
    params.push(uname)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const today = new Date().toISOString().slice(0, 10)
  const row = await queryOne(
    `SELECT
       COUNT(*)::INTEGER AS total,
       COUNT(*) FILTER (WHERE status = 'open')::INTEGER AS open,
       COUNT(*) FILTER (WHERE status = 'in_progress')::INTEGER AS in_progress,
       COUNT(*) FILTER (WHERE status = 'done')::INTEGER AS done,
       COUNT(*) FILTER (WHERE status = 'dismissed')::INTEGER AS dismissed,
       COUNT(*) FILTER (WHERE status IN ('open', 'in_progress') AND priority = 'high')::INTEGER AS high_open,
       COUNT(*) FILTER (WHERE status IN ('open', 'in_progress') AND due_date IS NOT NULL AND due_date < $${params.length + 1})::INTEGER AS overdue,
       COUNT(*) FILTER (WHERE status IN ('open', 'in_progress') AND source = 'mcp')::INTEGER AS ai_open
     FROM crm_todos
     ${whereSql}`,
    [...params, today]
  )
  return row || { total: 0, open: 0, in_progress: 0, done: 0, dismissed: 0, high_open: 0, overdue: 0, ai_open: 0 }
}

async function listAssignees(actor = null) {
  assertNotPurchasing(actor)
  return queryRows(
    `SELECT username, COALESCE(name, username) AS name, role
     FROM users
     WHERE role != 'Purchasing'
     ORDER BY CASE role WHEN 'Admin' THEN 1 WHEN 'Staff' THEN 2 ELSE 3 END, name ASC`
  )
}

async function create(data = {}, actor = null) {
  assertNotPurchasing(actor)
  if (!canManageTodos(actor)) {
    throw httpError(403, 'Hanya Admin atau Staff yang bisa membuat Todo baru.')
  }

  const title = String(data.title || '').trim()
  if (!title) throw httpError(400, 'Judul todo wajib diisi.')
  if (title.length > 200) throw httpError(400, 'Judul todo maksimal 200 karakter.')

  const priority = VALID_PRIORITIES.has(data.priority) ? data.priority : 'medium'
  const status = VALID_STATUSES.has(data.status) ? data.status : 'open'
  const category = VALID_CATEGORIES.has(data.category) ? data.category : 'followup'
  const source = VALID_SOURCES.has(data.source) ? data.source : (actor?.type === 'api_key' ? 'api' : 'manual')
  const dueDate = normalizeDate(data.due_date)
  const assignedTo = String(data.assigned_to || '').trim()
  const brand = String(data.brand || '').trim()
  const description = String(data.description || '').trim()
  const analysisSummary = String(data.analysis_summary || '').trim()
  const createdBy = String(data.created_by || actorUsername(actor) || 'system').trim()

  let segmentId = data.segment_id ? String(data.segment_id).trim() : null
  let targetCount = Number.isFinite(Number(data.target_count)) ? Math.max(0, Math.floor(Number(data.target_count))) : 0
  let createdSegment = null

  // Optional inline segment auto-creation: AI/Admin can pass `segment: { name, description, logic, conditions }`
  if (data.segment && typeof data.segment === 'object') {
    const segName = String(data.segment.name || title).trim()
    const segLogic = String(data.segment.logic || 'AND').toUpperCase() === 'OR' ? 'OR' : 'AND'
    const segConditions = Array.isArray(data.segment.conditions) ? data.segment.conditions : []
    if (segConditions.length === 0) {
      throw httpError(400, 'segment.conditions wajib berupa array kondisi yang tidak kosong.')
    }
    const saved = await segmentsDb.save({
      name: segName,
      description: String(data.segment.description || description || '').trim(),
      logic: segLogic,
      conditions: segConditions,
      created_by: createdBy,
    })
    segmentId = saved.id
    try {
      const prev = await segmentsDb.preview(segConditions, segLogic)
      targetCount = Number(prev?.count || 0)
    } catch {
      targetCount = targetCount || 0
    }
    createdSegment = { id: segmentId, name: segName, target_count: targetCount }
  } else if (segmentId) {
    const seg = await queryOne('SELECT id, conditions_json, logic FROM segments WHERE id = $1', [segmentId])
    if (!seg) throw httpError(400, `Segment tidak ditemukan: ${segmentId}`)
    if (!targetCount) {
      try {
        const conds = JSON.parse(seg.conditions_json || '[]')
        const prev = await segmentsDb.preview(conds, seg.logic || 'AND')
        targetCount = Number(prev?.count || 0)
      } catch {
        targetCount = 0
      }
    }
  }

  const now = new Date().toISOString()
  const row = await queryOne(
    `INSERT INTO crm_todos (
       title, description, analysis_summary, category, priority, status,
       brand, assigned_to, due_date, segment_id, target_count,
       source, created_by, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$14)
     RETURNING id`,
    [
      title, description, analysisSummary, category, priority, status,
      brand, assignedTo, dueDate, segmentId, targetCount,
      source, createdBy, now,
    ]
  )

  const todo = await getById(row.id, actor)
  return { ok: true, todo, createdSegment }
}

async function update(id, data = {}, actor = null) {
  assertNotPurchasing(actor)
  const todoId = Number(id)
  if (!Number.isInteger(todoId) || todoId <= 0) throw httpError(400, 'ID todo tidak valid.')

  const existing = await queryOne('SELECT * FROM crm_todos WHERE id = $1', [todoId])
  if (!existing) throw httpError(404, 'Todo tidak ditemukan.')

  const manager = canManageTodos(actor)
  const uname = actorUsername(actor)

  if (!manager) {
    const assigned = String(existing.assigned_to || '').trim().toLowerCase()
    if (assigned && assigned !== uname.toLowerCase()) {
      throw httpError(403, 'Anda hanya bisa mengubah status todo milik Anda atau todo umum.')
    }
  }

  const sets = []
  const params = []
  let idx = 1

  const addSet = (col, val) => {
    sets.push(`${col} = $${idx++}`)
    params.push(val)
  }

  if (data.status !== undefined) {
    if (!VALID_STATUSES.has(data.status)) throw httpError(400, 'Status todo tidak valid.')
    addSet('status', data.status)
    if (data.status === 'done') {
      addSet('completed_by', uname || existing.completed_by || '')
      addSet('completed_at', new Date().toISOString())
    } else if (existing.status === 'done') {
      addSet('completed_by', '')
      addSet('completed_at', null)
    }
  }

  if (data.completion_note !== undefined) {
    addSet('completion_note', String(data.completion_note || '').trim())
  }

  if (manager) {
    if (data.title !== undefined) {
      const t = String(data.title || '').trim()
      if (!t) throw httpError(400, 'Judul todo tidak boleh kosong.')
      addSet('title', t)
    }
    if (data.description !== undefined) addSet('description', String(data.description || '').trim())
    if (data.analysis_summary !== undefined) addSet('analysis_summary', String(data.analysis_summary || '').trim())
    if (data.category !== undefined) {
      if (!VALID_CATEGORIES.has(data.category)) throw httpError(400, 'Kategori todo tidak valid.')
      addSet('category', data.category)
    }
    if (data.priority !== undefined) {
      if (!VALID_PRIORITIES.has(data.priority)) throw httpError(400, 'Prioritas todo tidak valid.')
      addSet('priority', data.priority)
    }
    if (data.brand !== undefined) addSet('brand', String(data.brand || '').trim())
    if (data.assigned_to !== undefined) addSet('assigned_to', String(data.assigned_to || '').trim())
    if (data.due_date !== undefined) addSet('due_date', normalizeDate(data.due_date))
    if (data.segment_id !== undefined) {
      const segId = data.segment_id ? String(data.segment_id).trim() : null
      if (segId) {
        const seg = await queryOne('SELECT id FROM segments WHERE id = $1', [segId])
        if (!seg) throw httpError(400, `Segment tidak ditemukan: ${segId}`)
      }
      addSet('segment_id', segId)
    }
    if (data.target_count !== undefined && Number.isFinite(Number(data.target_count))) {
      addSet('target_count', Math.max(0, Math.floor(Number(data.target_count))))
    }
  }

  if (sets.length === 0) {
    return { ok: true, todo: await getById(todoId, actor) }
  }

  addSet('updated_at', new Date().toISOString())
  params.push(todoId)
  await query(`UPDATE crm_todos SET ${sets.join(', ')} WHERE id = $${idx}`, params)
  return { ok: true, todo: await getById(todoId, actor) }
}

async function remove(id, actor = null) {
  assertNotPurchasing(actor)
  if (!canManageTodos(actor)) {
    throw httpError(403, 'Hanya Admin atau Staff yang bisa menghapus Todo.')
  }
  const todoId = Number(id)
  if (!Number.isInteger(todoId) || todoId <= 0) throw httpError(400, 'ID todo tidak valid.')
  const res = await query('DELETE FROM crm_todos WHERE id = $1', [todoId])
  if (res.rowCount === 0) throw httpError(404, 'Todo tidak ditemukan.')
  return { ok: true, deletedId: todoId }
}

module.exports = {
  VALID_PRIORITIES,
  VALID_STATUSES,
  VALID_CATEGORIES,
  list,
  getById,
  stats,
  listAssignees,
  create,
  update,
  remove,
}
