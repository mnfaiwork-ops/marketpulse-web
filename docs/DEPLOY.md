# Deploy ke VPS & Pindah Data dari MarketPulse Desktop

Panduan go-live MarketPulse Web: app offline (Electron + SQLite di laptop) menjadi app online (Express + React + PostgreSQL di VPS), dengan membawa seluruh data dari MarketPulse Desktop yang sedang dipakai.

## Gambaran

```
Laptop Fai                                         VPS
~/.config/marketpulse-desktop/marketpulse.db
        │  npm run db:migrate-sqlite (lokal)
        ▼
PostgreSQL lokal marketpulse_web
        │  pg_dump -Fc  ──── scp ────►  pg_restore
                                              ▼
                                   PostgreSQL VPS marketpulse_web
                                              │
                                   node server/index.js :3100
                                              │
                                   nginx + HTTPS  ◄── user (browser)
```

Konversi SQLite ke PostgreSQL dilakukan **di laptop**, lalu hasilnya dipindah ke VPS sebagai dump PostgreSQL. Alasannya:

- Skrip migrasi sudah terbukti jalan di laptop (4,3 juta baris, sekitar 2 menit).
- Hasil bisa dicek dulu di laptop sebelum dikirim.
- VPS tidak butuh `sqlite3` dan tidak perlu menerima file `.db` mentah (1,6 GB).

Kondisi saat panduan ini ditulis (8 Des 2026):

| | Nilai |
|---|---|
| DB desktop | `/home/crm-sinergi/.config/marketpulse-desktop/marketpulse.db`, schema v21, 896.464 order |
| PostgreSQL lokal | `marketpulse_web`, 1,3 GB, sudah berisi hasil migrasi uji (data per 8 Des pagi) |
| Repo | `git@github-mnfaiwork:mnfaiwork-ops/marketpulse-web.git`, commit `7e6fa96` |

Data di PostgreSQL lokal hanya hasil uji. Pada hari H, migrasi diulang dari DB desktop terbaru.

---

## 1. Kebutuhan VPS

- Ubuntu 24.04 LTS atau lebih baru.
- Minimal 2 vCPU, 4 GB RAM, disk kosong 15 GB (DB 1,3 GB + index + backup harian).
- **PostgreSQL 18.** Dump dari `pg_dump` 18 di laptop hanya bisa dibaca `pg_restore` 18 ke atas.
- Node.js 22.
- nginx + certbot, dan domain/subdomain dengan record A ke IP VPS (contoh `marketpulse.<domain>`).

Di bawah, ganti `<VPS>`, `<DOMAIN>`, dan semua `<PASSWORD_...>` dengan nilai asli.

## 2. Siapkan VPS (sekali saja, bisa H-1)

### 2.1 Paket dasar

```bash
ssh root@<VPS>

apt update && apt install -y git nginx certbot python3-certbot-nginx ufw curl ca-certificates

# PostgreSQL 18 dari repo resmi PGDG
apt install -y postgresql-common
/usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y
apt install -y postgresql-18

# Node.js 22
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

# Firewall: PostgreSQL tidak dibuka ke internet
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable
```

Pastikan PostgreSQL hanya listen di localhost (`listen_addresses = 'localhost'`, default Ubuntu).

### 2.2 User aplikasi & kode

```bash
adduser --system --group --home /opt/marketpulse-web marketpulse
sudo -u marketpulse git clone git@github.com:mnfaiwork-ops/marketpulse-web.git /opt/marketpulse-web/app
```

Repo private: tambahkan deploy key (read-only) milik VPS di GitHub dulu (`ssh-keygen -t ed25519` sebagai user `marketpulse`, lalu Settings → Deploy keys).

### 2.3 Database & role

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE marketpulse LOGIN PASSWORD '<PASSWORD_DB>';
CREATE ROLE marketpulse_ro LOGIN PASSWORD '<PASSWORD_DB_RO>';
CREATE DATABASE marketpulse_web OWNER marketpulse;
SQL
```

### 2.4 `.env` production

`/opt/marketpulse-web/app/.env`:

```env
PORT=3100
NODE_ENV=production
DATABASE_URL=postgres://marketpulse:<PASSWORD_DB>@localhost:5432/marketpulse_web
DATABASE_RO_URL=postgres://marketpulse_ro:<PASSWORD_DB_RO>@localhost:5432/marketpulse_web
SESSION_SECRET=<hasil openssl rand -hex 32>
COOKIE_SECURE=true
TRUST_PROXY=1
```

```bash
chown marketpulse:marketpulse /opt/marketpulse-web/app/.env
chmod 600 /opt/marketpulse-web/app/.env
```

- `COOKIE_SECURE=true` wajib karena diakses lewat HTTPS. Tanpa ini login tidak menempel.
- `TRUST_PROXY=1` supaya rate limit login membaca IP asli di belakang nginx.

### 2.5 Install & build

```bash
cd /opt/marketpulse-web/app
sudo -u marketpulse npm ci
sudo -u marketpulse npm run build
```

**Jangan start server dulu.** Saat start, server membuat tabel kosong dan akun default. Data dipulihkan dulu di langkah 3.

### 2.6 systemd

`/etc/systemd/system/marketpulse-web.service`:

```ini
[Unit]
Description=MarketPulse Web
After=network.target postgresql.service
Requires=postgresql.service

