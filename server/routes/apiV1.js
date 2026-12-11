const express = require('express')
const { ops } = require('../ops')
const { requireApiAuth } = require('../apiAuth')
const { executeReadonlySql, getSchemaCatalog } = require('../db/readonlyQuery')

function numParam(val) {
  if (val === undefined || val === null || val === '') return undefined
  const n = Number(val)
  return Number.isFinite(n) ? n : undefined
}

function queryParams(q) {
  const out = {}
  for (const [k, v] of Object.entries(q || {})) {
    if (v === undefined || v === '') continue
    if (['page', 'pageSize', 'limit', 'year', 'month', 'isNew', 'shopeeMaxDays'].includes(k)) {
      const n = numParam(v)
      out[k] = n !== undefined ? n : v
    } else {
      out[k] = v
    }
  }
  return out
}

function wrap(fn) {
  return async (req, res) => {
    try {
      const data = await fn(req, res)
      if (!res.headersSent) res.json(data === undefined ? null : data)
    } catch (err) {
      const status = err.statusCode || (err.message && /tidak valid|dilarang|tidak boleh kosong|tidak dikenal/i.test(err.message) ? 400 : 500)
      if (status >= 500) console.error(`API v1 ${req.method} ${req.originalUrl} error:`, err)
      const message = status >= 500 && process.env.NODE_ENV === 'production'
        ? 'Terjadi kesalahan internal server.'
        : err.message
      if (!res.headersSent) res.status(status).json({ error: message })
    }
  }
}

