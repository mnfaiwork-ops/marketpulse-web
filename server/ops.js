const XLSX = require('xlsx')
const pkg = require('../package.json')
const { query, queryOne, queryRows } = require('./db/pool')
const customers = require('./db/customers')
const orders = require('./db/orders')
const rfm = require('./db/rfm')
const users = require('./db/users')
const onboarding = require('./db/onboarding')
const segmentsDb = require('./db/segments')
const followupDb = require('./db/followup')
const colMappingDb = require('./db/columnMappings')
const reportsDb = require('./db/reports')
const csPerformanceDb = require('./db/csPerformance')
const csAnalyticsDb = require('./db/csAnalytics')
const repeatRevenueDb = require('./db/repeatRevenue')
const teamActivityDb = require('./db/teamActivity')
const adminDb = require('./db/admin')
const productsDb = require('./db/products')
const vouchersDb = require('./db/vouchers')
const redemptionDb = require('./db/redemption')
const membershipDb = require('./db/membership')
const kpiTargetsDb = require('./db/kpiTargets')
const voucherReport = require('./db/voucherReport')
const cltvEngine = require('./db/cltvEngine')
const cltvQueries = require('./db/cltvQueries')
const purchasingQueries = require('./db/purchasingQueries')
const { parseAndInsert, parsePreview } = require('./db/importParser')
const retentionLedger = require('./db/retentionLedger')
const retentionReport = require('./db/retentionReport')
const apiKeysDb = require('./db/apiKeys')
const todosDb = require('./db/todos')
const xlsxOut = require('../src/utils/exportXlsx')
const { generateReportPdf } = require('../src/utils/pdfReport')

const PURCHASING_REPORT_CACHE = new Map()
const PURCHASING_REPORTS = {
  summary:        () => purchasingQueries.summary(),
  movement:       () => purchasingQueries.movementReport(),
  skuPerformance: () => purchasingQueries.skuPerformance(),
  monthly:        () => purchasingQueries.monthly(),
  skuForecast:    () => purchasingQueries.skuForecast(),
  brandForecast:  () => purchasingQueries.brandForecast(),
}

function invalidateCaches() {
  PURCHASING_REPORT_CACHE.clear()
  if (typeof purchasingQueries.prepareForReports === 'function') purchasingQueries.prepareForReports()
  if (typeof segmentsDb.clearFieldOptionsCache === 'function') segmentsDb.clearFieldOptionsCache()
  if (typeof onboarding.invalidateExpirySweep === 'function') onboarding.invalidateExpirySweep()
}

async function refreshAfterOrdersChanged(label) {
  invalidateCaches()
  try { await rfm.recalculateAll() } catch (e) { console.error(`RFM recalc after ${label}:`, e.message) }
  try { await repeatRevenueDb.recalculateRepeatFlags() } catch (e) { console.error(`Repeat-flag recalc after ${label}:`, e.message) }
  try { await retentionLedger.recalculate() } catch (e) { console.error(`Retention recalc after ${label}:`, e.message) }
  try { await onboarding.enrollCustomers() } catch (e) { console.error(`onboarding.enrollCustomers after ${label}:`, e.message) }
  try { await cltvEngine.refreshCltvSafely() } catch (e) { console.error(`CLTV refresh after ${label}:`, e.message) }
}

async function readSetting(key) {
  const row = await queryOne('SELECT value FROM app_settings WHERE key = $1', [key])
  return row ? row.value : ''
}

