# Brief agent: deploy fix brand split MarketPulse Web

Brief ini untuk agent (Claude Code atau sejenisnya) yang menjalankan deploy di server tim IT. Jalankan langkahnya berurutan. Berhenti dan lapor ke manusia kalau ada hasil cek yang tidak sesuai.

## Konteks

- Repo: `git@github.com:mnfaiwork-ops/marketpulse-web.git`, branch `main`. Fix ada di merge commit `59acd83` (PR #1).
- Stack: Express + React (Vite) + PostgreSQL 18. Service systemd `marketpulse-web`, port 3100. Kode di `/opt/marketpulse-web/app`, dijalankan oleh user `marketpulse`, env di `/opt/marketpulse-web/app/.env` (`DATABASE_URL`).
- Bug: customer dulu unik per `username` saja. Pembeli Amura dan Reglow jadi satu baris customer, sehingga filter brand menampilkan produk brand lain.
- Fix: customer sekarang unik per `(username, marketplace, brand)` lewat constraint `customers_identity_key`. Data lama dimigrasi sekali oleh `server/db/brandSplit.js`. Migrasi ini dipanggil dari `npm run db:init`, saat server start, dan dari `npm run db:migrate-sqlite`.
- Penjelasan lengkap untuk manusia: `docs/BRAND_SPLIT_FIX.md`. Panduan deploy umum: `docs/DEPLOY.md`.

## Larangan

- Jangan jalankan `npm run db:migrate-sqlite` di server yang sudah dipakai tim. Skrip itu meng-`TRUNCATE` semua data dan menimpanya dengan isi SQLite. Skrip ini hanya untuk go-live pertama (skenario A).
- Jangan migrasi tanpa backup `pg_dump` yang sudah dicek ukurannya.
- Jangan ubah kode aplikasi, schema, atau data secara manual untuk "membetulkan" hasil cek yang gagal. Lapor saja.
- Jangan commit atau tampilkan isi `.env`.
- Tampilan mobile belum responsif. Itu di luar cakupan brief ini.

## Langkah 0: tentukan skenario

```bash
sudo -u marketpulse bash -c 'set -a; . /opt/marketpulse-web/app/.env; set +a; psql "$DATABASE_URL" -At' <<'SQL'
SELECT conname FROM pg_constraint WHERE conrelid = 'customers'::regclass AND contype = 'u';
SQL
```

| Hasil | Skenario |
|---|---|
| Error `relation "customers" does not exist`, atau DB belum dibuat | A: go-live pertama dari MarketPulse Desktop |
| `customers_username_key` | B: DB sudah jalan dengan kunci lama, perlu migrasi |
| `customers_identity_key` saja | Migrasi sudah pernah jalan. Lakukan langkah B2, lalu B4 saja |

## Skenario A: go-live pertama

Ikuti `docs/DEPLOY.md` dari awal. Split sudah termasuk di langkah 3.3 (`npm run db:migrate-sqlite`). Dua hal yang perlu dicek:

- Log langkah 3.3 harus memuat baris `customers split per brand: { ordersRelabeled: …, customersSplit: … }`.
- Di langkah 3.4, `customers` di PG lebih banyak dari SQLite sebanyak `customersSplit`. Selisih ini normal. Tabel lain harus sama persis, kecuali `users` yang boleh lebih 1.

Setelah itu jalankan langkah B4 untuk verifikasi.

## Skenario B: DB yang sudah berjalan

### B1. Backup

```bash
sudo -u marketpulse bash -c 'set -a; . /opt/marketpulse-web/app/.env; set +a;
  pg_dump -Fc "$DATABASE_URL" -f /opt/marketpulse-web/backups/pre-brand-split_$(date +%F_%H%M).dump'
ls -lh /opt/marketpulse-web/backups/pre-brand-split_*.dump
```

File dump harus ada dan ukurannya wajar. Pada data 900 ribu order, ukurannya ratusan MB. Kalau ukurannya 0 atau hanya beberapa KB, berhenti.

Catat jumlah baris sebelum migrasi:

```bash
sudo -u marketpulse bash -c 'set -a; . /opt/marketpulse-web/app/.env; set +a;
  for t in customers orders onboarding_journey contact_log; do
    printf "%-20s %s\n" $t $(psql "$DATABASE_URL" -Atc "SELECT COUNT(*) FROM $t"); done'
```

### B2. Update kode

```bash
cd /opt/marketpulse-web/app
sudo -u marketpulse git fetch origin
sudo -u marketpulse git checkout main
sudo -u marketpulse git pull --ff-only
sudo -u marketpulse git log --oneline -1      # harus 59acd83 atau commit setelahnya
sudo -u marketpulse npm ci
sudo -u marketpulse npm run build
```

### B3. Migrasi

```bash
systemctl stop marketpulse-web
cd /opt/marketpulse-web/app
time sudo -u marketpulse npm run db:init
```

Output yang diharapkan:

```
Customers now keyed by (username, marketplace, brand): {
  ordersRelabeled: …, customersRehomed: …, customersSplit: …, customersCreated: …,
  ordersMoved: …, journeysMoved: …, contactsMoved: …, journeysReactivated: …
}
MarketPulse PostgreSQL schema initialized.
```

Pada data 8 Des (896.464 order), split butuh sekitar 1 sampai 2 menit, lalu hitung ulang data turunan sekitar 45 detik. Angkanya waktu itu: `ordersRelabeled: 1034`, `customersSplit: 19855`, `ordersMoved: 42907`. Data yang lebih baru akan memberi angka sedikit lebih besar.

Baris berbentuk `<nama langkah> after customer split: <pesan>` (misalnya `onboarding enrolment after customer split: ...`) berarti satu langkah hitung ulang gagal. Data split tetap tersimpan. Catat pesannya untuk laporan.

Kalau perintah error sebelum mencetak blok `Customers now keyed by`, transaksi sudah di-rollback dan DB tidak berubah. Berhenti dan lapor.

Lalu start service:

```bash
systemctl start marketpulse-web
journalctl -u marketpulse-web -n 30 --no-pager   # harus ada "listening on http://localhost:3100", tanpa error
curl -s http://localhost:3100/api/health          # {"ok":true}
```

### B4. Verifikasi

```bash
sudo -u marketpulse bash -c 'set -a; . /opt/marketpulse-web/app/.env; set +a; psql "$DATABASE_URL" -At' <<'SQL'
SELECT 'keys', string_agg(conname, ',') FROM pg_constraint
 WHERE conrelid = 'customers'::regclass AND contype = 'u';
SELECT 'order_mismatch', COUNT(*) FROM orders o JOIN customers c ON c.id = o.customer_id
 WHERE c.brand IS DISTINCT FROM o.brand OR c.marketplace IS DISTINCT FROM o.marketplace;
SELECT 'journey_mismatch', COUNT(*) FROM onboarding_journey j JOIN orders o ON o.order_id = j.order_id
  JOIN customers c ON c.id = j.customer_id WHERE c.brand IS DISTINCT FROM o.brand;
SELECT 'multi_active', COUNT(*) FROM (SELECT customer_id FROM onboarding_journey
 WHERE journey_status = 'Active' GROUP BY 1 HAVING COUNT(*) > 1) x;
SELECT 'rfm_missing', COUNT(*) FROM customers c
 WHERE c.total_orders > 0 AND NOT EXISTS (SELECT 1 FROM rfm_scores r WHERE r.customer_id = c.id);
SELECT 'counts', (SELECT COUNT(*) FROM customers), (SELECT COUNT(*) FROM orders),
       (SELECT COUNT(*) FROM onboarding_journey), (SELECT COUNT(*) FROM contact_log);
SQL
```

| Baris | Harus |
|---|---|
| `keys` | `customers_identity_key` saja |
| `order_mismatch` | `0` |
| `journey_mismatch` | `0` |
| `multi_active` | `0` |
| `rfm_missing` | `0` |
| `counts` | `orders` dan `contact_log` sama dengan B1. `customers` bertambah sebanyak `customersCreated`. `onboarding_journey` boleh bertambah sedikit karena enrolment baru |

Uji guard import dari UI: login sebagai Admin, buka Upload Data, pilih brand Amura, lalu upload file export Shopee yang isinya produk Reglow. Hasil yang benar:

- Brand di dialog konfirmasi otomatis berubah ke Reglow.
- Kalau dipaksa lewat API dengan brand Amura, import ditolak dengan pesan `File ini berisi produk Reglow (...), tapi brand yang dipilih Amura. Pilih brand Reglow lalu upload ulang.`

Jangan upload file yang belum pernah diimport hanya untuk tes. Pakai file lama, karena order duplikat akan dilewati.

## Rollback

Kode lama memakai `ON CONFLICT (username)` dan tidak jalan di DB yang sudah dipecah. Kalau perlu rollback, kode dan DB harus mundur bersama:

1. Jalankan `systemctl stop marketpulse-web`.
2. Restore DB: `pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" /opt/marketpulse-web/backups/pre-brand-split_<waktu>.dump`.
3. Kembalikan kode: `git checkout 7e6fa96`, lalu `npm ci && npm run build`.
4. Jalankan `systemctl start marketpulse-web`.

## Laporan ke manusia

Kirim ringkasan dengan isi:

- Skenario (A atau B) dan commit yang terpasang (`git log --oneline -1`).
- Blok `Customers now keyed by ...` atau `customers split per brand: ...` lengkap.
- Waktu `db:init` dari `time`.
- Semua baris hasil B4, plus jumlah baris dari B1.
- Error atau peringatan apa pun dari log dan `journalctl`.
- Path file backup.
