const { z } = require('zod')
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js')
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js')
const pkg = require('../../package.json')
const { ops } = require('../ops')
const { resolveApiPrincipal, canReadCrm, canWriteAdmin } = require('../apiAuth')
const { executeReadonlySql, getSchemaCatalog } = require('../db/readonlyQuery')

const MCP_INSTRUCTIONS = [
  'MarketPulse Web MCP Server (PostgreSQL) untuk Sinergi Group.',
  'Brand utama: Amura, Reglow. Marketplace: Shopee, TikTok Shop. Zona waktu: Asia/Jakarta (WIB).',
  'Aturan akses:',
  '- Scope `purchasing`: hanya tool purchasing (tanpa PII pelanggan dan tanpa Todo CRM & CS).',
  '- Scope `read`: semua tool baca + `query_readonly` (SQL SELECT aman lewat role PostgreSQL read-only).',
  '- Scope `admin`: semua tool baca + tool tulis `admin_*`.',
  'Aturan tool:',
  '- Gunakan tool terstruktur terlebih dahulu sebelum memakai `query_readonly`.',
  '- Untuk tool tulis `admin_*`, selalu panggil dulu dengan `apply: false` (pratinjau), tampilkan ringkasan perubahan ke pengguna, lalu panggil lagi dengan `apply: true` setelah disetujui.',
  '- Workflow Todo Otomatis CRM & CS: analisa data (RFM, CLTV, onboarding, follow-up, atau `query_readonly`) → cek daftar assignee via `list_crm_assignees` → buat Action Todo via `admin_create_todo` (bisa sertakan `segment` agar otomatis membuat segmen pelanggan target yang langsung bisa diklik tim CS di halaman Follow-up/To do).',
].join('\n')

function jsonResult(data) {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  }
}

function errorResult(err) {
  return {
    isError: true,
    content: [{ type: 'text', text: `Error: ${err?.message || String(err)}` }],
  }
}

function safeTool(fn) {
  return async (args) => {
    try {
      const data = await fn(args || {})
      return jsonResult(data)
    } catch (err) {
      return errorResult(err)
    }
  }
}

