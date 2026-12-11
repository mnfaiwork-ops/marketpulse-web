require('dotenv').config()
const fs = require('fs')
const os = require('os')
const path = require('path')
const express = require('express')
const cookieParser = require('cookie-parser')
const multer = require('multer')
const { initDb } = require('./db/init')
const { ops } = require('./ops')
const {
  SESSION_COOKIE,
  isAllowed,
  resolveRequestUser,
  setSessionCookie,
  clearSessionCookie,
} = require('./auth')
const { createApiV1Router } = require('./routes/apiV1')
const { mountMcpEndpoint } = require('./mcp/server')

const UPLOAD_DIR = path.join(os.tmpdir(), 'marketpulse-web-uploads')
fs.mkdirSync(UPLOAD_DIR, { recursive: true })

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 150 * 1024 * 1024, files: 1 },
})

const EXPORT_CHANNELS = new Set([
  'customers:exportXlsx',
  'segments:exportXlsx',
  'followup:exportXlsx',
  'redemption:exportXlsx',
  'products:exportSkuUnitsXlsx',
  'export:onboardingXlsx',
  'report:generatePdf',
  'report:exportRepeatRevenueXlsx',
  'report:exportMarketplaceWeeklyXlsx',
  'report:exportCsPerformanceXlsx',
])

const UPLOAD_CHANNELS = new Set([
  'import:parsePreview',
  'import:parseAndInsert',
  'columnMapping:test',
  'retention:importMpRetention',
])

const ALLOWED_UPLOAD_EXTS = {
  'import:parsePreview': new Set(['.xlsx', '.xls', '.csv']),
  'import:parseAndInsert': new Set(['.xlsx', '.xls', '.csv']),
  'columnMapping:test': new Set(['.xlsx', '.xls', '.csv']),
  'retention:importMpRetention': new Set(['.db', '.sqlite', '.sqlite3']),
}

function createRateLimiter({ windowMs, max }) {
  const hits = new Map()
  return {
    isBlocked(key) {
      const now = Date.now()
      const list = (hits.get(key) || []).filter(ts => now - ts < windowMs)
      if (list.length === 0) hits.delete(key)
      else hits.set(key, list)
      return list.length >= max
    },
    recordFailure(key) {
      const now = Date.now()
      const list = (hits.get(key) || []).filter(ts => now - ts < windowMs)
      list.push(now)
      hits.set(key, list)
    },
    reset(key) {
      hits.delete(key)
    },
  }
}

