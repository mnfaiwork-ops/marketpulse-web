# MarketPulse Web: impor data Desktop ke server live, sekaligus fix brand split

- Untuk: agent Tim IT
- Dari: Fai (pemilik aplikasi)
- Tanggal: 9 Desember 2026
- App: `https://mp.sinergisuperapp.com` (sudah deploy dan jalan, database masih kosong)
- Repo: `git@github.com:mnfaiwork-ops/marketpulse-web.git`, branch `main`, wajib berisi commit `59acd83`

Brief ini menggantikan brief 8 Des ("Brief import data desktop ke server live"), yang belum sempat dijalankan. Semua langkah ada di file ini. Jalankan berurutan dan berhenti kalau satu langkah tidak sesuai kriteria.

## Latar belakang

MarketPulse Web sudah online, tapi database-nya masih kosong (hanya akun bawaan). Data tim CS ada di MarketPulse Desktop (SQLite). Fai sudah mengirim backup database desktop lewat Google Drive. Tugas IT: impor file itu ke database PostgreSQL app yang sedang live, memakai skrip yang ada di repo.

Skrip impor mengosongkan dulu tabel data utama, termasuk `users`, lalu mengisinya dari file desktop. Semua yang sudah dibuat di web (akun, API key, to-do CRM, data uji) akan hilang. Fai sudah setuju dengan ini.

Bedanya dengan brief 8 Des: kode di `main` sekarang membawa fix untuk bug data Amura dan Reglow yang tercampur (detail di Lampiran A). Saat impor, skrip juga memecah customer per brand. Akibatnya jumlah `customers` di web lebih banyak dari file desktop, dan itu memang diharapkan. Angka acuan di Step 5 sudah memperhitungkan ini.

---

## 1. Aturan

1. Jangan mencetak, menyalin, atau mengirim isi `.env`, password DB, `SESSION_SECRET`, API key, atau password file 7z.
2. Jalankan `node` dan `npm` sebagai user yang menjalankan service app, tidak sebagai `root`.
3. Jangan `git commit` atau `git push` dari server.
4. Ambil backup database yang sekarang (Step 2) sebelum impor. Jangan lanjut kalau backup gagal.
5. `npm run db:migrate-sqlite` dijalankan sekali saja, di Step 4, saat service dihentikan. Jangan pernah dijalankan lagi setelah tim mulai memakai web, karena skrip itu mengosongkan seluruh data.
6. File 7z dan hasil ekstraknya berisi data pribadi seluruh customer (nama, nomor HP, alamat). Jangan diteruskan ke orang lain. Hapus salinan di laptop IT setelah file sampai di server.
7. Kalau satu langkah tidak sesuai kriteria, berhenti dan laporkan ke Fai sebelum lanjut.
8. Jangan ubah kode aplikasi, schema, atau data secara manual untuk "membetulkan" hasil cek yang gagal. Lapor saja.
9. Jangan mengubah app lain di server yang sama. Tidak boleh ada restart PostgreSQL.

---

## 2. File dari Fai

- Nama: `MarketPulse_Backup_20261208_154702.7z` (178 MB)
- Lokasi: https://drive.google.com/file/d/14x_nypKcRohAMYpHmvTFDYuTQpHJtq65/view (akses hanya Fai dan Tim IT)
- SHA-256: `d577b71f411f5682d3c6f9562005c43754d59cabfcf99e69aa433f2f22088ff6`
- Isi: database SQLite MarketPulse Desktop per 8 Des 2026 15:47, sekitar 1,6 GB setelah diekstrak. Kalau 7z meminta password, minta ke Fai lewat WA.

---

## 3. Langkah (urut, berhenti kalau ada yang gagal)

Isi dulu variabel ini sesuai server (Tim IT yang tahu nilainya):

```bash
APP=/path/ke/marketpulse-web        # folder app yang berisi .env
SVC=nama-service-systemd             # service yang menjalankan app
APPUSER=user-app                     # user Linux pemilik/penjalan app
PGDB=nama-database                   # database PostgreSQL app
IMP=/var/lib/marketpulse-import      # folder kerja sementara
```

### Step 1: Pre-flight dan update kode

```bash
cd "$APP" && sudo -u "$APPUSER" git log -1 --oneline
sudo -u "$APPUSER" git merge-base --is-ancestor 59acd83 HEAD && echo "fix brand split ada" || echo "PERLU UPDATE"
sqlite3 --version; 7z i | head -3
df -h "$APP" /var/lib/postgresql
free -h
sudo -u postgres psql -d "$PGDB" -Atc "SELECT 'users', count(*) FROM users UNION ALL SELECT 'orders', count(*) FROM orders;"
```

Kalau tercetak `PERLU UPDATE`, update kode dulu, lalu ulangi cek `merge-base` sampai tercetak `fix brand split ada`:

```bash
cd "$APP"
sudo -u "$APPUSER" git pull --ff-only
sudo -u "$APPUSER" -H npm ci
sudo -u "$APPUSER" -H npm run build
```

