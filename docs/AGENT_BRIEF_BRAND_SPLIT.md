# Brief agent: deploy fix brand split MarketPulse Web

Brief ini untuk agent (Claude Code atau sejenisnya) yang menjalankan deploy di server tim IT. Isinya lengkap: latar belakang bug, apa yang diubah, hasil uji, langkah deploy, verifikasi, rollback, dan format laporan. Jalankan langkahnya berurutan. Berhenti dan lapor ke manusia kalau ada hasil cek yang tidak sesuai.

## Konteks

- Repo: `git@github.com:mnfaiwork-ops/marketpulse-web.git`, branch `main`. Fix ada di merge commit `59acd83` (PR #1).
- Stack: Express + React (Vite) + PostgreSQL 18. Service systemd `marketpulse-web`, port 3100. Kode di `/opt/marketpulse-web/app`, dijalankan oleh user `marketpulse`, env di `/opt/marketpulse-web/app/.env` (`DATABASE_URL`).
- Panduan deploy umum: `docs/DEPLOY.md`.

## Latar belakang

### Gejala

Bug dilaporkan CS tanggal 9 Des 2026. Di Follow Up Existing dengan filter Brand = Amura, muncul customer yang produk terakhirnya Reglow, dan sebaliknya. Angka per brand di dashboard, RFM, onboarding, dan performa CS ikut tercampur.

### Penyebab

Ketiga penyebab di bawah sudah dicek di data.

1. Customer dikunci hanya dengan `username`. Pembeli yang membeli Amura lalu Reglow tersimpan sebagai satu baris customer, dengan brand dari upload pertama. Order Reglow-nya ikut menempel di customer "Amura", sehingga halaman yang memfilter `customers.brand` menampilkan produk brand lain. Ada 19.855 username yang membeli kedua brand.
2. Import tidak mengecek brand. Brand diambil dari dropdown, jadi file Reglow yang diupload saat dropdown masih Amura masuk sebagai Amura. Di data ada 1.034 order produk Amura yang berlabel Reglow, sebagian besar dari upload bulan Juni.
3. Layar Upload memakai brand yang sudah basi. Brand dicatat saat file ditarik ke antrian. Kalau CS mengganti dropdown sesudahnya, file tetap diimport dengan brand lama.

Saat menguji migrasi ditemukan satu masalah lagi. Query enrolment onboarding (`onboarding.enrollCustomers`, jalan setelah setiap import) memakai `NOT IN (SELECT order_id FROM onboarding_journey)`. Dengan `work_mem` default 4 MB, PostgreSQL tidak bisa membuat hash untuk subquery itu dan men-scan sekitar 550 ribu baris journey untuk setiap order. Di data penuh query ini jalan lebih dari 10 menit sebelum dibatalkan. Setelah ditulis ulang, waktunya 1,4 detik.

### Perubahan

| File | Isi |
|---|---|
| `server/db/brandSplit.js` (baru) | Deteksi brand dari nama produk, guard import, dan migrasi customer per brand |
| `server/db/schema.sql` | `customers.username` tidak lagi `UNIQUE`. Kunci baru dipasang oleh `brandSplit.js` |
| `server/db/init.js` | Menjalankan migrasi customer sekali, kalau DB masih memakai kunci lama |
| `server/db/importParser.js` | Upsert customer memakai `ON CONFLICT (username, marketplace, brand)`. File yang mayoritas produknya brand lain ditolak. Preview mengirim `detectedBrand` |
| `server/db/onboarding.js` | Query kandidat enrolment memakai anti-join dan CTE, tanpa `NOT IN` |
| `src/screens/UploadData.jsx` | Brand diambil dari isi file (`detectedBrand`), lalu dropdown. Progress bar tidak lagi membaca state lama |
| `scripts/migrate-sqlite-to-pg.js` | Migrasi SQLite ke PG langsung memecah customer per brand dan menghitung ulang data turunan |
| `test/webPg.test.js` | Dua tes baru: pembeli dua brand, dan migrasi dari kunci lama |
| `docs/DEPLOY.md` | Langkah 3.3, 3.4, dan 7 disesuaikan |

### Identitas customer yang baru

```
UNIQUE NULLS NOT DISTINCT (username, marketplace, brand)   -- constraint: customers_identity_key
```

Satu pembeli Amura dan Reglow di Shopee sekarang menjadi dua baris customer, satu per brand. Begitu juga satu username di Shopee dan TikTok.

### Guard import

`checkUploadBrand` menghitung baris yang nama produknya memuat kata `Amura` atau `Reglow`. Import ditolak kalau jumlah baris brand lain lebih dari 0 dan tidak kalah dari baris brand yang dipilih. Contoh pesan ke CS:

```
File ini berisi produk Reglow (812 dari 950 baris), tapi brand yang dipilih Amura. Pilih brand Reglow lalu upload ulang.
```

Nama produk tanpa kata brand (misalnya bundle custom) tidak dihitung, jadi tidak memicu penolakan.

### Migrasi data (`migrateCustomerIdentity`)

Migrasi dipanggil dari `npm run db:init`, saat server start, dan dari `npm run db:migrate-sqlite`. Semua langkah di bawah berjalan dalam satu transaksi:

1. Label ulang order. Brand produk ditentukan dari kata di nama produk. Kalau namanya tidak memuat kata brand, brand diambil dari brand yang dipakai minimal 95% dari minimal 20 order produk itu. Order yang brand-nya berbeda diubah, termasuk `retention_lines`.
2. Pecah customer. Setiap kombinasi (customer, brand, marketplace) dari order-nya mendapat satu baris customer. Kombinasi yang sama dengan brand dan marketplace di baris customer tetap memakai id lama. Kalau kombinasi itu tidak punya order, baris customer dipindah ke kombinasi order pertamanya. Kombinasi lain mendapat baris baru yang menyalin `recipient_name`, `phone`, `city`, `province`, dan `created_at`.
3. Pindahkan data terkait. Order, onboarding journey (mengikuti order-nya), dan `contact_log` yang terikat ke journey ikut pindah ke customer yang benar.
4. Aktifkan kembali journey. Journey yang berstatus Graduated hanya karena tergeser order brand lain (`superseded_by_new_order`) diaktifkan lagi.
5. Hitung ulang dan pasang kunci. `total_orders`, `total_spend`, dan `last_order_date` dihitung ulang. Baris `rfm_scores` dan `customer_cltv` yang basi dihapus. Kunci baru dipasang dan kunci lama dibuang.

Setelah commit, `refreshDerived()` menghitung ulang RFM, flag repeat, retention ledger, enrolment onboarding, dan CLTV.

Migrasi ini idempoten. Kalau `customers_identity_key` sudah ada dan kunci lama sudah hilang, migrasi tidak melakukan apa-apa.

### Hasil uji di salinan data 8 Des (896.464 order)

| | Nilai |
|---|---|
| Order dilabel ulang | 1.034 |
| Customer dipindah ke kombinasi order pertamanya | 609 |
| Customer dipecah / baris baru | 19.855 / 19.855 |
| Order dipindah | 42.907 |
| Journey dipindah | 22.861 |
| Contact log dipindah | 2.213 |
| Total customer | 527.224 menjadi 547.079 |
| Order dengan brand/marketplace beda dari customer-nya | 0 |
| Customer dengan lebih dari 1 journey Active | 0 |
| Waktu split + hitung ulang | sekitar 1 sampai 2 menit, ditambah 43 detik |

Semua tes lolos (`npm test`, 12/12).

### Dampak ke tim CS

Sampaikan poin ini ke manusia di laporan akhir supaya diteruskan ke CS:

- Pembeli dua brand muncul dua kali di daftar customer, sekali di Amura dan sekali di Reglow. Perilaku ini disengaja.
- `followup_status`, catatan follow-up, dan log kontak yang tidak terikat journey tetap di baris customer lama, yaitu brand yang dulu tercatat di customer itu. Baris brand kedua mulai dengan status follow-up kosong.
- Upload dengan dropdown brand yang salah sekarang ditolak dengan pesan di atas.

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
- Poin "Dampak ke tim CS" di atas.
