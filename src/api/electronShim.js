// Browser shim for window.electronAPI backed by the MarketPulse Express API.
// Keeps all existing React screens working without Electron IPC.

const pickedFiles = new Map()
let nextFileId = 1

async function invoke(channel, ...args) {
  const res = await fetch(`/api/${encodeURIComponent(channel)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ args }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

function pickLocalFile(accept = '.xlsx,.xls,.csv') {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.display = 'none'
    document.body.appendChild(input)
    let settled = false
    const done = (val) => {
      if (settled) return
      settled = true
      document.body.removeChild(input)
      resolve(val)
    }
    input.addEventListener('change', () => {
      const file = input.files?.[0]
      if (!file) return done(null)
      const id = `webfile:${nextFileId++}:${file.name}`
      pickedFiles.set(id, file)
      done(id)
    })
    input.addEventListener('cancel', () => done(null))
    input.click()
  })
}

async function uploadChannel(channel, fileId, ...args) {
  const file = pickedFiles.get(fileId)
  if (!file) return { error: 'File belum dipilih.' }
  const form = new FormData()
  form.append('file', file)
  if (args.length) form.append('args', JSON.stringify(args))
  const res = await fetch(`/api/upload/${encodeURIComponent(channel)}`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) return { error: data.error || `HTTP ${res.status}` }
  return data
}

async function downloadExport(channel, ...args) {
  const res = await fetch(`/api/export/${encodeURIComponent(channel)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ args }),
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({}))
    return { error: err.error || `HTTP ${res.status}` }
  }
  const blob = await res.blob()
  const cd = res.headers.get('Content-Disposition') || ''
  const match = cd.match(/filename="([^"]+)"/)
  const filename = match ? match[1] : `marketpulse-export.${channel.includes('Pdf') ? 'pdf' : 'xlsx'}`
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return { saved: true, path: filename }
}