const ops = {
  'app:getVersion': () => pkg.version,
  'app:getMode': () => 'crm',

  'auth:login': (username, password, remember) => users.login(username, password, remember),
  'auth:resume': (token) => users.resumeSession(token),
  'auth:forget': (token) => users.forgetSession(token),

  'retention:getStatus': () => retentionLedger.getStatus(),
  'retention:recalculate': () => retentionLedger.recalculate(),
  'retention:importMpRetention': (filePath) => retentionLedger.importFromMpRetention(filePath),
  'report:getMarketplaceWeekly': (params) => retentionReport.getReportModel(params),
  'report:saveMarketplaceTarget': (params) => retentionReport.saveTarget(params),
  'report:saveMarketplaceWeeks': (params) => retentionReport.saveWeekSettings(params),
  'report:toggleMarketplaceWeek': (params) => retentionReport.toggleWeek(params),
  'report:exportMarketplaceWeeklyXlsx': async (params, savePath) => {
    const { exportReportXlsx } = require('./db/retentionReportXlsx')
    return exportReportXlsx(await retentionReport.getExportModel(params), savePath)
  },
  'report:getVoucherRetention': (params) => voucherReport.getVoucherReport(params),
  'report:saveVoucherTarget': (params) => voucherReport.saveVoucherTarget(params),
  'report:markVoucherChecked': (params) => voucherReport.markVoucherChecked(params),

  'admin:deleteAllData': async (platform, confirmedBy) => {
    const res = await adminDb.deleteAllData(platform, confirmedBy)
    invalidateCaches()
    return res
  },

  'products:getRankings': (filters) => productsDb.getRankings(filters),
  'products:getDailyUnits': (filters) => productsDb.getDailyUnits(filters),
  'products:getSkuUnits': (filters) => productsDb.getSkuUnits(filters),
  'products:exportSkuUnitsXlsx': async (filters, savePath) =>
    xlsxOut.exportSkuUnitsXlsx(await productsDb.getSkuUnits(filters), savePath),

  'customers:list': (filters) => customers.list(filters),
  'customers:get': (id) => customers.get(id),
  'customers:exportXlsx': async (filters, savePath) =>
    xlsxOut.exportCustomersXlsx(await customers.exportList(filters), savePath),
  'orders:listByCustomer': (customerId) => orders.listByCustomer(customerId),

  'import:parsePreview': (filePath) => parsePreview(filePath),
  'import:parseAndInsert': async (filePath, brand) => {
    const result = await parseAndInsert(filePath, brand)
    if (!result.error) await refreshAfterOrdersChanged('import')
    return result
  },

  'rfm:recalculateAll': async () => {
    const result = await rfm.recalculateAll()
    try { await repeatRevenueDb.recalculateRepeatFlags() } catch (e) { console.error('Repeat-flag recalc:', e.message) }
    try { await onboarding.enrollCustomers() } catch (e) { console.error('onboarding.enrollCustomers:', e.message) }
    return result
  },
  'rfm:getSegmentSummary': (filters) => rfm.getSegmentSummary(filters),

  'onboarding:getSummary': (params) => onboarding.getSummary(params),
  'onboarding:getList': (params) => onboarding.getList(params),
  'onboarding:getPriorityCounts': (params) => onboarding.getPriorityCounts(params),
  'onboarding:getGraduatedList': (params) => onboarding.getGraduatedList(params),
  'onboarding:updateCheckpoint': (params) => onboarding.updateCheckpoint(params),
  'onboarding:bulkUpdateCheckpoint': (params) => onboarding.bulkUpdateCheckpoint(params),
  'onboarding:getContactHistory': (params) => onboarding.getContactHistory(params),

  'segments:list': () => segmentsDb.list(),
  'segments:save': (data) => segmentsDb.save(data),
  'segments:update': (id, data) => segmentsDb.update(id, data),
  'segments:delete': (id) => segmentsDb.remove(id),
  'segments:preview': (conditions, logic) => segmentsDb.preview(conditions, logic),
  'segments:getMatching': (conditions, logic) => segmentsDb.getMatchingCustomers(conditions, logic),
  'segments:getFieldOptions': (fieldId) => segmentsDb.getFieldOptions(fieldId),
  'segments:countMatching': async (conditions, logic) => (await segmentsDb.getMatchingCustomers(conditions, logic)).length,
  'segments:exportXlsx': async (conditions, logic, savePath) =>
    xlsxOut.exportCustomersXlsx(await segmentsDb.getMatchingCustomers(conditions, logic), savePath),

  'followup:list': (opts) => followupDb.list(opts),
  'followup:update': (id, data) => followupDb.updateStatus(id, data),
  'followup:setSalesInitiative': (id, value) => followupDb.setSalesInitiative(id, value),
  'followup:bulkUpdate': (ids, data) => followupDb.bulkUpdateStatus(ids, data),
  'followup:myMonthCount': (username) => followupDb.myMonthCount(username),
  'followup:countForExport': async (opts) => (await followupDb.getMatchingForExport(opts)).length,
  'followup:exportXlsx': async (opts, savePath) =>
    xlsxOut.exportFollowupXlsx(await followupDb.getMatchingForExport(opts), savePath),

  'vouchers:getForDate': (params) => vouchersDb.getEntriesForDate(params),
  'vouchers:upsert': (params) => vouchersDb.upsertEntries(params),
  'vouchers:getComparison': (params) => vouchersDb.getVoucherComparison(params || {}),
  'vouchers:getRetentionSeries': (params) => vouchersDb.getRetentionSeries(params || {}),
  'vouchers:getPeriodSummary': (params) => vouchersDb.getPeriodSummary(params || {}),
  'vouchers:getRangeComparison': (params) => vouchersDb.getRangeComparison(params || {}),

  'membership:upsert': (params) => membershipDb.upsertMembership(params),
  'membership:monthly': (params) => membershipDb.getMembershipMonthly(params || {}),

  'kpi:listTargets': (params) => kpiTargetsDb.listTargets(params || {}),
  'kpi:addTarget': (params) => kpiTargetsDb.addTarget(params),
  'kpi:resolveTargets': (params) => kpiTargetsDb.resolveTargets(params || {}),
  'kpi:listTemplates': () => kpiTargetsDb.listTemplates(),
  'kpi:applyTemplate': (params) => kpiTargetsDb.applyTemplate(params || {}),

  'redemption:get': (params) => redemptionDb.getRedemption(params || {}),
  'redemption:getSettings': () => redemptionDb.getSettings(),
  'redemption:saveSettings': (settings) => redemptionDb.saveSettings(settings),
  'redemption:exportXlsx': async (params, savePath) =>
    xlsxOut.exportRedemptionXlsx(await redemptionDb.getRedemption(params || {}), savePath),

  'export:onboardingXlsx': async (tab, filters, savePath) => {
    if (tab === 'graduated') return xlsxOut.exportGraduatedXlsx((await onboarding.getGraduatedList({ ...filters, pageSize: 999999 })).rows, savePath)
    if (tab === 'history') return xlsxOut.exportContactHistoryXlsx((await onboarding.getContactHistory({ ...filters, pageSize: 999999 })).rows, savePath)
    return xlsxOut.exportActiveXlsx((await onboarding.getList({ ...filters, pageSize: 999999 })).rows, savePath)
  },

  'report:generatePdf': async (params, filePath) => {
    try {
      const { startDate, endDate, brand, marketplace } = params
      const data = await reportsDb.getOnboardingReportData({ startDate, endDate, brand, marketplace })
      return await generateReportPdf(params, data, filePath)
    } catch (e) {
      return { error: e.message }
    }
  },
  'report:getDailyRepeatRevenue': (params) => repeatRevenueDb.getDailyRepeatRevenue(params),
  'report:getDailyRepeatRevenueBoth': (params) => repeatRevenueDb.getDailyRepeatRevenueBoth(params),
  'report:getRepeatRevenueMoM': (params) => repeatRevenueDb.getRepeatRevenueMoM(params),
  'report:getAvailableMonths': (params) => repeatRevenueDb.getAvailableMonths(params),
  'report:getTeamActivityMoM': (params) => teamActivityDb.getTeamActivityMoM(params),
  'report:exportRepeatRevenueXlsx': async (params, savePath) => {
    const { year, month, brand, marketplace } = params
    const both = await repeatRevenueDb.getDailyRepeatRevenueBoth({ year, month, brand, marketplace })
    return xlsxOut.exportRepeatRevenueXlsx({ marketplaceRows: both.marketplace.rows, oursRows: both.ours.rows }, savePath)
  },
  'report:getCsPerformance': (params) => csPerformanceDb.getCsPerformance(params),
  'report:getCsSelfSummary': (params) => csPerformanceDb.getCsSelfSummary(params || {}),
  'report:exportCsPerformanceXlsx': async (params, savePath) =>
    xlsxOut.exportCsPerformanceXlsx(
      { ...(await csPerformanceDb.getCsPerformance(params)), monthly: await csPerformanceDb.getMonthlyKpi(params) },
      savePath
    ),

  'csAnalytics:outcomeMix': (params) => csAnalyticsDb.getOutcomeMix(params || {}),
  'csAnalytics:integrity': (params) => csAnalyticsDb.getIntegrity(params || {}),
  'csAnalytics:hourly': (params) => csAnalyticsDb.getHourly(params || {}),
  'csAnalytics:attributableFrom': () => csAnalyticsDb.getAttributableFrom(),

  'csData:getMachineLabel': () => readSetting('machine_label'),
  'csData:getLastExportAt': () => readSetting('last_export_at'),
  'csData:setMachineLabel': async (label) => {
    await query(
      `INSERT INTO app_settings (key, value) VALUES ('machine_label', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [String(label || '').trim()]
    )
    return { ok: true }
  },
  'csData:getImportLog': () => queryRows('SELECT * FROM cs_import_log ORDER BY imported_at DESC'),

  'columnMapping:list': (platform) => colMappingDb.list(platform),
  'columnMapping:update': (platform, fieldName, columnHeader) => colMappingDb.update(platform, fieldName, columnHeader),
  'columnMapping:reset': (platform) => colMappingDb.reset(platform),
  'columnMapping:test': async (platform, filePath) => {
    let workbook
    try { workbook = XLSX.readFile(filePath) } catch (e) { return { error: e.message } }

    let headers = []
    if (platform === 'Shopee') {
      if (!workbook.SheetNames.includes('orders')) return { error: 'Sheet "orders" tidak ditemukan. Pastikan file adalah ekspor Shopee.' }
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets['orders'], { header: 1, raw: true })
      headers = (rows[0] || []).map(h => String(h).trim())
    } else {
      if (!workbook.SheetNames.includes('OrderSKUList')) return { error: 'Sheet "OrderSKUList" tidak ditemukan. Pastikan file adalah ekspor TikTok Shop.' }
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets['OrderSKUList'], { header: 1, raw: false })
      headers = (rows[0] || []).map(h => String(h).trim())
    }

    const map = await colMappingDb.getMap(platform)
    const matched = []
    const missing = []
    for (const [field, header] of Object.entries(map)) {
      if (headers.includes(header)) matched.push({ field, header })
      else missing.push({ field, header })
    }
    return { matched, missing, totalHeaders: headers.length }
  },

  'users:list': () => users.list(),
  'users:create': (data) => users.create(data),
  'users:update': (id, data) => users.update(id, data),
  'users:delete': (id) => users.remove(id),

  'apiKeys:list': () => apiKeysDb.listKeys(),
  'apiKeys:create': (data) => apiKeysDb.createKey(data),
  'apiKeys:revoke': (id) => apiKeysDb.revokeKey(id),

  'todos:list': (filters, actor) => todosDb.list(filters || {}, actor),
  'todos:get': (id, actor) => todosDb.getById(id, actor),
  'todos:stats': (actor) => todosDb.stats(actor),
  'todos:assignees': (actor) => todosDb.listAssignees(actor),
  'todos:create': (data, actor) => todosDb.create(data || {}, actor),
  'todos:update': (id, data, actor) => todosDb.update(id, data || {}, actor),
  'todos:delete': (id, actor) => todosDb.remove(id, actor),

  'uploadLog:list': () => queryRows('SELECT * FROM upload_log ORDER BY imported_at DESC'),

  'cltv:ensureFresh': () => cltvEngine.ensureCltvFresh(),
  'cltv:refresh': () => cltvEngine.refreshCltv(),
  'cltv:getRefreshedAt': () => cltvEngine.getCltvRefreshedAt(),
  'cltv:hasData': () => cltvQueries.hasCltvData(),
  'cltv:getCohortTrend': () => cltvQueries.getCohortTrend(),
  'cltv:getStatusCounts': () => cltvQueries.getStatusCounts(),
  'cltv:getConcentration': () => cltvQueries.getConcentration(),
  'cltv:getSimulatorInputs': (fromMonth, toMonth) => cltvQueries.getSimulatorInputs(fromMonth, toMonth),
  'cltv:getSurvival': (fromMonth, toMonth) => cltvQueries.getSurvival(fromMonth, toMonth),
  'cltv:getOrderSteps': () => cltvQueries.getOrderSteps(),
  'cltv:getEarliestCohortMonth': () => cltvQueries.getEarliestCohortMonth(),
  'cltv:getQualityByGroup': (dim) => cltvQueries.getQualityByGroup(dim),

  'purchasing:status': async () => {
    const meta = await queryOne('SELECT * FROM pur_meta')
    return { hasData: !!(meta && meta.orders > 0), meta }
  },
  'purchasing:report': async (name) => {
    const fn = PURCHASING_REPORTS[name]
    if (!fn) throw new Error('Laporan Purchasing tidak dikenal: ' + name)
    if (PURCHASING_REPORT_CACHE.has(name)) return PURCHASING_REPORT_CACHE.get(name)
    const data = await fn()
    PURCHASING_REPORT_CACHE.set(name, data)
    return data
  },

  'db:info': async () => {
    const [sizeRow, lastImport, custRow, ordRow] = await Promise.all([
      queryOne('SELECT pg_database_size(current_database()) AS size'),
      queryOne('SELECT imported_at FROM upload_log ORDER BY imported_at DESC LIMIT 1'),
      queryOne('SELECT COUNT(*) AS c FROM customers'),
      queryOne('SELECT COUNT(*) AS c FROM orders'),
    ])
    return {
      path: 'PostgreSQL',
      size: sizeRow ? sizeRow.size : 0,
      lastImport: lastImport?.imported_at || null,
      totalCustomers: custRow.c,
      totalOrders: ordRow.c,
    }
  },
}

module.exports = { ops, invalidateCaches }