[Service]
Type=simple
User=marketpulse
WorkingDirectory=/opt/marketpulse-web/app
EnvironmentFile=/opt/marketpulse-web/app/.env
ExecStart=/usr/bin/node server/index.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload
systemctl enable marketpulse-web     # enable saja, start di langkah 3
```

### 2.7 nginx + HTTPS

`/etc/nginx/sites-available/marketpulse`:

```nginx
server {
    listen 80;
    server_name <DOMAIN>;

    client_max_body_size 160m;          # upload import sampai 150 MB

    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;        # import & report besar
        proxy_buffering off;            # streaming /mcp
    }
}
```

```bash
ln -s /etc/nginx/sites-available/marketpulse /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d <DOMAIN>
```

---

## 3. Hari H: pindah data desktop ke VPS

Urutan ini harus diikuti persis. Selama langkah 3.1 sampai 3.8 tidak boleh ada yang input data, baik di desktop maupun di web.

### 3.1 Freeze MarketPulse Desktop (laptop)

1. Umumkan ke CS (Kiki, Aeni, dan lainnya) jam freeze.
2. Pastikan semua data CS sudah masuk ke DB desktop master di laptop Fai. Ini termasuk import `.mpx` terakhir, contact log, voucher, dan membership.
3. Tutup app MarketPulse Desktop di semua perangkat.

Cek tidak ada proses desktop yang masih memegang file DB:

```bash
pgrep -af -i marketpulse | grep -v server/index.js
ls /home/crm-sinergi/.config/marketpulse-desktop/marketpulse.db*   # tidak boleh ada -wal/-journal yang aktif
```

### 3.2 Backup DB desktop

```bash
mkdir -p ~/backups
sqlite3 -readonly /home/crm-sinergi/.config/marketpulse-desktop/marketpulse.db \
  ".backup '/home/crm-sinergi/backups/marketpulse-desktop-final-$(date +%F).db'"
sqlite3 -readonly ~/backups/marketpulse-desktop-final-$(date +%F).db 'PRAGMA quick_check;'   # harus: ok
```

File ini adalah pegangan terakhir kalau web gagal. Simpan minimal 30 hari.

### 3.3 Konversi SQLite ke PostgreSQL (di laptop)

```bash
cd /home/crm-sinergi/ClaudeCode/Marketpulse-web-new
npm run db:migrate-sqlite -- ~/backups/marketpulse-desktop-final-$(date +%F).db
```

Skrip ini mengosongkan PostgreSQL **lokal** (`TRUNCATE ... CASCADE`), lalu mengisinya ulang dalam satu transaksi. Data uji di PG lokal, termasuk to-do CRM uji, ikut hilang. Itu memang diharapkan. Kalau gagal di tengah, semua di-rollback.

Di dalam transaksi yang sama, skrip memisahkan customer per brand (lihat [AGENT_BRIEF_BRAND_SPLIT.md](AGENT_BRIEF_BRAND_SPLIT.md)):

- order yang produknya jelas brand lain diberi label ulang,
- customer yang membeli Amura dan Reglow dipecah menjadi satu baris per brand,
- kunci `customers_identity_key UNIQUE (username, marketplace, brand)` dipasang.

Setelah commit, skrip menghitung ulang RFM, flag repeat, retention ledger, enrolment onboarding, dan CLTV. Di salinan data 8 Des, split butuh sekitar 1 menit dan hitung ulang sekitar 45 detik.

Log yang diharapkan berisi baris `customers split per brand: { ordersRelabeled: …, customersSplit: … }`. Data 8 Des menghasilkan 1.034 order dilabel ulang, 19.855 customer dipecah, dan 42.907 order dipindah.

### 3.4 Cocokkan jumlah baris SQLite dan PostgreSQL lokal

```bash
SRC=~/backups/marketpulse-desktop-final-$(date +%F).db
set -a; . ./.env; set +a
for t in customers orders order_items onboarding_journey contact_log retention_lines \
         customer_cltv voucher_entries membership_entries kpi_targets segments users; do
  a=$(sqlite3 -readonly "$SRC" "SELECT COUNT(*) FROM $t" 2>/dev/null || echo '-')
  b=$(psql "$DATABASE_URL" -Atc "SELECT COUNT(*) FROM $t")
  printf '%-22s sqlite=%-9s pg=%-9s %s\n' "$t" "$a" "$b" "$([ "$a" = "$b" ] && echo OK || echo CEK)"