Kriteria:

- `merge-base` mencetak `fix brand split ada`. Tanpa commit ini, data Amura dan Reglow akan tercampur lagi.
- `sqlite3` dan `7z` tersedia. Kalau belum: `sudo apt-get install -y sqlite3 p7zip-full`.
- Disk kosong minimal 6 GB (file 7z + ekstrak 1,6 GB + database sekitar 1,3 GB + backup).
- `orders` masih 0 atau hanya data uji. Kalau sudah ada data asli di web, berhenti dan tanya Fai.

### Step 2: Backup database yang sekarang

```bash
sudo install -d -o postgres -g postgres -m 700 /var/backups/marketpulse
sudo -u postgres pg_dump -Fc -d "$PGDB" -f /var/backups/marketpulse/pre-import-$(date +%F-%H%M).dump
sudo ls -lh /var/backups/marketpulse
```

### Step 3: Kirim, cek, dan ekstrak file

Unduh dari Drive ke laptop IT, lalu kirim ke home user IT di server (bukan ke `/tmp`):

```bash
scp MarketPulse_Backup_20261208_154702.7z <user-it>@<server>:~/
```

Di server:

```bash
sudo install -d -o "$APPUSER" -g "$APPUSER" -m 700 "$IMP"
sudo mv ~/MarketPulse_Backup_20261208_154702.7z "$IMP/"
sudo chown "$APPUSER:$APPUSER" "$IMP/MarketPulse_Backup_20261208_154702.7z"

# hash harus sama persis dengan bagian 2
sudo -u "$APPUSER" sha256sum "$IMP/MarketPulse_Backup_20261208_154702.7z"

sudo -u "$APPUSER" 7z x "$IMP/MarketPulse_Backup_20261208_154702.7z" -o"$IMP"
DB=$(sudo find "$IMP" -name '*.db' | head -1); echo "$DB"
sudo -u "$APPUSER" sqlite3 -readonly "$DB" "PRAGMA quick_check;"     # harus: ok
```

### Step 4: Impor

```bash
sudo systemctl stop "$SVC"
cd "$APP"
sudo -u "$APPUSER" -H npm run db:migrate-sqlite -- "$DB" 2>&1 | sudo tee "$IMP/import.log"
sudo -u "$APPUSER" -H npm run db:init
sudo systemctl start "$SVC"
sleep 3; sudo journalctl -u "$SVC" -n 20 --no-pager           # tanpa error
```

- Skrip membaca koneksi database dari `$APP/.env`, jadi harus dijalankan dari folder app.
- Jalankan di dalam `tmux` atau `screen` supaya tidak putus kalau SSH terputus. Jangan dihentikan di tengah jalan. Di laptop Fai, impor file yang sama butuh sekitar 3 menit 40 detik, termasuk split dan hitung ulang.
- Impor berjalan dalam satu transaksi. Kalau gagal, database kembali seperti sebelum impor. Nyalakan lagi service (`sudo systemctl start "$SVC"`) dan laporkan baris error terakhir ke Fai.
- `db:init` tidak boleh mencetak `Customers now keyed by ...`, karena split sudah jalan saat impor. Kalau baris itu muncul, kode di server belum berisi commit `59acd83`. Laporkan.

Log impor harus memuat baris berikut. Angka ini hasil uji impor file yang sama di laptop Fai, jadi di server harus sama persis:

```
customers split per brand: {
  ordersRelabeled: 1034,
  customersRehomed: 609,
  customersSplit: 20121,
  customersCreated: 20121,
  ordersMoved: 43344,
  journeysMoved: 23210,
  contactsMoved: 2268,
  journeysReactivated: 0
}
```

Akhir log: `Migration complete` lalu `Done.`

### Step 5: Cek jumlah data

```bash
sudo -u postgres psql -d "$PGDB" -Atc "SELECT 'users', count(*) FROM users UNION ALL SELECT 'customers', count(*) FROM customers UNION ALL SELECT 'orders', count(*) FROM orders UNION ALL SELECT 'order_items', count(*) FROM order_items UNION ALL SELECT 'onboarding_journey', count(*) FROM onboarding_journey UNION ALL SELECT 'segments', count(*) FROM segments UNION ALL SELECT 'contact_log', count(*) FROM contact_log;"
sudo -u postgres psql -d "$PGDB" -Atc "SELECT max(order_date) FROM orders;"
sudo -u postgres psql -d "$PGDB" -Atc "SELECT username, role FROM users ORDER BY id;"
```

Angka acuan (dari uji impor file yang sama di laptop Fai, kode `main` dengan fix brand split):

| Tabel | Jumlah |
|---|---|
| `users` | 4: `mnfai` (Admin), `kiki` (Staff), `aeni` (Staff), `purchasing` (Purchasing) |
| `customers` | 555.005 (534.884 di file desktop, ditambah 20.121 hasil split per brand) |
| `orders` | 907.857 |
| `order_items` | 921.322 |
| `onboarding_journey` | 542.740 |
| `segments` | 22 |
| `contact_log` | 39.298 |
| `max(order_date)` | `2026-12-08 08:03` |