function createApiV1Router() {
  const router = express.Router()

  // Discovery / auth check (any valid scope).
  router.get('/whoami', requireApiAuth('purchasing'), (req, res) => {
    res.json({
      ok: true,
      principal: req.apiPrincipal,
      capabilities: {
        purchasing: true,
        crmRead: req.apiPrincipal.scope === 'read' || req.apiPrincipal.scope === 'admin',
        readonlySql: req.apiPrincipal.scope === 'read' || req.apiPrincipal.scope === 'admin',
        adminWrite: req.apiPrincipal.scope === 'admin',
      },
    })
  })

  // --- Purchasing (accessible by purchasing, read, admin; zero PII) ---
  router.get('/purchasing/status', requireApiAuth('purchasing'), wrap(() => ops['purchasing:status']()))
  router.get('/purchasing/reports/:name', requireApiAuth('purchasing'), wrap((req) =>
    ops['purchasing:report'](req.params.name)
  ))

  // --- System & Schema Overview (read, admin) ---
  router.get('/schema', requireApiAuth('read'), wrap(() => getSchemaCatalog()))
  router.get('/overview', requireApiAuth('read'), wrap(async () => {
    const [dbInfo, retentionStatus, cltvRefreshedAt, uploadLogs] = await Promise.all([
      ops['db:info'](),
      ops['retention:getStatus'](),
      ops['cltv:getRefreshedAt'](),
      ops['uploadLog:list'](),
    ])
    return {
      dbInfo,
      retentionStatus,
      cltvRefreshedAt,
      recentUploads: (uploadLogs || []).slice(0, 20),
    }
  }))

  // --- Safe Read-Only SQL (read, admin) ---
  router.post('/query', requireApiAuth('read'), wrap((req) => {
    const { sql, limit } = req.body || {}
    return executeReadonlySql(sql, limit)
  }))

  // --- Customers & Orders ---
  router.get('/customers', requireApiAuth('read'), wrap((req) => ops['customers:list'](queryParams(req.query))))
  router.get('/customers/:id', requireApiAuth('read'), wrap(async (req) => {
    const id = Number(req.params.id)
    const [customer, orders] = await Promise.all([
      ops['customers:get'](id),
      ops['orders:listByCustomer'](id),
    ])
    if (!customer) {
      const err = new Error(`Customer #${id} tidak ditemukan.`)
      err.statusCode = 404
      throw err
    }
    return { customer, orders }
  }))
  router.get('/customers/:id/orders', requireApiAuth('read'), wrap((req) =>
    ops['orders:listByCustomer'](Number(req.params.id))
  ))

  // --- RFM & Segments ---
  router.get('/rfm/summary', requireApiAuth('read'), wrap((req) =>
    ops['rfm:getSegmentSummary'](queryParams(req.query))
  ))
  router.get('/segments', requireApiAuth('read'), wrap(() => ops['segments:list']()))
  router.get('/segments/field-options/:fieldId', requireApiAuth('read'), wrap((req) =>
    ops['segments:getFieldOptions'](req.params.fieldId)
  ))
  router.post('/segments/preview', requireApiAuth('read'), wrap((req) => {
    const { conditions = [], logic = 'AND' } = req.body || {}
    return ops['segments:preview'](conditions, logic)
  }))
  router.post('/segments/matching', requireApiAuth('read'), wrap((req) => {
    const { conditions = [], logic = 'AND' } = req.body || {}
    return ops['segments:getMatching'](conditions, logic)
  }))

  // --- Products ---
  router.get('/products/rankings', requireApiAuth('read'), wrap((req) =>
    ops['products:getRankings'](queryParams(req.query))
  ))
  router.get('/products/daily-units', requireApiAuth('read'), wrap((req) =>
    ops['products:getDailyUnits'](queryParams(req.query))
  ))
  router.get('/products/sku-units', requireApiAuth('read'), wrap((req) =>
    ops['products:getSkuUnits'](queryParams(req.query))
  ))

  // --- CLTV ---
  router.get('/cltv/summary', requireApiAuth('read'), wrap(async () => {
    const [hasData, refreshedAt, earliestCohort, statusCounts, concentration, orderSteps] = await Promise.all([
      ops['cltv:hasData'](),
      ops['cltv:getRefreshedAt'](),
      ops['cltv:getEarliestCohortMonth'](),
      ops['cltv:getStatusCounts'](),
      ops['cltv:getConcentration'](),
      ops['cltv:getOrderSteps'](),
    ])
    return { hasData, refreshedAt, earliestCohort, statusCounts, concentration, orderSteps }
  }))
  router.get('/cltv/cohort-trend', requireApiAuth('read'), wrap(() => ops['cltv:getCohortTrend']()))
  router.get('/cltv/quality', requireApiAuth('read'), wrap((req) =>
    ops['cltv:getQualityByGroup'](req.query.dim || 'brand')
  ))
  router.get('/cltv/survival', requireApiAuth('read'), wrap((req) =>
    ops['cltv:getSurvival'](req.query.fromMonth || null, req.query.toMonth || null)
  ))
  router.get('/cltv/simulator', requireApiAuth('read'), wrap((req) =>
    ops['cltv:getSimulatorInputs'](req.query.fromMonth || null, req.query.toMonth || null)
  ))

  // --- Onboarding & Follow-Up ---
  router.get('/onboarding/summary', requireApiAuth('read'), wrap((req) =>
    ops['onboarding:getSummary'](queryParams(req.query))
  ))
  router.get('/onboarding/list', requireApiAuth('read'), wrap((req) =>
    ops['onboarding:getList'](queryParams(req.query))
  ))
  router.get('/onboarding/priority-counts', requireApiAuth('read'), wrap((req) =>
    ops['onboarding:getPriorityCounts'](queryParams(req.query))
  ))
  router.get('/onboarding/graduated', requireApiAuth('read'), wrap((req) =>
    ops['onboarding:getGraduatedList'](queryParams(req.query))
  ))
  router.get('/onboarding/contact-history', requireApiAuth('read'), wrap((req) =>
    ops['onboarding:getContactHistory'](queryParams(req.query))
  ))
  router.get('/followup', requireApiAuth('read'), wrap((req) =>
    ops['followup:list'](queryParams(req.query))
  ))

  // --- Repeat Revenue & Retention Reports ---
  router.get('/reports/repeat-revenue/daily', requireApiAuth('read'), wrap((req) => {
    const params = queryParams(req.query)
    if (req.query.mode === 'single') return ops['report:getDailyRepeatRevenue'](params)
    return ops['report:getDailyRepeatRevenueBoth'](params)
  }))
  router.get('/reports/repeat-revenue/mom', requireApiAuth('read'), wrap((req) =>
    ops['report:getRepeatRevenueMoM'](queryParams(req.query))
  ))
  router.get('/reports/repeat-revenue/months', requireApiAuth('read'), wrap((req) =>
    ops['report:getAvailableMonths'](queryParams(req.query))
  ))
  router.get('/reports/team-activity/mom', requireApiAuth('read'), wrap((req) =>
    ops['report:getTeamActivityMoM'](queryParams(req.query))
  ))
  router.get('/reports/marketplace-weekly', requireApiAuth('read'), wrap((req) =>
    ops['report:getMarketplaceWeekly'](queryParams(req.query))
  ))
  router.get('/reports/voucher-retention', requireApiAuth('read'), wrap((req) =>
    ops['report:getVoucherRetention'](queryParams(req.query))
  ))

  // --- CS Performance & Analytics ---
  router.get('/cs/performance', requireApiAuth('read'), wrap((req) =>
    ops['report:getCsPerformance'](queryParams(req.query))
  ))
  router.get('/cs/analytics/outcome-mix', requireApiAuth('read'), wrap((req) =>
    ops['csAnalytics:outcomeMix'](queryParams(req.query))
  ))
  router.get('/cs/analytics/integrity', requireApiAuth('read'), wrap((req) =>
    ops['csAnalytics:integrity'](queryParams(req.query))
  ))
  router.get('/cs/analytics/hourly', requireApiAuth('read'), wrap((req) =>
    ops['csAnalytics:hourly'](queryParams(req.query))
  ))

  // --- Vouchers, Redemption, Membership & KPI ---
  router.get('/vouchers/date', requireApiAuth('read'), wrap((req) =>
    ops['vouchers:getForDate'](queryParams(req.query))
  ))
  router.get('/vouchers/comparison', requireApiAuth('read'), wrap((req) =>
    ops['vouchers:getComparison'](queryParams(req.query))
  ))
  router.get('/vouchers/retention-series', requireApiAuth('read'), wrap((req) =>
    ops['vouchers:getRetentionSeries'](queryParams(req.query))
  ))
  router.get('/vouchers/period-summary', requireApiAuth('read'), wrap((req) =>
    ops['vouchers:getPeriodSummary'](queryParams(req.query))
  ))
  router.get('/vouchers/range-comparison', requireApiAuth('read'), wrap((req) =>
    ops['vouchers:getRangeComparison'](queryParams(req.query))
  ))
  router.get('/redemption', requireApiAuth('read'), wrap((req) =>
    ops['redemption:get'](queryParams(req.query))
  ))
  router.get('/redemption/settings', requireApiAuth('read'), wrap(() => ops['redemption:getSettings']()))
  router.get('/membership/monthly', requireApiAuth('read'), wrap((req) =>
    ops['membership:monthly'](queryParams(req.query))
  ))
  router.get('/kpi/targets', requireApiAuth('read'), wrap((req) =>
    ops['kpi:listTargets'](queryParams(req.query))
  ))
  router.get('/kpi/resolve', requireApiAuth('read'), wrap((req) =>
    ops['kpi:resolveTargets'](queryParams(req.query))
  ))

  // --- CRM & CS Action Todos (read, admin; strictly blocked for purchasing) ---
  router.get('/todos', requireApiAuth('read'), wrap((req) =>
    ops['todos:list'](queryParams(req.query), req.apiPrincipal)
  ))
  router.get('/todos/stats', requireApiAuth('read'), wrap((req) =>
    ops['todos:stats'](req.apiPrincipal)
  ))
  router.get('/todos/assignees', requireApiAuth('read'), wrap((req) =>
    ops['todos:assignees'](req.apiPrincipal)
  ))
  router.get('/todos/:id', requireApiAuth('read'), wrap(async (req) => {
    const todo = await ops['todos:get'](Number(req.params.id), req.apiPrincipal)
    if (!todo) {
      const err = new Error('Todo tidak ditemukan.')
      err.statusCode = 404
      throw err
    }
    return todo
  }))

  // --- Admin Write Endpoints (scope: admin ONLY) ---
  router.post('/admin/kpi/targets', requireApiAuth('admin'), wrap((req) => ops['kpi:addTarget'](req.body)))
  router.put('/admin/reports/marketplace-weekly/target', requireApiAuth('admin'), wrap((req) =>
    ops['report:saveMarketplaceTarget'](req.body)
  ))
  router.put('/admin/reports/marketplace-weekly/weeks', requireApiAuth('admin'), wrap((req) =>
    ops['report:saveMarketplaceWeeks'](req.body)
  ))
  router.put('/admin/reports/voucher-retention/target', requireApiAuth('admin'), wrap((req) =>
    ops['report:saveVoucherTarget'](req.body)
  ))
  router.put('/admin/redemption/settings', requireApiAuth('admin'), wrap((req) =>
    ops['redemption:saveSettings'](req.body)
  ))
  router.post('/admin/vouchers/upsert', requireApiAuth('admin'), wrap((req) => ops['vouchers:upsert'](req.body)))
  router.post('/admin/membership/upsert', requireApiAuth('admin'), wrap((req) => ops['membership:upsert'](req.body)))
  router.patch('/admin/followup/:id', requireApiAuth('admin'), wrap((req) =>
    ops['followup:update'](Number(req.params.id), req.body)
  ))
  router.patch('/admin/onboarding/checkpoint', requireApiAuth('admin'), wrap((req) =>
    ops['onboarding:updateCheckpoint'](req.body)
  ))

  router.get('/admin/users', requireApiAuth('admin'), wrap(() => ops['users:list']()))
  router.post('/admin/users', requireApiAuth('admin'), wrap((req) => ops['users:create'](req.body)))
  router.patch('/admin/users/:id', requireApiAuth('admin'), wrap((req) =>
    ops['users:update'](Number(req.params.id), req.body)
  ))

  router.get('/admin/api-keys', requireApiAuth('admin'), wrap(() => ops['apiKeys:list']()))
  router.post('/admin/api-keys', requireApiAuth('admin'), wrap((req) =>
    ops['apiKeys:create']({ ...req.body, createdBy: req.apiPrincipal?.name || 'admin' })
  ))
  router.delete('/admin/api-keys/:id', requireApiAuth('admin'), wrap((req) =>
    ops['apiKeys:revoke'](Number(req.params.id))
  ))

  // --- CRM & CS Todos & Segments Write Endpoints (scope: admin ONLY) ---
  router.post('/admin/segments', requireApiAuth('admin'), wrap((req) =>
    ops['segments:save']({
      ...req.body,
      created_by: req.body?.created_by || req.apiPrincipal?.name || 'api',
    })
  ))
  router.post('/admin/todos', requireApiAuth('admin'), wrap((req) =>
    ops['todos:create']({ ...req.body, source: req.body?.source || 'api' }, req.apiPrincipal)
  ))
  router.patch('/admin/todos/:id', requireApiAuth('admin'), wrap((req) =>
    ops['todos:update'](Number(req.params.id), req.body, req.apiPrincipal)
  ))
  router.delete('/admin/todos/:id', requireApiAuth('admin'), wrap((req) =>
    ops['todos:delete'](Number(req.params.id), req.apiPrincipal)
  ))

  return router
}

module.exports = { createApiV1Router }
