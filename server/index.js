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
  limits: { fileSize: 150 * 1024 * 1024 },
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

function createApp() {
  const app = express()
  app.use(cookieParser())
  app.use(express.json({ limit: '20mb' }))

  app.get('/api/health', (_req, res) => res.json({ ok: true }))

  // REST API v1 and Streamable HTTP MCP server (API Key or session auth).
  app.use('/api/v1', createApiV1Router())
  mountMcpEndpoint(app)

  // File upload endpoints: receive multipart file, run op, remove temp file.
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
      return res.status(500).json({ error: e.message })
    } finally {
      if (tmpFile) { try { fs.unlinkSync(tmpFile) } catch {} }
    }
  })

  // Export endpoints: generate XLSX or PDF into temp file and stream download.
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
      return res.status(500).json({ error: e.message })
    }
  })

  // Generic JSON RPC channel handler.
  app.post('/api/:channel', async (req, res) => {
    const channel = decodeURIComponent(req.params.channel)
    try {
      const user = await resolveRequestUser(req)
      const check = isAllowed(user, channel)
      if (!check.ok) return res.status(check.status).json({ error: check.error })

      const fn = ops[channel]
      if (!fn) return res.status(404).json({ error: `Unknown channel: ${channel}` })

      const args = Array.isArray(req.body?.args) ? req.body.args : []
      if (channel === 'auth:resume' && !args[0] && req.cookies?.mp_session) {
        args[0] = req.cookies.mp_session
      }
      const result = await fn(...args)

      if (channel === 'auth:login' && result?.ok && result.rememberToken) {
        setSessionCookie(res, result.rememberToken, Boolean(args[2]))
      } else if (channel === 'auth:forget') {
        clearSessionCookie(res)
      }

      return res.json(result === undefined ? null : result)
    } catch (e) {
      console.error(`Channel ${channel} error:`, e)
      return res.status(500).json({ error: e.message })
    }
  })

  // Serve built React frontend in production.
  const distDir = path.join(__dirname, '..', 'dist-react')
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir))
    app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')))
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
