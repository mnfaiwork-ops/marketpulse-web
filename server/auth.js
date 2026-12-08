const users = require('./db/users')

const SESSION_COOKIE = 'mp_session'

const PUBLIC_CHANNELS = new Set([
  'auth:login',
  'auth:resume',
  'auth:forget',
  'app:getVersion',
  'app:getMode',
])

// Strict allowlist for the Purchasing role: zero access to customer PII,
// CRM orders, onboarding, follow-up, segments, or admin channels.
const PURCHASING_ALLOWED_CHANNELS = new Set([
  ...PUBLIC_CHANNELS,
  'purchasing:status',
  'purchasing:report',
])

const ADMIN_ONLY_CHANNELS = new Set([
  'admin:deleteAllData',
  'users:list',
  'users:create',
  'users:update',
  'users:delete',
  'apiKeys:list',
  'apiKeys:create',
  'apiKeys:revoke',
  'columnMapping:update',
  'columnMapping:reset',
  'retention:importMpRetention',
  'kpi:addTarget',
  'kpi:applyTemplate',
  'report:saveMarketplaceTarget',
  'report:saveMarketplaceWeeks',
  'report:toggleMarketplaceWeek',
  'report:saveVoucherTarget',
  'redemption:saveSettings',
  'csData:setMachineLabel',
])

function isAllowed(user, channel) {
  if (PUBLIC_CHANNELS.has(channel)) return { ok: true }
  if (!user) return { ok: false, status: 401, error: 'Sesi belum login.' }
  if (user.role === 'Purchasing' && !PURCHASING_ALLOWED_CHANNELS.has(channel)) {
    return { ok: false, status: 403, error: 'Akses ditolak untuk role Purchasing.' }
  }
  if (ADMIN_ONLY_CHANNELS.has(channel) && user.role !== 'Admin') {
    return { ok: false, status: 403, error: 'Akses ditolak. Hanya Admin.' }
  }
  return { ok: true }
}

async function resolveRequestUser(req) {
  const token = req.cookies?.[SESSION_COOKIE] || req.headers['x-session-token']
  if (!token) return null
  const res = await users.resumeSession(token)
  return res.ok ? res.user : null
}

function setSessionCookie(res, token, remember = false) {
  const maxAge = (remember ? 30 : 1) * 24 * 60 * 60 * 1000
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge,
    path: '/',
  })
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/' })
}

module.exports = {
  SESSION_COOKIE,
  PUBLIC_CHANNELS,
  PURCHASING_ALLOWED_CHANNELS,
  ADMIN_ONLY_CHANNELS,
  isAllowed,
  resolveRequestUser,
  setSessionCookie,
  clearSessionCookie,
}