if (typeof window !== 'undefined' && !window.electronAPI) {
  window.electronAPI = {
    auth: {
      login: (username, password, remember) => invoke('auth:login', username, password, remember),
      resume: (token) => invoke('auth:resume', token),
      forget: (token) => invoke('auth:forget', token),
    },
    customers: {
      list: (filters) => invoke('customers:list', filters),
      get: (id) => invoke('customers:get', id),
      exportXlsx: (filters) => downloadExport('customers:exportXlsx', filters),
    },
    orders: {
      listByCustomer: (customerId) => invoke('orders:listByCustomer', customerId),
    },
    import: {
      openFilePicker: () => pickLocalFile('.xlsx,.xls,.csv'),
      parsePreview: (fileId) => uploadChannel('import:parsePreview', fileId),
      parseAndInsert: (fileId, brand) => uploadChannel('import:parseAndInsert', fileId, brand),
    },
    shell: {
      openExternal: (url) => { window.open(url, '_blank', 'noopener,noreferrer'); return Promise.resolve() },
    },
    app: {
      getVersion: () => invoke('app:getVersion'),
      getMode: () => invoke('app:getMode'),
      checkForUpdate: () => Promise.resolve({ upToDate: true }),
      getUpdateState: () => Promise.resolve({ status: 'idle' }),
      onUpdateState: () => () => {},
      installUpdate: () => Promise.resolve(),
      onUpdateAvailable: () => {},
      onUpdateDownloaded: () => {},
      onUpdateError: () => {},
    },
    rfm: {
      recalculateAll: () => invoke('rfm:recalculateAll'),
      getSegmentSummary: (filters) => invoke('rfm:getSegmentSummary', filters),
    },
    onboarding: {
      getSummary: (params) => invoke('onboarding:getSummary', params),
      getList: (params) => invoke('onboarding:getList', params),
      getPriorityCounts: (params) => invoke('onboarding:getPriorityCounts', params),
      getGraduatedList: (params) => invoke('onboarding:getGraduatedList', params),
      updateCheckpoint: (params) => invoke('onboarding:updateCheckpoint', params),
      bulkUpdateCheckpoint: (params) => invoke('onboarding:bulkUpdateCheckpoint', params),
      getContactHistory: (params) => invoke('onboarding:getContactHistory', params),
    },
    segments: {
      list: () => invoke('segments:list'),
      save: (data) => invoke('segments:save', data),
      update: (id, data) => invoke('segments:update', id, data),
      remove: (id) => invoke('segments:delete', id),
      preview: (conditions, logic) => invoke('segments:preview', conditions, logic),
      getMatching: (conditions, logic) => invoke('segments:getMatching', conditions, logic),
      getFieldOptions: (fieldId) => invoke('segments:getFieldOptions', fieldId),
      exportXlsx: (conditions, logic) => downloadExport('segments:exportXlsx', conditions, logic),
    },
    followup: {
      list: (opts) => invoke('followup:list', opts),
      update: (id, data) => invoke('followup:update', id, data),
      setSalesInitiative: (id, value) => invoke('followup:setSalesInitiative', id, value),
      bulkUpdate: (ids, data) => invoke('followup:bulkUpdate', ids, data),
      myMonthCount: (username) => invoke('followup:myMonthCount', username),
      exportXlsx: (opts) => downloadExport('followup:exportXlsx', opts),
    },
    vouchers: {
      getForDate: (params) => invoke('vouchers:getForDate', params),
      upsert: (params) => invoke('vouchers:upsert', params),
      getComparison: (params) => invoke('vouchers:getComparison', params),
      getRetentionSeries: (params) => invoke('vouchers:getRetentionSeries', params),
      getPeriodSummary: (params) => invoke('vouchers:getPeriodSummary', params),
      getRangeComparison: (params) => invoke('vouchers:getRangeComparison', params),
    },
    redemption: {
      get: (params) => invoke('redemption:get', params),
      getSettings: () => invoke('redemption:getSettings'),
      saveSettings: (settings) => invoke('redemption:saveSettings', settings),
      exportXlsx: (params) => downloadExport('redemption:exportXlsx', params),
    },
    membership: {
      upsert: (params) => invoke('membership:upsert', params),
      monthly: (params) => invoke('membership:monthly', params),
    },
    kpi: {
      listTargets: (params) => invoke('kpi:listTargets', params),
      addTarget: (params) => invoke('kpi:addTarget', params),
      resolveTargets: (params) => invoke('kpi:resolveTargets', params),
      listTemplates: () => invoke('kpi:listTemplates'),
      applyTemplate: (params) => invoke('kpi:applyTemplate', params),
    },
    retention: {
      getStatus: () => invoke('retention:getStatus'),
      recalculate: () => invoke('retention:recalculate'),
      pickAndImportMpRetention: async () => {
        const fileId = await pickLocalFile('.db,.sqlite,.sqlite3')
        if (!fileId) return { canceled: true }
        return uploadChannel('retention:importMpRetention', fileId)
      },
    },
    report: {
      generatePdf: (params) => downloadExport('report:generatePdf', params),
      getDailyRepeatRevenue: (params) => invoke('report:getDailyRepeatRevenue', params),
      getDailyRepeatRevenueBoth: (params) => invoke('report:getDailyRepeatRevenueBoth', params),
      getRepeatRevenueMoM: (params) => invoke('report:getRepeatRevenueMoM', params),
      getAvailableMonths: (params) => invoke('report:getAvailableMonths', params),
      getTeamActivityMoM: (params) => invoke('report:getTeamActivityMoM', params),
      exportRepeatRevenueXlsx: (params) => downloadExport('report:exportRepeatRevenueXlsx', params),
      getMarketplaceWeekly: (params) => invoke('report:getMarketplaceWeekly', params),
      saveMarketplaceTarget: (params) => invoke('report:saveMarketplaceTarget', params),
      saveMarketplaceWeeks: (params) => invoke('report:saveMarketplaceWeeks', params),
      toggleMarketplaceWeek: (params) => invoke('report:toggleMarketplaceWeek', params),
      getVoucherRetention: (params) => invoke('report:getVoucherRetention', params),
      saveVoucherTarget: (params) => invoke('report:saveVoucherTarget', params),
      markVoucherChecked: (params) => invoke('report:markVoucherChecked', params),
      copySheetTable: async (payload) => {
        const text = typeof payload === 'string' ? payload : (payload?.tsv || payload?.text || '')
        if (navigator.clipboard && text) await navigator.clipboard.writeText(text)
        return { ok: true }
      },
      exportMarketplaceWeeklyXlsx: (params) => downloadExport('report:exportMarketplaceWeeklyXlsx', params),
      getCsPerformance: (params) => invoke('report:getCsPerformance', params),
      getCsSelfSummary: (params) => invoke('report:getCsSelfSummary', params),
      exportCsPerformanceXlsx: (params) => downloadExport('report:exportCsPerformanceXlsx', params),
    },
    csAnalytics: {
      outcomeMix: (params) => invoke('csAnalytics:outcomeMix', params),
      integrity: (params) => invoke('csAnalytics:integrity', params),
      hourly: (params) => invoke('csAnalytics:hourly', params),
      attributableFrom: () => invoke('csAnalytics:attributableFrom'),
    },
    csData: {
      getMachineLabel: () => invoke('csData:getMachineLabel'),
      setMachineLabel: (label) => invoke('csData:setMachineLabel', label),
      export: () => Promise.resolve({ error: 'Tidak diperlukan di versi web (database terpusat).' }),
      pickAndValidate: () => Promise.resolve({ canceled: true }),
      import: () => Promise.resolve({ error: 'Tidak diperlukan di versi web (database terpusat).' }),
      getImportLog: () => invoke('csData:getImportLog'),
      getLastExportAt: () => invoke('csData:getLastExportAt'),
    },
    columnMapping: {
      list: (platform) => invoke('columnMapping:list', platform),
      update: (platform, fieldName, columnHeader) => invoke('columnMapping:update', platform, fieldName, columnHeader),
      reset: (platform) => invoke('columnMapping:reset', platform),
      test: async (platform) => {
        const fileId = await pickLocalFile('.xlsx,.xls,.csv')
        if (!fileId) return { canceled: true }
        return uploadChannel('columnMapping:test', fileId, platform)
      },
    },
    users: {
      list: () => invoke('users:list'),
      create: (data) => invoke('users:create', data),
      update: (id, data) => invoke('users:update', id, data),
      delete: (id) => invoke('users:delete', id),
    },
    todos: {
      list: (filters) => invoke('todos:list', filters || {}),
      get: (id) => invoke('todos:get', id),
      stats: () => invoke('todos:stats'),
      assignees: () => invoke('todos:assignees'),
      create: (data) => invoke('todos:create', data),
      update: (id, data) => invoke('todos:update', id, data),
      delete: (id) => invoke('todos:delete', id),
    },
    apiKeys: {
      list: () => invoke('apiKeys:list'),
      create: (data) => invoke('apiKeys:create', data),
      revoke: (id) => invoke('apiKeys:revoke', id),
    },
    uploadLog: {
      list: () => invoke('uploadLog:list'),
    },
    cltv: {
      ensureFresh: () => invoke('cltv:ensureFresh'),
      refresh: () => invoke('cltv:refresh'),
      getRefreshedAt: () => invoke('cltv:getRefreshedAt'),
      hasData: () => invoke('cltv:hasData'),
      getCohortTrend: () => invoke('cltv:getCohortTrend'),
      getStatusCounts: () => invoke('cltv:getStatusCounts'),
      getConcentration: () => invoke('cltv:getConcentration'),
      getSimulatorInputs: (fromMonth, toMonth) => invoke('cltv:getSimulatorInputs', fromMonth, toMonth),
      getSurvival: (fromMonth, toMonth) => invoke('cltv:getSurvival', fromMonth, toMonth),
      getOrderSteps: () => invoke('cltv:getOrderSteps'),
      getEarliestCohortMonth: () => invoke('cltv:getEarliestCohortMonth'),
      getQualityByGroup: (dim) => invoke('cltv:getQualityByGroup', dim),
    },
    admin: {
      deleteAllData: (platform, confirmedBy) => invoke('admin:deleteAllData', platform, confirmedBy),
    },
    products: {
      getRankings: (filters) => invoke('products:getRankings', filters),
      getDailyUnits: (filters) => invoke('products:getDailyUnits', filters),
      getSkuUnits: (filters) => invoke('products:getSkuUnits', filters),
      exportSkuUnitsXlsx: (filters) => downloadExport('products:exportSkuUnitsXlsx', filters),
    },
    db: {
      info: () => invoke('db:info'),
      backup: () => Promise.resolve({ error: 'Backup PostgreSQL dikelola di server (pg_dump).' }),
      restore: () => Promise.resolve({ error: 'Restore PostgreSQL dikelola di server.' }),
    },
    purchasing: {
      preview: () => Promise.resolve({ error: 'Tidak diperlukan di versi web.' }),
      export: () => Promise.resolve({ error: 'Tidak diperlukan di versi web.' }),
      import: () => Promise.resolve({ error: 'Tidak diperlukan di versi web.' }),
      status: () => invoke('purchasing:status'),
      report: (name) => invoke('purchasing:report', name),
    },
    export: {
      onboardingXlsx: (tab, filters, mode) => downloadExport('export:onboardingXlsx', tab, filters, mode),
    },
  }
}