function clientIp(req) {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

function safeServerError(err) {
  return process.env.NODE_ENV === 'production'
    ? 'Terjadi kesalahan internal server.'
    : (err?.message || 'Internal server error')
}

function createApp() {
  const app = express()
  app.disable('x-powered-by')
  if (process.env.TRUST_PROXY) {
    app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1)
  }

  const loginLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 15 })

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (req.path.startsWith('/api/') || req.path === '/mcp') {
      res.setHeader('Cache-Control', 'no-store')
    }
    next()
  })

  app.use(cookieParser())
  app.use(express.json({ limit: '20mb' }))

  // CSRF Origin check for cookie-authenticated state-changing requests.
  app.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next()
    const hasBearerOrApiKey = Boolean(req.headers.authorization || req.headers['x-api-key'])
    if (hasBearerOrApiKey || !req.cookies?.[SESSION_COOKIE]) return next()
    const origin = req.headers.origin
    if (!origin) return next()
    try {
      const originHost = new URL(origin).host
      if (originHost !== req.headers.host) {
        return res.status(403).json({ error: 'Cross-origin request ditolak.' })
      }
    } catch {
      return res.status(403).json({ error: 'Origin header tidak valid.' })
    }
    return next()
  })

  app.get('/api/health', (_req, res) => res.json({ ok: true }))

  // REST API v1 and Streamable HTTP MCP server (API Key or session auth).
  app.use('/api/v1', createApiV1Router())
  mountMcpEndpoint(app)

  // File upload endpoints: receive multipart file, validate extension, run op, remove temp file.
  app.post('/api/upload/:channel', upload.single('file'), async (req, res) => {
    const channel = decodeURIComponent(req.params.channel)
    const tmpFile = req.file?.path
    try {
      const user = await resolveRequestUser(req)
      const check = isAllowed(user, channel)
      if (!check.ok) return res.status(check.status).json({ error: check.error })
      if (!UPLOAD_CHANNELS.has(channel) || !ops[channel]) {
        return res.status(404).json({ error: `Unknown upload channel: ${channel}` })
      }
      if (!tmpFile) return res.status(400).json({ error: 'File belum dipilih.' })

      const ext = path.extname(req.file.originalname || '').toLowerCase()
      const allowedExts = ALLOWED_UPLOAD_EXTS[channel]
      if (allowedExts && !allowedExts.has(ext)) {
        return res.status(400).json({ error: `Ekstensi file tidak didukung: ${ext || '(kosong)'}.` })
      }

      const args = req.body?.args ? JSON.parse(req.body.args) : []
      let result
      if (channel === 'columnMapping:test') {
        result = await ops[channel](args[0], tmpFile)
      } else {
        result = await ops[channel](tmpFile, ...args)
      }
      return res.json(result)
    } catch (e) {
      console.error(`Upload ${channel} error:`, e)
      return res.status(500).json({ error: safeServerError(e) })
    } finally {
      if (tmpFile) { try { fs.unlinkSync(tmpFile) } catch {} }
    }
  })

  // Export endpoints: generate XLSX or PDF into server-controlled temp file and stream download.
  app.post('/api/export/:channel', async (req, res) => {
    const channel = decodeURIComponent(req.params.channel)
    const isPdf = channel === 'report:generatePdf'
    const ext = isPdf ? 'pdf' : 'xlsx'
    const outPath = path.join(UPLOAD_DIR, `export-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`)
    try {
      const user = await resolveRequestUser(req)
      const check = isAllowed(user, channel)
      if (!check.ok) return res.status(check.status).json({ error: check.error })
      if (!EXPORT_CHANNELS.has(channel) || !ops[channel]) {
        return res.status(404).json({ error: `Unknown export channel: ${channel}` })
      }

      const args = Array.isArray(req.body?.args) ? req.body.args : []
      const result = await ops[channel](...args, outPath)
      if (result && result.error) return res.status(400).json(result)
      if (!fs.existsSync(outPath)) return res.status(500).json({ error: 'File export gagal dibuat.' })

      const filename = `marketpulse-${channel.replace(/[^a-z0-9]+/gi, '-')}-${new Date().toISOString().slice(0, 10)}.${ext}`
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
      res.setHeader('Content-Type', isPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      const stream = fs.createReadStream(outPath)
      stream.on('close', () => { try { fs.unlinkSync(outPath) } catch {} })
      stream.pipe(res)
    } catch (e) {
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath) } catch {}
      console.error(`Export ${channel} error:`, e)
      return res.status(500).json({ error: safeServerError(e) })
    }
  })

  // Generic JSON RPC channel handler. Upload/export channels are blocked here so
  // callers cannot supply arbitrary server filesystem paths.
  app.post('/api/:channel', async (req, res) => {
    const channel = decodeURIComponent(req.params.channel)
    try {
      if (UPLOAD_CHANNELS.has(channel) || EXPORT_CHANNELS.has(channel)) {
        return res.status(400).json({ error: 'Gunakan endpoint /api/upload atau /api/export untuk channel ini.' })
      }

      const user = await resolveRequestUser(req)
      const check = isAllowed(user, channel)
      if (!check.ok) return res.status(check.status).json({ error: check.error })

      const fn = ops[channel]
      if (!fn) return res.status(404).json({ error: `Unknown channel: ${channel}` })

      const args = Array.isArray(req.body?.args) ? req.body.args : []
      if (channel === 'auth:login') {
        const key = `${clientIp(req)}:${String(args[0] || '').toLowerCase()}`
        if (loginLimiter.isBlocked(key)) {
          return res.status(429).json({ ok: false, error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.' })
        }
        const result = await fn(...args)
        if (result?.ok && result.rememberToken) {
          loginLimiter.reset(key)
          setSessionCookie(res, result.rememberToken, Boolean(args[2]))
        } else {
          loginLimiter.recordFailure(key)
        }
        return res.json(result)
      }

      if (channel === 'auth:resume' && !args[0] && req.cookies?.mp_session) {
        args[0] = req.cookies.mp_session
      }
      let result
      if (channel === 'todos:list') result = await fn(args[0] || {}, user)
      else if (channel === 'todos:get') result = await fn(args[0], user)
      else if (channel === 'todos:stats' || channel === 'todos:assignees') result = await fn(user)
      else if (channel === 'todos:create') result = await fn(args[0] || {}, user)
      else if (channel === 'todos:update') result = await fn(args[0], args[1] || {}, user)
      else if (channel === 'todos:delete') result = await fn(args[0], user)
      else result = await fn(...args)

      if (channel === 'auth:forget') {
        clearSessionCookie(res)
      }

      return res.json(result === undefined ? null : result)
    } catch (e) {
      if (e?.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
        return res.status(e.statusCode).json({ error: e.message })
      }
      console.error(`Channel ${channel} error:`, e)
      return res.status(500).json({ error: safeServerError(e) })
    }
  })

  // Serve built React frontend in production.
  const distDir = path.join(__dirname, '..', 'dist-react')
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, {
      setHeaders(res, filePath) {
        const name = path.basename(filePath)
        // The worker and the HTML shell must revalidate on every load, or a
        // phone keeps running last week's build. Hashed /assets/ files can
        // cache as usual.
        if (name === 'sw.js') {
          res.setHeader('Cache-Control', 'no-cache')
          res.setHeader('Service-Worker-Allowed', '/')
        } else if (name === 'index.html') {
          res.setHeader('Cache-Control', 'no-cache')
        } else if (name.endsWith('.webmanifest')) {
          res.setHeader('Content-Type', 'application/manifest+json')
        }
      },
    }))
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }

  return app
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3100)
  initDb()
    .then(() => {
      const app = createApp()
      app.listen(port, () => {
        console.log(`MarketPulse Web server listening on http://localhost:${port}`)
      })
    })
    .catch((err) => {
      console.error('Failed to start MarketPulse Web server:', err)
      process.exit(1)
    })
}

module.exports = { createApp }
