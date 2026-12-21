# Naik ke produksi: Supabase dan Vercel

Panduan memasang QA Task Manager di internet: database dan login di Supabase, website di Vercel. Disusun 21 Desember 2026 dari dokumentasi resmi dan Supabase CLI 3.6.0 yang ada di repo ini. Perintah ke Supabase online di sini **belum pernah dijalankan untuk proyek ini**, karena itu Langkah 2 adalah uji coba. Nama tombol di dashboard bisa sedikit berbeda.

Semua perintah sama di Bash, Fish, dan Zsh. Jalankan dari folder repo. Ganti tulisan di dalam `<...>` dengan nilai Anda, tanpa tanda kurungnya.

## Gambaran

1. Siapkan repo dan akun.
2. Coba semuanya di proyek Supabase percobaan, lalu hapus proyek itu.
3. Buat proyek Supabase produksi: tabel dan pengaturan login.
4. Pasang website di Vercel.
5. Masukkan data spreadsheet terbaru.
6. Periksa, lalu undang anggota tim.

Website dipasang sebelum data dimasukkan, karena link undangan admin memakai alamat website.

## Yang perlu diputuskan dulu

| Hal | Yang perlu diketahui |
|---|---|
| Paket Vercel | Paket Hobby (gratis) hanya untuk pemakaian "personal or non-commercial" ([Terms, bagian 4](https://vercel.com/legal/terms)). Alat kerja tim di perusahaan kemungkinan tidak termasuk. Pilihannya: paket Pro (20 dolar AS per bulan, dicek 21 Desember 2026), tanya ke Vercel, atau pakai hosting statis lain |
| Paket Supabase | Paket Free: dua proyek aktif, database 500 MB per proyek. Proyek yang sepi selama 7 hari bisa [dihentikan sementara](https://supabase.com/docs/guides/platform/free-project-pausing), dan [tidak ada backup otomatis](https://supabase.com/docs/guides/platform/backups). Kalau memakai Free, lakukan backup sendiri (lihat "Setelah berjalan") |
| Izin menyimpan data | Nama orang, judul ticket, dan link internal akan tersimpan di server Supabase. Pastikan perusahaan mengizinkannya |
| Ejaan project | Pastikan `projectMerges` di `import-data/config.json` sudah benar. Lebih mudah dibetulkan sebelum import daripada sesudahnya |

## Rahasia

- **Boleh ada di browser dan di Vercel:** Project URL dan *publishable key* (`sb_publishable_...`). Datanya dijaga oleh aturan akses di database (RLS).
- **Jangan pernah di repo, di Vercel, atau di chat:** *secret key* (`sb_secret_...`), kunci lama `service_role`, dan password database. Simpan di password manager.
- Jangan memberi awalan `VITE_` pada rahasia. Semua nilai berawalan itu ikut terkirim ke browser.
- Repo ini publik. Isi `import-data/`, file spreadsheet, dan file `.env` tidak boleh di-commit.

## Langkah 1: siapkan repo dan akun

1. Pastikan `vercel.json` ada di `main`. File itu mengarahkan semua alamat ke `index.html`. Tanpa file ini hanya halaman depan yang bisa dibuka langsung, sedangkan link undangan (`/join/...`) dan reload di halaman lain menampilkan 404.

2. Pastikan build berhasil:

   ```
   npm install
   npm run build
   ```

3. Siapkan akun Supabase dan Vercel. Akun Vercel perlu akses ke repo `aripurnomo2/Task-Manager-Web-v1`. Kalau Anda bukan pemilik akun GitHub itu, pemiliknya yang memberi izin saat repo disambungkan.

4. Masuk ke Supabase dari terminal. Browser akan terbuka untuk meminta izin:

   ```
   npx supabase login
   ```

## Langkah 2: uji coba di Supabase

Tujuannya membuktikan bahwa migrasi dan import berjalan di Supabase online, terutama batas ukuran dan waktu untuk `import.sql` (sekitar 460 KB). Proyek ini berisi data asli, jadi hapus setelah selesai.

1. Kerjakan **Langkah 3** untuk proyek bernama `qa-task-manager-trial`.
2. Isi `.env.local` dengan nilai proyek percobaan, supaya aplikasi di komputer Anda memakainya:

   ```
   VITE_SUPABASE_URL=https://<ref-percobaan>.supabase.co
   VITE_SUPABASE_ANON_KEY=<publishable key percobaan>
   ```

3. Kerjakan **Langkah 5** dengan `siteUrl` `http://127.0.0.1:5173` dan ref proyek percobaan.
4. Jalankan `npm run dev`, buka link di `import-data/invite.txt`, buat akun, lalu kerjakan daftar periksa di **Langkah 6**.
5. Kalau semuanya cocok, hapus proyek percobaan di pengaturan proyeknya. Kembalikan `.env.local` ke database lokal dengan `npm run env:local` (Supabase lokal harus menyala).

Kalau ada yang gagal, berhenti di sini. Belum ada yang terpengaruh.

## Langkah 3: proyek Supabase

### Buat proyek

1. Di [dashboard Supabase](https://supabase.com/dashboard), buat proyek baru, misalnya `qa-task-manager`.
2. Buat password database yang kuat dan simpan.
3. Pilih region yang paling dekat dengan tim. Region tidak bisa diganti begitu saja nanti.
4. Data API harus aktif, karena aplikasi memakainya. "Automatically expose new tables" boleh mati: migrasi di repo ini memberi izin tabel satu per satu.
5. Catat **ref** proyek: 20 huruf di alamat dashboard dan di Project URL (`https://<ref>.supabase.co`).

### Buat tabel

Selalu tulis ref di perintahnya, supaya jelas proyek mana yang diubah. Lihat dulu apa yang akan dijalankan:

```
npx supabase db push --remote=<ref> --dry-run
```

Daftarnya harus sama dengan isi `supabase/migrations/`. Kalau cocok, jalankan dan periksa hasilnya:

```
npx supabase db push --remote=<ref>
npx supabase migration list --remote=<ref>
```

Jangan mengubah tabel lewat SQL Editor atau Table Editor. Riwayat migrasinya jadi tidak cocok dan `db push` berikutnya gagal. Jangan pula memakai `supabase config push`, karena `config.jsonc` berisi alamat lokal.

### Atur login

Di **Authentication > Sign In / Providers**, bagian **Email**:

| Pengaturan | Nilai | Alasan |
|---|---|---|
| Email provider | Aktif | Orang masuk dengan email dan password |
| Confirm email | **Mati** | Website tidak mengirim email (PRD bagian 9). Kalau aktif, orang yang baru mendaftar tidak bisa masuk |
| Panjang minimum password | 8 | Sama dengan aturan di aplikasi |

Pendaftaran akun baru harus tetap diizinkan, karena anggota membuat akunnya sendiri lewat link undangan.

### Ambil URL dan kunci

Buka **Connect** di dashboard proyek, atau **Settings > API Keys**. Catat Project URL dan publishable key. Kunci lama `anon` masih bisa dipakai, tetapi Supabase akan menghentikannya mulai awal 2027.

## Langkah 4: website di Vercel

1. Di dashboard Vercel, klik **New Project** dan pilih repo `Task-Manager-Web-v1`.
2. Periksa pengaturannya:

   | Pengaturan | Nilai |
   |---|---|
   | Framework Preset | Vite |
   | Root Directory | folder utama repo |
   | Build Command | `npm run build` |
   | Output Directory | `dist` |
   | Node.js Version | 26.x (ada di Settings > Build and Deployment) |

3. Tambahkan dua environment variable, hanya untuk **Production**:

   | Nama | Nilai |
   |---|---|
   | `VITE_SUPABASE_URL` | Project URL produksi |
   | `VITE_SUPABASE_ANON_KEY` | publishable key produksi. Namanya tetap `ANON_KEY` karena itu yang dibaca aplikasi |

4. Klik **Deploy**. Setelah selesai, buka alamat produksinya, misalnya `https://<nama-proyek>.vercel.app`. Halaman Sign in harus muncul.
5. Buka `https://<nama-proyek>.vercel.app/create-account` langsung dari address bar. Kalau 404, `vercel.json` belum ikut ter-deploy.
6. Buka alamat yang sama di jendela privat. Kalau diminta login Vercel, periksa **Deployment Protection** di pengaturan proyek: alamat produksi harus terbuka untuk anggota tim.
7. Di Supabase, **Authentication > URL Configuration**, isi **Site URL** dengan alamat produksi. Saat ini tidak ada email yang memakainya, tetapi nilai bawaannya menunjuk ke `localhost`.

Mulai sekarang setiap push ke `main` langsung memperbarui website. Branch lain dan pull request mendapat alamat preview sendiri. Preview itu tidak bisa dipakai karena variabelnya hanya diisi untuk Production. Itu disengaja, supaya kode yang belum jadi tidak menyentuh data produksi.

Kalau environment variable diubah, jalankan **Redeploy**. Nilainya hanya dibaca saat build.

## Langkah 5: masukkan data

Penjelasan tiap file ada di `README.md`, bagian "Import dari spreadsheet".

1. Minta tim berhenti mengisi spreadsheet, lalu unduh versi terbarunya. Isian setelah unduhan ini tidak ikut pindah.
2. Di `import-data/config.json`, isi `siteUrl` dengan alamat website (untuk produksi: alamat Vercel). Periksa juga `adminEmail`, `projectMerges`, dan `inactive`.
3. Hapus `import-data/invite.txt`, supaya kode undangannya baru.
4. Buat file import, lalu baca `import-data/report.md`:

   ```
   npm run import:build -- "/path/ke/spreadsheet.xlsx"
   ```

5. Periksa ref-nya sekali lagi, lalu jalankan import. Data masuk seluruhnya atau batal seluruhnya:

   ```
   npx supabase db query --remote=<ref> -f import-data/import.sql
   ```

6. Simpan pembuktiannya sebelum ada yang mengubah task. `ok` harus `true` di semua baris:

   ```
   npx supabase db query --remote=<ref> --read-only -f import-data/proof.sql > import-data/proof.txt
   ```

## Langkah 6: periksa dan undang tim

Admin membuka link di `import-data/invite.txt` dan membuat akun dengan `adminEmail`. Link itu memberi akses admin, jadi kirim hanya ke orangnya. Lalu periksa:

- [ ] Dashboard terbuka dan sprint yang aktif benar.
- [ ] Jumlah task di halaman Export sama dengan jumlah yang dicetak `import:build`.
- [ ] Jam di Capacity sama dengan spreadsheet.
- [ ] Satu task milik sendiri bisa diubah, disimpan, dan tetap berubah setelah reload.
- [ ] Reload di halaman selain halaman depan tidak menampilkan 404.
- [ ] Task milik orang lain tidak bisa diubah.

Setelah itu, di halaman **Team**, pilih **Link email** pada setiap orang, lalu kirim link undangannya sendiri-sendiri. Website tidak mengirim email.

## Setelah berjalan

### Mengirim perubahan

Kalau ada migrasi baru, jalankan `db push` ke produksi **sebelum** push ke `main`. Push ke `main` langsung memperbarui website, dan kode baru bisa gagal kalau tabelnya belum ada.

### Membatalkan rilis

Di Vercel, buka proyeknya dan pilih **Instant Rollback** di bagian Production Deployment. Paket Hobby hanya bisa mundur satu versi. Setelah itu push baru tidak otomatis tampil sampai rollback dibatalkan. Rollback hanya mengembalikan website, bukan database.

### Backup database

Butuh Docker yang berjalan. Simpan **di luar folder repo**, karena isinya data asli:

```
npx supabase db dump --remote=<ref> -f "/path/di/luar/repo/skema.sql"
npx supabase db dump --remote=<ref> --data-only --use-copy -f "/path/di/luar/repo/data.sql"
```

Backup baru bisa diandalkan setelah pernah dicoba dipulihkan. Caranya belum diuji untuk proyek ini.

### Reset password

Tidak ada "lupa password" lewat email. Pastikan dulu siapa yang meminta, lalu:

1. Salin User UID orang itu dari **Authentication > Users**.
2. Buat file `.env.admin.local` di folder repo (sudah diabaikan git):

   ```
   SUPABASE_URL=https://<ref>.supabase.co
   SUPABASE_SECRET_KEY=<secret key>
   USER_ID=<User UID>
   NEW_PASSWORD=<password sementara, minimal 8 karakter>
   ```

3. Jalankan:

   ```
   node --env-file=.env.admin.local --input-type=module -e 'import { createClient } from "@supabase/supabase-js"; const e = process.env; const { error } = await createClient(e.SUPABASE_URL, e.SUPABASE_SECRET_KEY).auth.admin.updateUserById(e.USER_ID, { password: e.NEW_PASSWORD }); console.log(error ? error.message : "Password changed");'
   ```

4. Hapus `.env.admin.local`. Minta orangnya mengganti password itu di halaman Settings.

## Kalau ada masalah

| Gejala | Penyebab dan jalan keluar |
|---|---|
| Halaman kosong, console browser menulis `Missing Supabase settings` | Environment variable belum ada saat build. Isi untuk Production, lalu Redeploy |
| 404 saat membuka link undangan atau reload | `vercel.json` belum ada di `main` |
| Setelah mendaftar tidak bisa masuk | "Confirm email" masih aktif |
| `permission denied for table ...` | Ada migrasi yang belum masuk. Bandingkan dengan `migration list` |
| `A team named "Portament" already exists` | Import sudah pernah masuk ke proyek itu. Tidak ada yang berubah |
| `Import cancelled: ...` | Hasilnya tidak cocok dengan spreadsheet dan semuanya dibatalkan. Jangan dipaksa, cari penyebabnya dulu |
| Import ditolak karena terlalu besar atau terlalu lama | Jalankan file yang sama dengan `psql` memakai connection string **Session pooler** dari menu **Connect**: `psql "<connection string tanpa password>" -f import-data/import.sql`. `psql` perlu dipasang dulu dan akan menanyakan password |
| Website tidak bisa mengambil data setelah lama tidak dipakai | Proyek Supabase Free dihentikan sementara. Buka dashboard dan pilih **Resume project** |

## Sumber

Dicek 21 Desember 2026.

- Vercel: [Vite](https://vercel.com/docs/frameworks/frontend/vite), [environment variables](https://vercel.com/docs/environment-variables), [versi Node.js](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [deployment dari Git](https://vercel.com/docs/deployments/git), [Instant Rollback](https://vercel.com/docs/instant-rollback), [harga](https://vercel.com/pricing)
- Supabase: [migrasi](https://supabase.com/docs/guides/deployment/database-migrations), [API keys](https://supabase.com/docs/guides/api/api-keys), [pengaturan Auth](https://supabase.com/docs/guides/auth/general-configuration), [izin tabel untuk Data API](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically), [paket dan batasnya](https://supabase.com/docs/guides/platform/billing-on-supabase), [mengubah password lewat admin](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid)