function createMcpServerForPrincipal(principal) {
  const server = new McpServer(
    { name: 'marketpulse-web', version: pkg.version },
    { instructions: MCP_INSTRUCTIONS }
  )

  // --- Purchasing tools (available to purchasing, read, admin; zero PII) ---
  server.tool(
    'get_purchasing_status',
    'Ambil status dataset Purchasing (rentang tanggal, brand, jumlah order dan item, tanpa PII).',
    {},
    safeTool(() => ops['purchasing:status']())
  )

  server.tool(
    'get_purchasing_report',
    'Ambil salah satu laporan Purchasing (tanpa PII): summary, movement, skuPerformance, monthly, skuForecast, brandForecast.',
    {
      name: z.enum(['summary', 'movement', 'skuPerformance', 'monthly', 'skuForecast', 'brandForecast']),
    },
    safeTool(({ name }) => ops['purchasing:report'](name))
  )

  if (!canReadCrm(principal)) {
    return server
  }

  // --- Overview, Schema & Safe Read-Only SQL (read, admin) ---
  server.tool(
    'get_overview',
    'Ambil ringkasan database MarketPulse (total customer, total order, ukuran DB, status retention ledger, freshness CLTV, dan 20 upload terakhir).',
    {},
    safeTool(async () => {
      const [dbInfo, retentionStatus, cltvRefreshedAt, uploadLogs] = await Promise.all([
        ops['db:info'](),
        ops['retention:getStatus'](),
        ops['cltv:getRefreshedAt'](),
        ops['uploadLog:list'](),
      ])
      return { dbInfo, retentionStatus, cltvRefreshedAt, recentUploads: (uploadLogs || []).slice(0, 20) }
    })
  )

  server.tool(
    'get_schema',
    'Lihat daftar tabel dan kolom PostgreSQL yang bisa di-query oleh `query_readonly`.',
    {},
    safeTool(() => getSchemaCatalog())
  )

  server.tool(
    'query_readonly',
    'Jalankan query PostgreSQL SELECT/WITH read-only (timeout 10 detik, maks 1000 baris, tabel autentikasi diblokir). Gunakan tool terstruktur dulu sebelum query mentah.',
    {
      sql: z.string().min(1).describe('Query SELECT atau WITH (CTE) PostgreSQL.'),
      limit: z.number().int().min(1).max(1000).optional().describe('Maksimal baris yang dikembalikan (default 200, maks 1000).'),
    },
    safeTool(({ sql, limit }) => executeReadonlySql(sql, limit))
  )

  // --- Customers & Orders ---
  server.tool(
    'list_customers',
    'Cari dan filter daftar pelanggan (brand, marketplace, segment, search, pagination).',
    {
      search: z.string().optional(),
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      segment: z.string().optional(),
      page: z.number().int().min(1).optional(),
      pageSize: z.number().int().min(1).max(200).optional(),
      sortBy: z.string().optional(),
      sortDir: z.enum(['asc', 'desc']).optional(),
    },
    safeTool((args) => ops['customers:list'](args))
  )

  server.tool(
    'get_customer_detail',
    'Ambil profil lengkap 1 pelanggan beserta seluruh riwayat order berdasarkan customer_id.',
    {
      customer_id: z.number().int().positive(),
    },
    safeTool(async ({ customer_id }) => {
      const [customer, orders] = await Promise.all([
        ops['customers:get'](customer_id),
        ops['orders:listByCustomer'](customer_id),
      ])
      if (!customer) throw new Error(`Customer #${customer_id} tidak ditemukan.`)
      return { customer, orders }
    })
  )

  // --- RFM & Segments ---
  server.tool(
    'get_rfm_summary',
    'Ambil ringkasan distribusi segmen RFM dan kontribusi revenue.',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
    },
    safeTool((args) => ops['rfm:getSegmentSummary'](args))
  )

  server.tool(
    'list_segments',
    'Ambil daftar segmen kustom yang tersimpan.',
    {},
    safeTool(() => ops['segments:list']())
  )

  server.tool(
    'preview_segment',
    'Evaluasi aturan segmen dinamis (conditions & logic AND/OR) untuk mendapatkan jumlah & sampel pelanggan.',
    {
      conditions: z.array(z.record(z.any())).default([]),
      logic: z.enum(['AND', 'OR']).default('AND'),
    },
    safeTool(({ conditions, logic }) => ops['segments:preview'](conditions, logic))
  )

  // --- Products ---
  server.tool(
    'get_product_rankings',
    'Ambil ranking produk berdasarkan revenue, order, dan unit terjual.',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      search: z.string().optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
    safeTool((args) => ops['products:getRankings'](args))
  )

  server.tool(
    'get_product_daily_units',
    'Ambil tren unit terjual harian per produk/brand/marketplace.',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      productName: z.string().optional(),
    },
    safeTool((args) => ops['products:getDailyUnits'](args))
  )

  server.tool(
    'get_sku_units',
    'Ambil ringkasan unit terjual per SKU.',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      search: z.string().optional(),
    },
    safeTool((args) => ops['products:getSkuUnits'](args))
  )

  // --- CLTV ---
  server.tool(
    'get_cltv_summary',
    'Ambil ringkasan CLTV (status counts, revenue concentration, order steps, earliest cohort, waktu refresh).',
    {},
    safeTool(async () => {
      const [hasData, refreshedAt, earliestCohort, statusCounts, concentration, orderSteps] = await Promise.all([
        ops['cltv:hasData'](),
        ops['cltv:getRefreshedAt'](),
        ops['cltv:getEarliestCohortMonth'](),
        ops['cltv:getStatusCounts'](),
        ops['cltv:getConcentration'](),
        ops['cltv:getOrderSteps'](),
      ])
      return { hasData, refreshedAt, earliestCohort, statusCounts, concentration, orderSteps }
    })
  )

  server.tool(
    'get_cltv_cohort_trend',
    'Ambil tren kohort bulanan CLTV (ukuran kohort, repeat rate, LTV).',
    {},
    safeTool(() => ops['cltv:getCohortTrend']())
  )

  server.tool(
    'get_cltv_quality',
    'Ambil kualitas CLTV berdasarkan dimensi: brand, marketplace, first_product, atau cohort_month.',
    {
      dim: z.enum(['brand', 'marketplace', 'first_product', 'cohort_month']).default('brand'),
    },
    safeTool(({ dim }) => ops['cltv:getQualityByGroup'](dim))
  )

  server.tool(
    'get_cltv_survival',
    'Ambil kurva survival kohort CLTV untuk rentang bulan tertentu (YYYY-MM).',
    {
      fromMonth: z.string().optional(),
      toMonth: z.string().optional(),
    },
    safeTool(({ fromMonth, toMonth }) => ops['cltv:getSurvival'](fromMonth || null, toMonth || null))
  )

  // --- Onboarding & Follow-Up ---
  server.tool(
    'get_onboarding_summary',
    'Ambil ringkasan funnel onboarding dan jumlah prioritas.',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      isNew: z.number().int().optional(),
      today: z.string().optional(),
    },
    safeTool(async (args) => {
      const [summary, priorityCounts] = await Promise.all([
        ops['onboarding:getSummary'](args),
        ops['onboarding:getPriorityCounts'](args),
      ])
      return { summary, priorityCounts }
    })
  )

  server.tool(
    'list_onboarding',
    'Ambil daftar antrean onboarding pelanggan (dengan filter brand, marketplace, bucket, priority, search).',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      isNew: z.number().int().optional(),
      bucket: z.string().optional(),
      priority: z.string().optional(),
      search: z.string().optional(),
      page: z.number().int().min(1).optional(),
      pageSize: z.number().int().min(1).max(200).optional(),
    },
    safeTool((args) => ops['onboarding:getList'](args))
  )

  server.tool(
    'list_followup',
    'Ambil daftar antrean follow-up pelanggan.',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      segment: z.string().optional(),
      status: z.string().optional(),
      search: z.string().optional(),
      shopeeMaxDays: z.number().int().min(1).max(365).optional().describe('Batas kontak Shopee: hanya pelanggan Shopee dengan order terakhir dalam N hari (chat Shopee tertutup setelah 14 hari). Marketplace lain tidak terpengaruh.'),
      page: z.number().int().min(1).optional(),
      pageSize: z.number().int().min(1).max(200).optional(),
    },
    safeTool((args) => ops['followup:list'](args))
  )

  // --- Repeat Revenue & Retention Reports ---
  server.tool(
    'get_repeat_revenue',
    'Ambil laporan repeat revenue: harian (`daily`), month-over-month (`mom`), atau daftar bulan tersedia (`months`).',
    {
      view: z.enum(['daily', 'mom', 'months']).default('mom'),
      year: z.number().int().optional(),
      month: z.number().int().min(1).max(12).optional(),
      brand: z.string().optional(),
      marketplace: z.string().optional(),
    },
    safeTool(({ view, ...params }) => {
      if (view === 'daily') return ops['report:getDailyRepeatRevenueBoth'](params)
      if (view === 'months') return ops['report:getAvailableMonths'](params)
      return ops['report:getRepeatRevenueMoM'](params)
    })
  )

  server.tool(
    'get_team_activity_mom',
    'Ambil ringkasan aktivitas kontak tim CS month-over-month.',
    {
      brand: z.string().optional(),
      marketplace: z.string().optional(),
    },
    safeTool((args) => ops['report:getTeamActivityMoM'](args))
  )

  server.tool(
    'get_marketplace_weekly_report',
    'Ambil laporan retensi marketplace mingguan (target, realisasi, breakdown per minggu).',
    {
      year: z.number().int().optional(),
      month: z.number().int().min(1).max(12).optional(),
      brand: z.string().optional(),
      marketplace: z.string().optional(),
    },
    safeTool((args) => ops['report:getMarketplaceWeekly'](args))
  )

  server.tool(
    'get_voucher_retention_report',
    'Ambil laporan retensi voucher bulanan.',
    {
      year: z.number().int().optional(),
      month: z.number().int().min(1).max(12).optional(),
      brand: z.string().optional(),
    },
    safeTool((args) => ops['report:getVoucherRetention'](args))
  )

  // --- CS Performance & Analytics ---
  server.tool(
    'get_cs_performance',
    'Ambil laporan performa tim CS dan pencapaian KPI.',
    {
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      year: z.number().int().optional(),
      month: z.number().int().min(1).max(12).optional(),
      brand: z.string().optional(),
      marketplace: z.string().optional(),
    },
    safeTool((args) => ops['report:getCsPerformance'](args))
  )

  server.tool(
    'get_cs_analytics',
    'Ambil analitik CS: `outcome_mix`, `integrity`, atau `hourly`.',
    {
      metric: z.enum(['outcome_mix', 'integrity', 'hourly']).default('outcome_mix'),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      brand: z.string().optional(),
      marketplace: z.string().optional(),
      agent: z.string().optional(),
    },
    safeTool(({ metric, ...params }) => {
      if (metric === 'integrity') return ops['csAnalytics:integrity'](params)
      if (metric === 'hourly') return ops['csAnalytics:hourly'](params)
      return ops['csAnalytics:outcomeMix'](params)
    })
  )

  // --- Vouchers, Redemption, Membership & KPI ---
  server.tool(
    'get_vouchers',
    'Ambil data voucher: `comparison`, `retention_series`, `period_summary`, `range_comparison`, atau `for_date`.',
    {
      view: z.enum(['comparison', 'retention_series', 'period_summary', 'range_comparison', 'for_date']).default('period_summary'),
      date: z.string().optional(),
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      brand: z.string().optional(),
      year: z.number().int().optional(),
      month: z.number().int().min(1).max(12).optional(),
    },
    safeTool(({ view, ...params }) => {
      if (view === 'for_date') return ops['vouchers:getForDate'](params)
      if (view === 'comparison') return ops['vouchers:getComparison'](params)
      if (view === 'retention_series') return ops['vouchers:getRetentionSeries'](params)
      if (view === 'range_comparison') return ops['vouchers:getRangeComparison'](params)
      return ops['vouchers:getPeriodSummary'](params)
    })
  )

  server.tool(
    'get_redemption',
    'Ambil laporan redemption voucher beserta pengaturannya.',
    {
      startDate: z.string().optional(),
      endDate: z.string().optional(),
      brand: z.string().optional(),
      marketplace: z.string().optional(),
    },
    safeTool(async (args) => {
      const [report, settings] = await Promise.all([
        ops['redemption:get'](args),
        ops['redemption:getSettings'](),
      ])
      return { report, settings }
    })
  )

  server.tool(
    'get_membership_monthly',
    'Ambil ringkasan membership bulanan.',
    {
      year: z.number().int().optional(),
      month: z.number().int().min(1).max(12).optional(),
      brand: z.string().optional(),
    },
    safeTool((args) => ops['membership:monthly'](args))
  )

  server.tool(
    'get_kpi_targets',
    'Ambil daftar target KPI yang tersimpan.',
    {
      metric: z.string().optional(),
      brand: z.string().optional(),
    },
    safeTool((args) => ops['kpi:listTargets'](args))
  )

  // --- CRM & CS Action Todos (read, admin; strictly excluded from purchasing) ---
  server.tool(
    'list_todos',
    'Ambil daftar Action Todo tim CRM & CS (termasuk segmen target yang tertaut).',
    {
      status: z.enum(['all', 'active', 'open', 'in_progress', 'done', 'dismissed']).optional(),
      priority: z.enum(['all', 'high', 'medium', 'low']).optional(),
      category: z.enum(['all', 'followup', 'retention', 'onboarding', 'voucher', 'campaign', 'other']).optional(),
      brand: z.string().optional(),
      assigned_to: z.string().optional().describe('Username CS/Staff, atau "__unassigned__" untuk todo umum.'),
      source: z.enum(['all', 'manual', 'mcp', 'api']).optional(),
      search: z.string().optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
    safeTool((args) => ops['todos:list'](args, principal))
  )

  server.tool(
    'get_todo_stats',
    'Ambil ringkasan jumlah Action Todo CRM & CS (open, in_progress, done, prioritas tinggi, overdue, dibuat oleh AI/MCP).',
    {},
    safeTool(() => ops['todos:stats'](principal))
  )

  server.tool(
    'list_crm_assignees',
    'Ambil daftar username & nama user CRM/CS (Admin, Staff, CS — tanpa Purchasing) yang bisa di-assign pada Todo.',
    {},
    safeTool(() => ops['todos:assignees'](principal))
  )

  // --- Admin Write Tools (ONLY registered for scope === 'admin') ---
  if (!canWriteAdmin(principal)) {
    return server
  }

  server.tool(
    'admin_set_kpi_target',
    '[ADMIN] Tambah target KPI baru. Panggil dulu dengan apply=false untuk pratinjau, lalu apply=true setelah disetujui.',
    {
      metric: z.string(),
      period_start: z.string(),
      period_end: z.string(),
      target_value: z.number(),
      brand: z.string().optional(),
      notes: z.string().optional(),
      apply: z.boolean().default(false),
    },
    safeTool(({ apply, ...payload }) => {
      if (!apply) return { preview: true, action: 'kpi:addTarget', payload, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk menyimpan.' }
      return ops['kpi:addTarget'](payload)
    })
  )

  server.tool(
    'admin_save_marketplace_target',
    '[ADMIN] Simpan target retensi marketplace mingguan. Panggil dulu dengan apply=false untuk pratinjau.',
    {
      payload: z.record(z.any()),
      apply: z.boolean().default(false),
    },
    safeTool(({ payload, apply }) => {
      if (!apply) return { preview: true, action: 'report:saveMarketplaceTarget', payload, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk menyimpan.' }
      return ops['report:saveMarketplaceTarget'](payload)
    })
  )

  server.tool(
    'admin_save_voucher_target',
    '[ADMIN] Simpan target retensi voucher. Panggil dulu dengan apply=false untuk pratinjau.',
    {
      payload: z.record(z.any()),
      apply: z.boolean().default(false),
    },
    safeTool(({ payload, apply }) => {
      if (!apply) return { preview: true, action: 'report:saveVoucherTarget', payload, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk menyimpan.' }
      return ops['report:saveVoucherTarget'](payload)
    })
  )

  server.tool(
    'admin_update_followup',
    '[ADMIN] Update status/catatan follow-up pelanggan. Panggil dulu dengan apply=false untuk pratinjau.',
    {
      customer_id: z.number().int().positive(),
      status: z.string().optional(),
      notes: z.string().optional(),
      agent: z.string().optional(),
      apply: z.boolean().default(false),
    },
    safeTool(({ customer_id, apply, ...data }) => {
      if (!apply) return { preview: true, action: 'followup:update', customer_id, data, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk menyimpan.' }
      return ops['followup:update'](customer_id, data)
    })
  )

  server.tool(
    'admin_manage_users',
    '[ADMIN] Kelola akun pengguna MarketPulse (`list`, `create`, `update`). Mutasi memerlukan apply=true.',
    {
      action: z.enum(['list', 'create', 'update']),
      id: z.number().int().positive().optional(),
      data: z.record(z.any()).optional(),
      apply: z.boolean().default(false),
    },
    safeTool(({ action, id, data, apply }) => {
      if (action === 'list') return ops['users:list']()
      if (!apply) return { preview: true, action: `users:${action}`, id, data, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk eksekusi.' }
      if (action === 'create') return ops['users:create'](data || {})
      if (!id) throw new Error('id wajib diisi untuk action=update.')
      return ops['users:update'](id, data || {})
    })
  )

  server.tool(
    'admin_manage_api_keys',
    '[ADMIN] Kelola API key MarketPulse (`list`, `create`, `revoke`). Mutasi memerlukan apply=true.',
    {
      action: z.enum(['list', 'create', 'revoke']),
      id: z.number().int().positive().optional(),
      name: z.string().optional(),
      scope: z.enum(['read', 'admin', 'purchasing']).optional(),
      apply: z.boolean().default(false),
    },
    safeTool(({ action, id, name, scope, apply }) => {
      if (action === 'list') return ops['apiKeys:list']()
      if (!apply) return { preview: true, action: `apiKeys:${action}`, id, name, scope, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk eksekusi.' }
      if (action === 'create') return ops['apiKeys:create']({ name, scope: scope || 'read', createdBy: principal.name })
      if (!id) throw new Error('id wajib diisi untuk action=revoke.')
      return ops['apiKeys:revoke'](id)
    })
  )

  const segmentConditionSchema = z.object({
    field: z.string().describe('ID field segmen: brand_bought, brand_not_bought, product_bought, sku_not_bought, periode_beli, jumlah_beli_min, spend_min, periode_kontak, status_followup, sales_initiative, kota, provinsi, rfm, marketplace, cltv_status, cltv_12m, cltv_to_date, cltv_below_peer_pct, batas_kontak_shopee (operator lte, value = maks hari sejak order terakhir untuk pelanggan Shopee, default 14; marketplace lain lolos).'),
    operator: z.string().describe('Operator: in, nin, last_n, older_n, between, never, gte, lte, gt, lt.'),
    value: z.any().optional().describe('Nilai kondisi sesuai operator (array untuk in/nin, angka untuk last_n/older_n/numeric, [min,max] untuk between, null untuk never).'),
  })

  server.tool(
    'admin_create_segment',
    '[ADMIN] Buat segmen pelanggan baru di menu Segmentasi CRM & CS. Panggil dulu dengan apply=false untuk pratinjau jumlah pelanggan yang cocok.',
    {
      name: z.string().min(1),
      description: z.string().optional(),
      logic: z.enum(['AND', 'OR']).default('AND'),
      conditions: z.array(segmentConditionSchema).min(1),
      apply: z.boolean().default(false),
    },
    safeTool(async ({ name, description, logic, conditions, apply }) => {
      const preview = await ops['segments:preview'](conditions, logic)
      if (!apply) {
        return {
          preview: true,
          action: 'segments:save',
          payload: { name, description: description || '', logic, conditions },
          matchingPreview: preview,
          message: `Pratinjau segmen "${name}": ${preview?.count ?? 0} pelanggan cocok. Panggil ulang dengan apply=true untuk menyimpan.`,
        }
      }
      const saved = await ops['segments:save']({
        name,
        description: description || '',
        logic,
        conditions,
        created_by: principal.name || 'mcp',
      })
      return { ok: true, segment: { id: saved.id, name, logic, conditions }, matchingPreview: preview }
    })
  )

  server.tool(
    'admin_create_todo',
    '[ADMIN] Buat Action Todo baru untuk tim CRM & CS (muncul di board Todo web). Opsional: sertakan objek `segment` agar otomatis membuat segmen pelanggan target dan menautkannya ke Todo. Panggil dulu dengan apply=false untuk pratinjau.',
    {
      title: z.string().min(1).max(200),
      description: z.string().optional().describe('Langkah kerja / instruksi untuk tim CRM & CS.'),
      analysis_summary: z.string().optional().describe('Ringkasan temuan / angka hasil analisa database yang mendasari Todo ini.'),
      category: z.enum(['followup', 'retention', 'onboarding', 'voucher', 'campaign', 'other']).default('followup'),
      priority: z.enum(['high', 'medium', 'low']).default('medium'),
      brand: z.string().optional().describe('Amura, Reglow, atau kosong untuk semua brand.'),
      assigned_to: z.string().optional().describe('Username CS/Staff tertentu (lihat `list_crm_assignees`), atau kosong agar tampil untuk semua CS.'),
      due_date: z.string().optional().describe('Format YYYY-MM-DD.'),
      segment_id: z.string().optional().describe('ID segmen yang sudah ada jika ingin menautkan ke segmen existing.'),
      segment: z.object({
        name: z.string().min(1),
        description: z.string().optional(),
        logic: z.enum(['AND', 'OR']).default('AND'),
        conditions: z.array(segmentConditionSchema).min(1),
      }).optional().describe('Opsional: buat segmen pelanggan baru secara otomatis dan tautkan ke Todo ini.'),
      apply: z.boolean().default(false),
    },
    safeTool(async ({ apply, ...payload }) => {
      if (!apply) {
        let segmentPreview = null
        if (payload.segment) {
          segmentPreview = await ops['segments:preview'](payload.segment.conditions, payload.segment.logic || 'AND')
        }
        return {
          preview: true,
          action: 'todos:create',
          payload,
          segmentPreview,
          message: segmentPreview
            ? `Pratinjau Todo "${payload.title}" + segmen baru "${payload.segment.name}" (${segmentPreview.count ?? 0} pelanggan). Panggil ulang dengan apply=true untuk menyimpan.`
            : `Pratinjau Todo "${payload.title}". Panggil ulang dengan apply=true untuk menyimpan.`,
        }
      }
      return ops['todos:create']({ ...payload, source: 'mcp', created_by: principal.name || 'mcp' }, principal)
    })
  )

  server.tool(
    'admin_update_todo',
    '[ADMIN] Update status, prioritas, assignee, deadline, atau catatan Action Todo CRM & CS. Panggil dulu dengan apply=false untuk pratinjau.',
    {
      id: z.number().int().positive(),
      title: z.string().optional(),
      description: z.string().optional(),
      analysis_summary: z.string().optional(),
      category: z.enum(['followup', 'retention', 'onboarding', 'voucher', 'campaign', 'other']).optional(),
      priority: z.enum(['high', 'medium', 'low']).optional(),
      status: z.enum(['open', 'in_progress', 'done', 'dismissed']).optional(),
      brand: z.string().optional(),
      assigned_to: z.string().optional(),
      due_date: z.string().nullable().optional(),
      completion_note: z.string().optional(),
      apply: z.boolean().default(false),
    },
    safeTool(({ id, apply, ...data }) => {
      if (!apply) return { preview: true, action: 'todos:update', id, data, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk menyimpan.' }
      return ops['todos:update'](id, data, principal)
    })
  )

  server.tool(
    'admin_delete_todo',
    '[ADMIN] Hapus Action Todo CRM & CS berdasarkan ID. Panggil dulu dengan apply=false untuk pratinjau.',
    {
      id: z.number().int().positive(),
      apply: z.boolean().default(false),
    },
    safeTool(({ id, apply }) => {
      if (!apply) return { preview: true, action: 'todos:delete', id, message: 'Pratinjau saja. Panggil ulang dengan apply=true untuk menghapus.' }
      return ops['todos:delete'](id, principal)
    })
  )

  return server
}

function mountMcpEndpoint(app) {
  // Stateless Streamable HTTP MCP endpoint at /mcp.
  app.post('/mcp', async (req, res) => {
    try {
      const auth = await resolveApiPrincipal(req)
      if (!auth.ok) {
        return res.status(auth.status).json({
          jsonrpc: '2.0',
          error: { code: -32001, message: auth.error },
          id: null,
        })
      }

      const server = createMcpServerForPrincipal(auth.principal)
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })

      res.on('close', () => {
        transport.close().catch(() => {})
        server.close().catch(() => {})
      })

      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (err) {
      console.error('MCP /mcp request error:', err)
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: { code: -32603, message: err.message || 'Internal MCP server error' },
          id: null,
        })
      }
    }
  })

  app.get('/mcp', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed. Gunakan POST /mcp (stateless Streamable HTTP).' },
      id: null,
    })
  })

  app.delete('/mcp', (_req, res) => {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed (stateless MCP).' },
      id: null,
    })
  })
}

module.exports = { createMcpServerForPrincipal, mountMcpEndpoint }