Kalau ada yang berbeda, laporkan ke Fai sebelum lanjut.

### Step 6: Cek data Amura dan Reglow sudah terpisah

```bash
sudo -u postgres psql -d "$PGDB" -At <<'SQL'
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
SQL
```

| Baris | Harus |
|---|---|
| `keys` | `customers_identity_key` saja |
| `order_mismatch` | `0` |
| `journey_mismatch` | `0` |
| `multi_active` | `0` |
| `rfm_missing` | `0` |

Kalau server memakai role read-only terpisah untuk fitur query API/MCP, cek role itu masih bisa membaca tabel `orders` dan tetap tidak bisa membaca `users`, `remember_tokens`, `api_keys`.

### Step 7: Bersihkan

Setelah angka cocok, hapus hasil ekstrak. File 7z disimpan sampai Fai konfirmasi data di web sudah benar.

```bash
sudo find "$IMP" -name '*.db*' -delete
sudo ls -l "$IMP"
```

### Step 8: Cek dari luar

```bash
curl -s -o /dev/null -w "halaman utama (200): %{http_code}\n" https://mp.sinergisuperapp.com/
curl -s -w "  <- health (200)\n" https://mp.sinergisuperapp.com/api/health
systemctl show "$SVC" -p MemoryCurrent
df -h /var/lib/postgresql
```

Kalau agent punya akses browser, uji juga dari UI (kalau tidak, Fai yang mengujinya):

- Login sebagai Admin, buka Follow Up Existing, filter Brand = Amura. Tidak boleh ada customer dengan produk terakhir Reglow, dan sebaliknya.
- Buka Upload Data, pilih brand Amura, lalu pilih file export Shopee yang isinya produk Reglow. Brand di dialog konfirmasi harus otomatis berubah ke Reglow. Pakai file yang sudah pernah diimport, supaya order duplikat dilewati.

---

## 4. Rollback

Kalau data di web ternyata salah, kembalikan database ke backup Step 2:

```bash
sudo systemctl stop "$SVC"
sudo -u postgres pg_restore --clean --if-exists --no-owner --role=<role-db-app> -d "$PGDB" /var/backups/marketpulse/pre-import-<tanggal>.dump
sudo systemctl start "$SVC"
```

Tim CS tetap bisa memakai MarketPulse Desktop. Data di desktop tidak diubah oleh proses ini.

---

## 5. Dampak ke tim CS (untuk diteruskan Fai)

- Pembeli dua brand muncul dua kali di daftar customer, sekali di Amura dan sekali di Reglow. Perilaku ini disengaja.
- `followup_status`, catatan follow-up, dan log kontak yang tidak terikat journey tetap di baris customer lama, yaitu brand yang dulu tercatat di customer itu. Baris brand kedua mulai dengan status follow-up kosong.
- Upload dengan dropdown brand yang salah sekarang ditolak dengan pesan seperti `File ini berisi produk Reglow (812 dari 950 baris), tapi brand yang dipilih Amura. Pilih brand Reglow lalu upload ulang.`

---

## 6. Format laporan balik ke Fai

Mohon balas ringkas:

1. Hasil Step 1 (commit, hasil `merge-base`, versi `sqlite3` dan `7z`, disk, jumlah `users`/`orders` sebelum impor).
2. Nama dan ukuran file backup Step 2.
3. Hash cocok atau tidak, hasil `quick_check`, baris `customers split per brand: ...`, dan 2 baris terakhir log impor.
4. Hasil Step 5 dibanding angka acuan.
5. Semua baris hasil Step 6.
6. Hasil Step 8 (kode HTTP, memori service, sisa disk, uji UI kalau ada) dan error di log service kalau ada.

---

## Lampiran A: detail fix brand split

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

## Lampiran B: update kode setelah web dipakai tim

Untuk rilis berikutnya. Backup dulu, lalu update:

```bash
sudo -u postgres pg_dump -Fc -d "$PGDB" -f /var/backups/marketpulse/pre-deploy-$(date +%F-%H%M).dump
cd "$APP"
sudo -u "$APPUSER" git pull --ff-only
sudo -u "$APPUSER" -H npm ci
sudo -u "$APPUSER" -H npm run build
sudo -u "$APPUSER" -H npm run db:init     # migrasi schema, idempoten
sudo systemctl restart "$SVC"
curl -s https://mp.sinergisuperapp.com/api/health
```

Database yang customer-nya masih dikunci `UNIQUE (username)` otomatis dipecah per brand saat `npm run db:init` atau saat server start, sekali saja. Log-nya `Customers now keyed by (username, marketplace, brand): {...}`. Pada 900 ribu order butuh sekitar 1 sampai 2 menit.

Kode lama memakai `ON CONFLICT (username)` dan tidak jalan di database yang sudah dipecah. Kalau perlu rollback kode ke sebelum `59acd83`, database juga harus di-restore dari backup sebelum split.
