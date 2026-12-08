# MarketPulse Web — REST API v1 & MCP Server

MarketPulse Web menyediakan:
1. **REST API v1 (`/api/v1/*`)** untuk integrasi script, BI, n8n, atau dashboard lain.
2. **MCP Server Streamable HTTP (`/mcp`)** untuk AI agent (Claude, Antigravity, dll.) lokal maupun remote di VPS.

## 1. Autentikasi & Scope

Kirim API key melalui salah satu header:
- `Authorization: Bearer <API_KEY>`
- `X-API-Key: <API_KEY>`

Tiga level scope:
| Scope | REST API (`/api/v1/*`) | MCP (`/mcp`) |
|---|---|---|
| `read` | Semua endpoint baca + `POST /api/v1/query` (SQL read-only). **403** pada `/api/v1/admin/*`. | 30 tool baca + `query_readonly`. Tool tulis `admin_*` tidak ditampilkan. |
| `admin` | Semua endpoint baca + semua endpoint tulis `/api/v1/admin/*`. | 30 tool baca + 6 tool tulis `admin_*` (wajib pratinjau `apply=false` lalu `apply=true`). |
| `purchasing` | Hanya `/api/v1/whoami` & `/api/v1/purchasing/*` (tanpa PII). | Hanya `get_purchasing_status` & `get_purchasing_report` (tanpa PII). |

### Membuat API Key via CLI
```bash
# Read-only key (default untuk analitik / tim non-admin)
npm run apikey -- create --name "Analytics ReadOnly" --scope read

# Admin key (read + write)
npm run apikey -- create --name "Owner MCP Admin" --scope admin

# Purchasing key (non-PII)
npm run apikey -- create --name "Purchasing Bot" --scope purchasing

# Lihat daftar key & cabut key
npm run apikey -- list
npm run apikey -- revoke <id>
```

Atau pakai static key di `.env` (`MP_API_KEY_ADMIN`, `MP_API_KEY_READ`, `MP_API_KEY_PURCHASING`).

## 2. Konfigurasi Client MCP (Streamable HTTP)

Contoh konfigurasi untuk Claude / Antigravity MCP config:
```json
{
  "mcpServers": {
    "marketpulse": {
      "url": "http://localhost:3100/mcp",
      "headers": {
        "Authorization": "Bearer mp_ro_xxxxxxxxxxxxxxxx"
      }
    }
  }
}
```
Untuk VPS di balik Nginx HTTPS, ganti `url` menjadi `https://marketpulse.domain-anda.com/mcp`.

## 3. Contoh Pemakaian REST API

```bash
# Cek identitas & scope key
curl -H "Authorization: Bearer $MP_KEY" http://localhost:3100/api/v1/whoami

# Overview database
curl -H "Authorization: Bearer $MP_KEY" http://localhost:3100/api/v1/overview

# Ranking produk & RFM summary
curl -H "Authorization: Bearer $MP_KEY" "http://localhost:3100/api/v1/products/rankings?brand=Amura&limit=20"
curl -H "Authorization: Bearer $MP_KEY" "http://localhost:3100/api/v1/rfm/summary"

# CLTV summary & kualitas per dimensi
curl -H "Authorization: Bearer $MP_KEY" http://localhost:3100/api/v1/cltv/summary
curl -H "Authorization: Bearer $MP_KEY" "http://localhost:3100/api/v1/cltv/quality?dim=brand"

# Query PostgreSQL read-only (timeout 10s, maks 1000 baris, blokir tabel auth)
curl -X POST http://localhost:3100/api/v1/query \
  -H "Authorization: Bearer $MP_KEY" \
  -H "Content-Type: application/json" \
  -d '{"sql": "SELECT brand, COUNT(*) AS orders, SUM(amount) AS gmv FROM orders GROUP BY brand", "limit": 50}'

# Action Todo CRM & CS (read / admin; tidak tersedia untuk Purchasing)
curl -H "Authorization: Bearer $MP_KEY" "http://localhost:3100/api/v1/todos?status=active"
curl -H "Authorization: Bearer $MP_KEY" http://localhost:3100/api/v1/todos/stats
```

## 4. Workflow Action Todo Otomatis (CRM & CS)
AI dapat menganalisa database MarketPulse lewat MCP (`get_rfm_summary`, `get_cltv_summary`, `query_readonly`, dll.) lalu otomatis membuat **Action Todo** sekaligus **Segmen target** yang langsung muncul di menu **Segmen & To Do → Action Todo** pada web MarketPulse:
- **Tool baca (`read` & `admin`):** `list_todos`, `get_todo_stats`, `list_crm_assignees`
- **Tool tulis (`admin` saja, preview-first `apply: false` → `apply: true`):**
  - `admin_create_todo`: buat Todo baru (judul, deskripsi, `analysis_summary`, prioritas, `assigned_to`, deadline) + opsional objek `segment` agar segmen target otomatis dibuat dan bisa diklik **"Buka di Follow-up →"** oleh tim CS.
  - `admin_update_todo`, `admin_delete_todo`, `admin_create_segment`.
- **Hak akses di Web UI:**
  - `Admin` & `Staff`: melihat semua todo, membuat/edit/assign/hapus todo.
  - `CS`: hanya melihat todo yang di-assign ke dirinya atau todo umum (`Semua CS`), dapat mengubah status & catatan penyelesaian.
  - `Purchasing`: **tidak memiliki akses sama sekali** (diblokir di UI, session RPC, REST API v1, dan MCP scope `purchasing`).

## 5. Keamanan `query_readonly`
- Berjalan di dalam `BEGIN TRANSACTION READ ONLY` dengan `statement_timeout = 10s`.
- Jika `DATABASE_RO_URL` diset (direkomendasikan memakai role PostgreSQL `marketpulse_ro`), PostgreSQL sendiri memblokir segala mutasi dan akses ke tabel `users`, `remember_tokens`, serta `api_keys`.
- Validator SQL juga menolak multi-statement (`;`), keyword DDL/DML, dan referensi ke tabel autentikasi.
