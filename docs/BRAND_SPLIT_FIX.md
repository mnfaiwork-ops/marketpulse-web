# Fix: data Amura dan Reglow tercampur

Brief untuk tim IT. Rilis ini memperbaiki bug yang dilaporkan CS tanggal 9 Des 2026, dan mengubah cara customer disimpan di database. Baca bagian "Yang harus dilakukan IT" sebelum deploy.

## Gejala

Di Follow Up Existing dengan filter Brand = Amura, muncul customer yang produk terakhirnya Reglow. Hal yang sama terjadi di arah sebaliknya. Angka per brand di dashboard, RFM, onboarding, dan performa CS ikut tercampur.

## Penyebab

Ketiga penyebab di bawah sudah dicek di data.

1. Customer dikunci hanya dengan `username`. Pembeli yang membeli Amura lalu Reglow tersimpan sebagai satu baris customer. Brand di baris itu adalah brand dari upload pertama. Order Reglow-nya ikut menempel di customer "Amura", sehingga halaman yang memfilter `customers.brand` menampilkan produk brand lain. Ada 19.855 username yang membeli kedua brand.
2. Import tidak mengecek brand. Brand diambil dari dropdown. File Reglow yang diupload saat dropdown masih Amura langsung masuk sebagai Amura. Di data ada 1.034 order produk Amura yang berlabel Reglow, sebagian besar dari upload bulan Juni.
3. Layar Upload memakai brand yang sudah basi. Brand dicatat saat file ditarik ke antrian. Kalau CS mengganti dropdown sesudahnya, file tetap diimport dengan brand lama.

Saat menguji migrasi ditemukan satu masalah lagi. Query enrolment onboarding (`onboarding.enrollCustomers`, jalan setelah setiap import) memakai `NOT IN (SELECT order_id FROM onboarding_journey)`. Dengan `work_mem` default 4 MB, PostgreSQL tidak bisa membuat hash untuk subquery itu, sehingga untuk setiap order ia men-scan sekitar 550 ribu baris journey. Di data penuh query ini jalan lebih dari 10 menit sebelum saya batalkan. Setelah ditulis ulang, waktunya 1,4 detik.

## Perubahan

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

Semua langkah di bawah berjalan dalam satu transaksi:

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

## Dampak ke tim CS

- Pembeli dua brand muncul dua kali di daftar customer, sekali di Amura dan sekali di Reglow. Perilaku ini disengaja.
- `followup_status`, catatan follow-up, dan log kontak yang tidak terikat journey tetap di baris customer lama, yaitu brand yang dulu tercatat di customer itu. Baris brand kedua mulai dengan status follow-up kosong.
- Upload dengan dropdown brand yang salah sekarang ditolak dengan pesan di atas.

## Yang harus dilakukan IT

### A. Go-live pertama (dari MarketPulse Desktop)

Ikuti `docs/DEPLOY.md` seperti biasa. Split sudah termasuk di `npm run db:migrate-sqlite` (langkah 3.3). Di langkah 3.4, jumlah `customers` di PG memang lebih banyak dari SQLite sebanyak `customersSplit` di log.

### B. Database PostgreSQL yang sudah berjalan

1. Backup dulu:
   ```bash
   pg_dump -Fc "$DATABASE_URL" -f pre-brand-split_$(date +%F_%H%M).dump
   ```
2. Deploy kode, lalu jalankan migrasi. Server yang di-restart juga menjalankan langkah yang sama secara otomatis, tapi menjalankannya manual membuat log lebih mudah dibaca:
   ```bash
   npm ci && npm run build
   npm run db:init      # log: "Customers now keyed by (username, marketplace, brand): {...}"
   systemctl restart marketpulse-web
   ```
3. Verifikasi. Hasil yang diharapkan: `customers_identity_key`, lalu `0`, `0`, `0`.
   ```sql
   SELECT string_agg(conname, ',') FROM pg_constraint
    WHERE conrelid = 'customers'::regclass AND contype = 'u';
   SELECT COUNT(*) FROM orders o JOIN customers c ON c.id = o.customer_id
    WHERE c.brand IS DISTINCT FROM o.brand OR c.marketplace IS DISTINCT FROM o.marketplace;
   SELECT COUNT(*) FROM onboarding_journey j JOIN orders o ON o.order_id = j.order_id
     JOIN customers c ON c.id = j.customer_id WHERE c.brand IS DISTINCT FROM o.brand;
   SELECT COUNT(*) FROM (SELECT customer_id FROM onboarding_journey
    WHERE journey_status = 'Active' GROUP BY 1 HAVING COUNT(*) > 1) x;
   ```

### Rollback

Kode lama tidak bisa dipakai di DB yang sudah dipecah, karena kode lama memakai `ON CONFLICT (username)`. Kalau perlu rollback:

1. Stop service.
2. Restore `pre-brand-split_*.dump` dengan `pg_restore --clean --if-exists`.
3. Checkout commit sebelumnya.
4. Build, lalu start service.
