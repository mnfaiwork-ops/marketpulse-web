const { test, describe, before, after } = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const path = require('path')
require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://marketpulse:marketpulse_dev@localhost:5432/marketpulse_web_test'
process.env.DATABASE_RO_URL = process.env.TEST_DATABASE_RO_URL || 'postgres://marketpulse_ro:marketpulse_ro_dev@localhost:5432/marketpulse_web_test'

const { Client } = require('@modelcontextprotocol/sdk/client/index.js')
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js')
const { initDb } = require('../server/db/init')
const { query, closePool } = require('../server/db/pool')
const apiKeys = require('../server/db/apiKeys')
const { createApp } = require('../server/index')

let server
let baseUrl
let readKey
let adminKey
let purchasingKey

async function apiFetch(pathname, { method = 'GET', key = null, body = null } = {}) {
  const headers = {}
  if (key) headers.Authorization = `Bearer ${key}`
  if (body !== null) headers['Content-Type'] = 'application/json'
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch {}
  return { status: res.status, json, text }
}

async function connectMcp(key) {
  const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
    requestInit: {
      headers: { Authorization: `Bearer ${key}` },
    },
  })
  const client = new Client({ name: 'test-client', version: '1.0.0' })
  await client.connect(transport)
  return { client, transport }
}

