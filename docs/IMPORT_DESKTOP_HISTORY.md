# Impor histori MarketPulse Desktop ke web yang sudah dipakai

- Untuk: IT (agent AI)
- Dari: Fai
- Tanggal: 9 Desember 2026
- Syarat: brand split pilihan 1 sudah selesai (`customers_identity_key` ada) dan kode di `main` sudah berisi `scripts/import-desktop-history.js`.

## Apa yang dilakukan skrip

`npm run db:import-desktop -- <file.db>` menambahkan histori dari snapshot desktop ke DB web. Tidak ada data web yang dihapus atau ditimpa:

- Order yang `order_id`-nya sudah ada di web dilewati. Order lain masuk bersama item-nya. Customer dibuat per (username, marketplace, brand).
- Journey onboarding web untuk order yang sama tetap memakai nilai web. Checkpoint yang di web masih `Pending` diisi dari desktop. Setiap customer tetap punya paling banyak satu journey Active.
- `contact_log` yang sudah ada di web (customer, waktu, source, checkpoint, agent sama) dilewati.
- Voucher, membership, KPI target, segment, upload log, dan retention lines hanya ditambah kalau belum ada.
- Akun `users` dan password tidak disentuh. Nama agent desktop diganti ke username web lewat `--agent-map`.

Tanpa `--apply`, skrip berjalan sebagai dry-run. Semua perubahan di-rollback, dan hanya laporan yang dicetak.

## Hasil uji di salinan lokal

DB uji: snapshot penuh dikurangi semua data sebelum 8 Nov, untuk meniru web. Hasil dry-run:

- `orders` 77.835 menjadi 907.857, sama dengan snapshot.
- `contact_log` 8.825 menjadi 39.298, sama dengan snapshot. Tidak ada kontak yang dobel.
- `multiActiveCustomers` 0, `orderCustomerMismatch` 0.
- Durasi 2,5 menit, ditambah rebuild RFM/CLTV setelah `--apply`.

## Langkah

Jalankan di luar jam kerja CS, atau minta Fai mengatur downtime baru. Skrip mengunci tabel order dan customer selama sekitar 3 sampai 10 menit.

1. Backup dulu, sama seperti Step 2 brief brand split (`pg_dump`).
2. Siapkan file snapshot (Step 3 brief: Drive link, cek SHA-256 `d577b71f411f5682d3c6f9562005c43754d59cabfcf99e69aa433f2f22088ff6`, extract ke `$IMP`).
3. Cek username CS di web:
   ```bash
   sudo -u postgres psql -d "$PGDB" -Atc "SELECT username FROM users ORDER BY 1"
   ```
   Username desktop adalah `aeni`, `kiki`, dan `mnfai`. Petakan yang punya pasangan di web, misalnya `aeni=cs_aeni,kiki=cs_kiki`.
4. Jalankan dry-run:
   ```bash
   cd "$APP" && sudo -u "$APPUSER" npm run db:import-desktop -- "$IMP/MarketPulse_Backup_20261208_154702.db" --agent-map aeni=cs_aeni,kiki=cs_kiki
   ```
   Kirim JSON laporannya ke Fai. Pastikan `webAfter.multiActiveCustomers` dan `webAfter.orderCustomerMismatch` bernilai 0, dan `webBefore.orders` sama dengan jumlah order web saat ini.
5. Kalau Fai setuju, stop service, jalankan perintah yang sama dengan tambahan `--apply`, lalu start service:
   ```bash
   sudo systemctl stop "$SVC"
   cd "$APP" && sudo -u "$APPUSER" npm run db:import-desktop -- "$IMP/MarketPulse_Backup_20261208_154702.db" --agent-map aeni=cs_aeni,kiki=cs_kiki --apply
   sudo systemctl start "$SVC"
   ```
6. Hapus file snapshot (Step 7 brief), lalu kirim laporan ke Fai.

Kalau gagal di tengah jalan, transaksi di-rollback dan DB tetap seperti sebelum skrip dijalankan. Kalau hasilnya salah setelah `--apply`, restore dari backup langkah 1. Data yang diinput CS setelah backup akan hilang.
