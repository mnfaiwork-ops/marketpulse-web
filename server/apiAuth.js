const apiKeys = require('./db/apiKeys')
const { resolveRequestUser } = require('./auth')

function extractApiKey(req) {
  const auth = req.headers.authorization || ''
  if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, '').trim()
  const headerKey = req.headers['x-api-key']
  if (typeof headerKey === 'string' && headerKey.trim()) return headerKey.trim()
  return null
}

async function resolveApiPrincipal(req) {
  const rawKey = extractApiKey(req)
  if (rawKey) {
    const keyInfo = await apiKeys.verifyKey(rawKey)
    if (!keyInfo) return { ok: false, status: 401, error: 'API key tidak valid atau sudah dicabut.' }
    return {
      ok: true,
      principal: {
        scope: keyInfo.scope,
        name: keyInfo.name,
        source: keyInfo.source,
        keyId: keyInfo.id,
      },
    }
  }

  // Fallback to logged-in web session (Admin -> admin, Staff -> read, Purchasing -> purchasing).
  const user = await resolveRequestUser(req)
  if (user) {
    const scope = user.role === 'Admin' ? 'admin' : user.role === 'Purchasing' ? 'purchasing' : 'read'
    return {
      ok: true,
      principal: {
        scope,
        name: user.username,
        source: 'session',
        user,
      },
    }
  }

  return { ok: false, status: 401, error: 'Autentikasi diperlukan. Kirim header Authorization: Bearer <API_KEY> atau X-API-Key.' }
}

function canReadCrm(principal) {
  return principal && (principal.scope === 'admin' || principal.scope === 'read')
}

function canReadPurchasing(principal) {
  return principal && (principal.scope === 'admin' || principal.scope === 'read' || principal.scope === 'purchasing')
}

function canWriteAdmin(principal) {
  return principal && principal.scope === 'admin'
}

function requireApiAuth(requiredLevel = 'read') {
  return async (req, res, next) => {
    try {
      const auth = await resolveApiPrincipal(req)
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error })

      const { principal } = auth
      if (requiredLevel === 'admin' && !canWriteAdmin(principal)) {
        return res.status(403).json({ error: 'Akses ditolak. Endpoint ini hanya untuk scope admin (read+write).' })
      }
      if (requiredLevel === 'read' && !canReadCrm(principal)) {
        return res.status(403).json({ error: 'Akses ditolak. Scope purchasing hanya boleh mengakses endpoint /api/v1/purchasing/*.' })
      }
      if (requiredLevel === 'purchasing' && !canReadPurchasing(principal)) {
        return res.status(403).json({ error: 'Akses ditolak.' })
      }

      req.apiPrincipal = principal
      return next()
    } catch (e) {
      console.error('API auth error:', e)
      return res.status(500).json({ error: e.message })
    }
  }
}

module.exports = {
  extractApiKey,
  resolveApiPrincipal,
  canReadCrm,
  canReadPurchasing,
  canWriteAdmin,
  requireApiAuth,
}