describe('MarketPulse REST API v1 & MCP Server', () => {
  before(async () => {
    await initDb()
    await query('DELETE FROM crm_todos')
    await query('DELETE FROM api_keys')
    const r = await apiKeys.createKey({ name: 'test-read', scope: 'read', createdBy: 'test' })
    const a = await apiKeys.createKey({ name: 'test-admin', scope: 'admin', createdBy: 'test' })
    const p = await apiKeys.createKey({ name: 'test-purchasing', scope: 'purchasing', createdBy: 'test' })
    readKey = r.key
    adminKey = a.key
    purchasingKey = p.key

    const app = createApp()
    server = http.createServer(app)
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    baseUrl = `http://127.0.0.1:${port}`
  })

  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve))
    await closePool()
  })

  test('REST API v1 enforces auth and scope isolation (read vs admin vs purchasing)', async () => {
    // Unauthenticated -> 401
    const unauth = await apiFetch('/api/v1/overview')
    assert.equal(unauth.status, 401)

    // Read-only key -> 200 on read endpoints, 403 on admin write endpoints
    const whoRead = await apiFetch('/api/v1/whoami', { key: readKey })
    assert.equal(whoRead.status, 200)
    assert.equal(whoRead.json.principal.scope, 'read')
    assert.equal(whoRead.json.capabilities.adminWrite, false)

    for (const ep of [
      '/api/v1/overview',
      '/api/v1/schema',
      '/api/v1/rfm/summary',
      '/api/v1/products/rankings',
      '/api/v1/cltv/summary',
      '/api/v1/customers',
      '/api/v1/purchasing/status',
    ]) {
      const res = await apiFetch(ep, { key: readKey })
      assert.equal(res.status, 200, `Expected 200 on ${ep}, got ${res.status}: ${res.text}`)
    }

    // Safe read-only SQL works for SELECT and blocks mutations & auth tables
    const okSql = await apiFetch('/api/v1/query', {
      method: 'POST',
      key: readKey,
      body: { sql: 'SELECT COUNT(*) AS total_orders FROM orders', limit: 10 },
    })
    assert.equal(okSql.status, 200)
    assert.equal(okSql.json.rowCount, 1)

    for (const badSql of [
      'DELETE FROM orders',
      'SELECT * FROM users',
      'SELECT * FROM api_keys',
      'SELECT 1; DROP TABLE orders',
    ]) {
      const bad = await apiFetch('/api/v1/query', { method: 'POST', key: readKey, body: { sql: badSql } })
      assert.equal(bad.status, 400, `Expected 400 for blocked SQL: ${badSql}`)
    }

    // Read key blocked on admin endpoints -> 403
    assert.equal((await apiFetch('/api/v1/admin/users', { key: readKey })).status, 403)
    assert.equal((await apiFetch('/api/v1/admin/api-keys', { method: 'POST', key: readKey, body: { name: 'x', scope: 'read' } })).status, 403)

    // Purchasing key -> 200 on purchasing, 403 on CRM & SQL & admin
    assert.equal((await apiFetch('/api/v1/purchasing/status', { key: purchasingKey })).status, 200)
    assert.equal((await apiFetch('/api/v1/purchasing/reports/summary', { key: purchasingKey })).status, 200)
    assert.equal((await apiFetch('/api/v1/customers', { key: purchasingKey })).status, 403)
    assert.equal((await apiFetch('/api/v1/overview', { key: purchasingKey })).status, 403)
    assert.equal((await apiFetch('/api/v1/query', { method: 'POST', key: purchasingKey, body: { sql: 'SELECT 1' } })).status, 403)

    // Admin key -> can create & revoke API keys, and revoked key immediately fails with 401
    const created = await apiFetch('/api/v1/admin/api-keys', {
      method: 'POST',
      key: adminKey,
      body: { name: 'temp-key', scope: 'read' },
    })
    assert.equal(created.status, 200)
    assert.ok(created.json.key.startsWith('mp_ro_'))

    const checkTemp = await apiFetch('/api/v1/whoami', { key: created.json.key })
    assert.equal(checkTemp.status, 200)

    const revoked = await apiFetch(`/api/v1/admin/api-keys/${created.json.id}`, {
      method: 'DELETE',
      key: adminKey,
    })
    assert.equal(revoked.status, 200)
    assert.equal(revoked.json.is_active, 0)

    const afterRevoke = await apiFetch('/api/v1/whoami', { key: created.json.key })
    assert.equal(afterRevoke.status, 401)
  })

  test('MCP Streamable HTTP exposes scope-filtered tools and preview-first admin writes', async () => {
    // Unauthenticated POST /mcp -> 401
    const unauth = await apiFetch('/mcp', {
      method: 'POST',
      body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    })
    assert.equal(unauth.status, 401)

    // Purchasing scope -> ONLY purchasing tools
    const pur = await connectMcp(purchasingKey)
    try {
      const { tools } = await pur.client.listTools()
      const names = tools.map(t => t.name).sort()
      assert.deepEqual(names, ['get_purchasing_report', 'get_purchasing_status'])
      const statusRes = await pur.client.callTool({ name: 'get_purchasing_status', arguments: {} })
      assert.ok(!statusRes.isError)
    } finally {
      await pur.client.close()
    }

    // Read scope -> read tools + query_readonly, ZERO admin_* tools
    const ro = await connectMcp(readKey)
    try {
      const { tools } = await ro.client.listTools()
      const names = tools.map(t => t.name)
      assert.ok(names.includes('get_overview'))
      assert.ok(names.includes('query_readonly'))
      assert.ok(names.includes('get_cltv_summary'))
      assert.equal(names.filter(n => n.startsWith('admin_')).length, 0)

      const overview = await ro.client.callTool({ name: 'get_overview', arguments: {} })
      assert.ok(!overview.isError)
      const parsed = JSON.parse(overview.content[0].text)
      assert.equal(parsed.dbInfo.path, 'PostgreSQL')

      const badSql = await ro.client.callTool({ name: 'query_readonly', arguments: { sql: 'SELECT * FROM users' } })
      assert.equal(badSql.isError, true)
    } finally {
      await ro.client.close()
    }

    // Admin scope -> read tools + admin_* tools with apply preview guard
    const adm = await connectMcp(adminKey)
    try {
      const { tools } = await adm.client.listTools()
      const names = tools.map(t => t.name)
      assert.ok(names.includes('admin_manage_api_keys'))
      assert.ok(names.includes('admin_set_kpi_target'))

      const preview = await adm.client.callTool({
        name: 'admin_manage_api_keys',
        arguments: { action: 'create', name: 'mcp-preview-only', scope: 'read', apply: false },
      })
      assert.ok(!preview.isError)
      const previewJson = JSON.parse(preview.content[0].text)
      assert.equal(previewJson.preview, true)

      const applied = await adm.client.callTool({
        name: 'admin_manage_api_keys',
        arguments: { action: 'create', name: 'mcp-created-key', scope: 'read', apply: true },
      })
      assert.ok(!applied.isError)
      const appliedJson = JSON.parse(applied.content[0].text)
      assert.ok(appliedJson.key.startsWith('mp_ro_'))
    } finally {
      await adm.client.close()
    }
  })

  test('Security hardening: blocks RPC file-path bypass, dangerous PG functions, sets headers, validates users', async () => {
    // Upload & export channels cannot be invoked directly via /api/:channel
    const bypassRead = await apiFetch('/api/import:parsePreview', {
      method: 'POST',
      body: { args: ['/etc/passwd'] },
    })
    assert.equal(bypassRead.status, 400)

    const bypassWrite = await apiFetch('/api/customers:exportXlsx', {
      method: 'POST',
      body: { args: [{}, '/tmp/evil.xlsx'] },
    })
    assert.equal(bypassWrite.status, 400)

    // Security headers present & x-powered-by absent
    const headerRes = await fetch(`${baseUrl}/api/v1/whoami`, {
      headers: { Authorization: `Bearer ${readKey}` },
    })
    assert.equal(headerRes.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(headerRes.headers.get('x-frame-options'), 'DENY')
    assert.equal(headerRes.headers.get('cache-control'), 'no-store')
    assert.equal(headerRes.headers.get('x-powered-by'), null)

    // Dangerous PG functions & system catalogs blocked in query_readonly
    for (const sql of [
      "SELECT pg_read_file('/etc/passwd')",
      'SELECT pg_sleep(1)',
      'SELECT * FROM pg_roles',
    ]) {
      const r = await apiFetch('/api/v1/query', { method: 'POST', key: readKey, body: { sql } })
      assert.equal(r.status, 400, `Expected 400 for dangerous SQL: ${sql}`)
    }

    // Invalid user role / short password rejected
    const badRole = await apiFetch('/api/v1/admin/users', {
      method: 'POST',
      key: adminKey,
      body: { name: 'Bad', username: 'baduser', password: 'password123', role: 'SuperAdmin' },
    })
    assert.ok(badRole.json?.error)

    const badPass = await apiFetch('/api/v1/admin/users', {
      method: 'POST',
      key: adminKey,
      body: { name: 'Short', username: 'shortpw', password: '123', role: 'Staff' },
    })
    assert.ok(badPass.json?.error)
  })

  test('CRM & CS Action Todos via MCP (auto-segment) + strict role isolation (CS vs Admin/Staff vs Purchasing)', async () => {
    // 1. Purchasing API key is blocked from /api/v1/todos and MCP purchasing has zero todo tools
    const purTodo = await apiFetch('/api/v1/todos', { key: purchasingKey })
    assert.equal(purTodo.status, 403)

    const purMcp = await connectMcp(purchasingKey)
    try {
      const purTools = await purMcp.client.listTools()
      const purNames = purTools.tools.map(t => t.name)
      assert.ok(!purNames.includes('list_todos'))
      assert.ok(!purNames.includes('admin_create_todo'))
    } finally {
      await purMcp.transport.close()
    }

    // 2. Create CS users & Staff user via admin API (idempotent cleanup first)
    await query("DELETE FROM users WHERE username IN ('cs_satu', 'cs_dua', 'staff_crm')")
    await apiFetch('/api/v1/admin/users', {
      method: 'POST',
      key: adminKey,
      body: { name: 'CS Satu', username: 'cs_satu', password: 'password123', role: 'CS' },
    })
    await apiFetch('/api/v1/admin/users', {
      method: 'POST',
      key: adminKey,
      body: { name: 'CS Dua', username: 'cs_dua', password: 'password123', role: 'CS' },
    })
    await apiFetch('/api/v1/admin/users', {
      method: 'POST',
      key: adminKey,
      body: { name: 'Staff CRM', username: 'staff_crm', password: 'password123', role: 'Staff' },
    })

    // 3. MCP admin_create_todo preview (apply: false) + apply (apply: true) with inline segment
    const todoPayload = {
      title: 'Follow up pelanggan Amura belum repeat',
      description: 'Hubungi via WhatsApp dengan penawaran voucher repeat.',
      analysis_summary: 'Ditemukan pelanggan Amura aktif yang perlu follow-up.',
      category: 'retention',
      priority: 'high',
      brand: 'Amura',
      assigned_to: 'cs_satu',
      due_date: '2026-12-20',
      segment: {
        name: 'AI: Amura Target Followup',
        logic: 'AND',
        conditions: [{ field: 'brand_bought', operator: 'in', value: ['Amura'] }],
      },
    }

    let created
    const adminMcp = await connectMcp(adminKey)
    try {
      const prevRes = await adminMcp.client.callTool({
        name: 'admin_create_todo',
        arguments: { ...todoPayload, apply: false },
      })
      const prevJson = JSON.parse(prevRes.content[0].text)
      assert.equal(prevJson.preview, true)
      assert.ok(prevJson.segmentPreview)

      const applyRes = await adminMcp.client.callTool({
        name: 'admin_create_todo',
        arguments: { ...todoPayload, apply: true },
      })
      created = JSON.parse(applyRes.content[0].text)
      assert.equal(created.ok, true)
      assert.equal(created.todo.source, 'mcp')
      assert.equal(created.todo.assigned_to, 'cs_satu')
      assert.ok(created.todo.segment_id)
      assert.equal(created.todo.segment.name, 'AI: Amura Target Followup')
    } finally {
      await adminMcp.transport.close()
    }

    // Also create a general todo (assigned_to: '') and a todo assigned to cs_dua
    await apiFetch('/api/v1/admin/todos', {
      method: 'POST',
      key: adminKey,
      body: { title: 'Todo Umum Semua CS', assigned_to: '', priority: 'medium' },
    })
    const csDuaTodoRes = await apiFetch('/api/v1/admin/todos', {
      method: 'POST',
      key: adminKey,
      body: { title: 'Todo Khusus CS Dua', assigned_to: 'cs_dua', priority: 'low' },
    })
    const csDuaTodoId = csDuaTodoRes.json.todo.id

    // Helper for session RPC calls
    async function loginSession(username, password) {
      const r = await fetch(`${baseUrl}/api/auth%3Alogin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ args: [username, password, false] }),
      })
      const j = await r.json()
      assert.equal(j.ok, true, `Login failed for ${username}`)
      return j.rememberToken
    }
    async function rpc(channel, args, token) {
      const r = await fetch(`${baseUrl}/api/${encodeURIComponent(channel)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Token': token },
        body: JSON.stringify({ args }),
      })
      return { status: r.status, json: await r.json() }
    }

    const cs1Token = await loginSession('cs_satu', 'password123')
    const staffToken = await loginSession('staff_crm', 'password123')
    const purToken = await loginSession('purchasing', 'Purchasing1')

    // 5. Purchasing session is strictly blocked (403)
    const purRpc = await rpc('todos:list', [{}], purToken)
    assert.equal(purRpc.status, 403)

    // 6. CS Satu sees ONLY own todo + general todo (2 items), NOT cs_dua's todo
    const cs1List = await rpc('todos:list', [{}], cs1Token)
    assert.equal(cs1List.status, 200)
    const cs1Titles = cs1List.json.map(t => t.title)
    assert.ok(cs1Titles.includes('Follow up pelanggan Amura belum repeat'))
    assert.ok(cs1Titles.includes('Todo Umum Semua CS'))
    assert.ok(!cs1Titles.includes('Todo Khusus CS Dua'))

    // 7. CS Satu can update own todo status to 'done', but CANNOT update cs_dua's todo or delete
    const cs1Done = await rpc('todos:update', [created.todo.id, { status: 'done', completion_note: 'Sudah dihubungi semua' }], cs1Token)
    assert.equal(cs1Done.status, 200)
    assert.equal(cs1Done.json.todo.status, 'done')
    assert.equal(cs1Done.json.todo.completed_by, 'cs_satu')

    const cs1ForbiddenEdit = await rpc('todos:update', [csDuaTodoId, { status: 'done' }], cs1Token)
    assert.equal(cs1ForbiddenEdit.status, 403)

    const cs1ForbiddenDelete = await rpc('todos:delete', [created.todo.id], cs1Token)
    assert.equal(cs1ForbiddenDelete.status, 403)

    // 8. Staff sees ALL 3 todos and can delete
    const staffList = await rpc('todos:list', [{}], staffToken)
    assert.equal(staffList.status, 200)
    assert.equal(staffList.json.length, 3)

    // 9. MCP list_todos & get_todo_stats work for read scope
    const readMcp = await connectMcp(readKey)
    try {
      const statsRes = await readMcp.client.callTool({ name: 'get_todo_stats', arguments: {} })
      const statsJson = JSON.parse(statsRes.content[0].text)
      assert.equal(statsJson.total, 3)
      assert.equal(statsJson.done, 1)
    } finally {
      await readMcp.transport.close()
    }
  })
})