done
```

Semua harus `OK`, dengan dua pengecualian:

- `users` di PG bisa lebih 1, karena skrip menambah akun `purchasing`.
- `customers` di PG lebih banyak dari SQLite sebanyak `customersSplit` di log langkah 3.3. Pada data 8 Des: 527.224 menjadi 547.079.

Selain itu, berhenti dan cari penyebabnya sebelum lanjut.

Cek juga bahwa tidak ada lagi order yang brand-nya beda dengan customer-nya. Kedua angka harus `0`:

```bash
psql "$DATABASE_URL" -At <<'SQL'
SELECT COUNT(*) FROM orders o JOIN customers c ON c.id = o.customer_id
 WHERE c.brand IS DISTINCT FROM o.brand OR c.marketplace IS DISTINCT FROM o.marketplace;
SELECT COUNT(*) FROM onboarding_journey j JOIN orders o ON o.order_id = j.order_id
  JOIN customers c ON c.id = j.customer_id WHERE c.brand IS DISTINCT FROM o.brand;
SQL
```

### 3.5 Dump PostgreSQL lokal

```bash
pg_dump -Fc --no-owner --no-privileges "$DATABASE_URL" \
  -f ~/backups/marketpulse_web_golive_$(date +%F).dump
pg_restore --list ~/backups/marketpulse_web_golive_$(date +%F).dump | grep -c 'TABLE DATA'   # sanity check
```

### 3.6 Kirim ke VPS

```bash
scp ~/backups/marketpulse_web_golive_$(date +%F).dump root@<VPS>:/opt/marketpulse-web/
```

### 3.7 Restore di VPS

```bash
ssh root@<VPS>
cd /opt/marketpulse-web
chown marketpulse:marketpulse marketpulse_web_golive_*.dump
sudo -u marketpulse bash -c 'set -a; . app/.env; set +a;
  pg_restore --no-owner --no-privileges -j 4 -d "$DATABASE_URL" marketpulse_web_golive_*.dump'

# Lengkapi objek schema yang mungkin belum ada (idempoten, tidak menyentuh data)
cd app && sudo -u marketpulse npm run db:init
```

Beri hak role read-only (dipakai MCP/API), setelah tabel ada:

```bash
sudo -u postgres psql -d marketpulse_web <<'SQL'
GRANT CONNECT ON DATABASE marketpulse_web TO marketpulse_ro;
GRANT USAGE ON SCHEMA public TO marketpulse_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO marketpulse_ro;
REVOKE SELECT ON users, remember_tokens, api_keys FROM marketpulse_ro;
ALTER DEFAULT PRIVILEGES FOR ROLE marketpulse IN SCHEMA public GRANT SELECT ON TABLES TO marketpulse_ro;
ALTER ROLE marketpulse_ro SET default_transaction_read_only = on;
SQL
```

Tabel sensitif baru di rilis berikutnya harus di-`REVOKE` manual dari `marketpulse_ro`.

### 3.8 Cocokkan jumlah baris VPS dengan laptop

Jalankan loop `psql` dari langkah 3.4 di VPS (hanya kolom `pg`), lalu bandingkan dengan hasil laptop. Angkanya harus sama persis.

```bash
sudo -u marketpulse bash -c 'set -a; . /opt/marketpulse-web/app/.env; set +a;
  for t in customers orders order_items onboarding_journey contact_log retention_lines customer_cltv users; do
    printf "%-22s %s\n" $t $(psql "$DATABASE_URL" -Atc "SELECT COUNT(*) FROM $t"); done'
```

### 3.9 Start & uji

```bash
systemctl start marketpulse-web
journalctl -u marketpulse-web -n 30 --no-pager      # "listening on http://localhost:3100", tanpa error
curl -s https://<DOMAIN>/api/health                  # {"ok":true}
```

Uji di browser `https://<DOMAIN>`:

- Login dengan akun yang sama seperti di desktop. Akun dan password ikut terbawa dari SQLite.
- Angka dashboard, To Do, dan Performa CS sama dengan desktop sebelum freeze.
- Akun `purchasing` hanya melihat menu Purchasing, tanpa data customer.
- Coba satu import kecil dan satu catat kontak.

### 3.10 Buka untuk tim

1. Bagikan URL ke CS.
2. Hentikan pemakaian MarketPulse Desktop. Jangan input apa pun lagi di sana, karena data desktop tidak tersinkron ke web.
3. Uninstall atau sembunyikan app desktop di perangkat CS supaya tidak terpakai tanpa sengaja.

---

## 4. Keamanan (wajib sebelum URL dibagikan)

App sekarang terbuka ke internet, bukan lagi hanya di laptop.

- **Ganti password akun default.** `scripts/migrate-sqlite-to-pg.js` membuat akun `purchasing` dengan password `Purchasing1`, dan `server/db/init.js` berisi password awal untuk akun lain. Keduanya ada di git history, jadi anggap sudah diketahui orang.
- Semua akun pakai password kuat. Akun CS yang sudah tidak aktif dihapus.
- PostgreSQL tetap hanya di localhost, dan port 3100 tidak dibuka di `ufw`.
- API key untuk MCP/REST dibuat di VPS: `sudo -u marketpulse npm run apikey -- create --name "Claude MCP" --scope read`. Key hanya tampil sekali. Detail di `docs/API_AND_MCP.md`.

## 5. Backup harian di VPS

```bash
mkdir -p /opt/marketpulse-web/backups && chown marketpulse: /opt/marketpulse-web/backups
cat > /etc/cron.d/marketpulse-backup <<'EOF'
15 2 * * * marketpulse . /opt/marketpulse-web/app/.env && pg_dump -Fc "$DATABASE_URL" -f /opt/marketpulse-web/backups/mp_$(date +\%F).dump && find /opt/marketpulse-web/backups -name 'mp_*.dump' -mtime +14 -delete
EOF
```

Salin backup ke luar VPS secara berkala (laptop, Google Drive, atau object storage). Backup yang hanya ada di VPS ikut hilang kalau VPS rusak.

## 6. Rollback saat go-live

Kalau web bermasalah di hari H:

1. `systemctl stop marketpulse-web`.
2. CS kembali ke MarketPulse Desktop. DB desktop tidak berubah sejak freeze, dan backup ada di `~/backups/marketpulse-desktop-final-<tanggal>.db`.
3. Data yang sempat diinput di web setelah go-live **tidak** otomatis kembali ke desktop dan harus diinput ulang. Karena itu, putuskan go/no-go secepatnya setelah langkah 3.9.

## 7. Update rutin setelah go-live

```bash
ssh root@<VPS>
sudo -u marketpulse bash -c 'set -a; . /opt/marketpulse-web/app/.env; set +a;
  pg_dump -Fc "$DATABASE_URL" -f /opt/marketpulse-web/backups/pre-deploy_$(date +%F_%H%M).dump'
cd /opt/marketpulse-web/app
sudo -u marketpulse git pull
sudo -u marketpulse npm ci
sudo -u marketpulse npm run build
sudo -u marketpulse npm run db:init     # migrasi schema, idempoten
systemctl restart marketpulse-web
curl -s https://<DOMAIN>/api/health
```

Catatan migrasi schema:

- `server/db/schema.sql` hanya memakai `CREATE ... IF NOT EXISTS` / `CREATE OR REPLACE`, jadi aman diulang dan otomatis jalan saat server start.
- Kolom baru di tabel yang sudah ada tidak ikut terbuat oleh `CREATE TABLE IF NOT EXISTS`. Tambahkan `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` di `schema.sql`.
- Database yang customer-nya masih dikunci `UNIQUE (username)` (dibuat sebelum rilis brand split) otomatis dipecah per brand saat `npm run db:init` atau saat server start. Ini sekali saja. Pada 900 ribu order butuh sekitar 1 sampai 2 menit, dan server baru menerima request setelah selesai. Backup dulu dengan `pg_dump` seperti di atas.
- **Jangan pernah** menjalankan `npm run db:migrate-sqlite` di VPS setelah go-live. Skrip itu meng-`TRUNCATE` semua data utama (termasuk `crm_todos` lewat `CASCADE`) dan menimpanya dengan isi SQLite.

Rollback kode: `git checkout <commit-sebelumnya>`, `npm ci && npm run build`, lalu restart. Restore DB dari `pre-deploy_*.dump` dengan `pg_restore --clean --if-exists` hanya kalau datanya ikut rusak.
