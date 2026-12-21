# QA Task Manager

Rencana dan preview untuk website pencatat pekerjaan tim QA per sprint, pengganti spreadsheet yang dipakai sekarang.

## Status

Skema database (tabel, constraint, RLS dan fungsi RPC di `supabase/`) dan tes RLS-nya (`tests/db/`) sudah ada. Aplikasinya sudah punya Sign in, Create an account, link undangan, Choose a team, sidebar tim, halaman Settings, halaman Team (nama tim, orang dan hak akses, undangan, project), halaman Sprints (panjang sprint, buat, ubah, aktifkan, tutup, buka lagi, hapus), daftar QA tasks dan Automation (per ticket, filter, ubah status dan jam aktual di baris dengan Save, Undo, dan Save all), My work, form Add new task / Edit task, halaman ticket dengan riwayatnya, Dashboard (panel per jenis kerja dengan sprintnya sendiri, lalu Needs attention), dan Capacity (jam tersedia per orang per bulan dibanding pekerjaan yang dicatat, dengan baris sendiri yang bisa diisi). Halaman Export mengunduh task atau kapasitas sebagai CSV atau Excel dengan kriteria yang sama seperti filter daftar task, dan bisa dibuka langsung dari daftar lewat tombol Export these. Data lama dari spreadsheet dimasukkan sekali lewat skrip import, lengkap dengan pembuktian angkanya. Repo ini juga berisi dokumen rencana dan sebuah preview statis untuk mencoba alur dan tampilan. `docs/PRD.md` masih draft untuk direview (revisi 6).

## Isi repo

| Path | Isi |
|---|---|
| `docs/PRD.md` | Apa yang dibangun: pengguna dan hak akses, konsep data, halaman, rumus, migrasi dari spreadsheet, pendekatan teknis, aturan akses, dan daftar keputusan |
| `docs/DESIGN.md` | Arah tampilan: warna, huruf, tata letak, gerak |
| `docs/DEPLOY.md` | Cara naik ke produksi dengan Supabase dan Vercel |
| `preview/` | Preview yang bisa diklik: `index.html`, `styles.css`, `app.js`, dan font di `fonts/` |
| `supabase/` | Konfigurasi Supabase lokal (`config.jsonc`) dan migrasi database |
| `tests/db/` | Tes Vitest yang memanggil API Supabase lokal dengan akun sungguhan |
| `src/`, `index.html`, `public/` | Aplikasi React (Vite + TypeScript) |
| `scripts/import/`, `tests/import/` | Skrip import dari spreadsheet dan tesnya. Tesnya memakai data karangan |
| `tests/e2e/` | Tes Playwright untuk alur lengkap di browser |
| `vercel.json` | Pengaturan Vercel: semua alamat diarahkan ke `index.html` |
| `package.json` | Semua perintah npm (lihat tabel di bawah) |
| `AGENTS.md` | Aturan kerja untuk agen AI di repo ini (`CLAUDE.md` hanya menunjuk ke file ini) |

## Yang akan dibangun

- Setiap anggota mencatat pekerjaannya per sprint. Semua anggota tim melihat progress seluruh tim, tapi hanya bisa mengubah catatannya sendiri.
- Satu website dipakai banyak tim tanpa datanya tercampur.
- Dua jenis kerja, QA tasks dan Automation, masing-masing dengan sprintnya sendiri.
- Dashboard, ringkasan per anggota, dan kapasitas dihitung otomatis dari catatan itu.
- Export ke CSV dan XLSX.
- Login dengan email dan password.

Rencana teknisnya: website React (Vite + TypeScript) yang langsung memakai Supabase, dengan aturan akses di RLS. Alasannya ada di `docs/PRD.md` bagian 9.

## Persiapan

Semua perintah di README ini sama di Bash, Fish, dan Zsh. Jalankan dari folder repo.

| Untuk | Yang dibutuhkan |
|---|---|
| Preview | Python 3 (hanya untuk server statis) dan browser |
| Database lokal dan tes | Node.js dan npm (repo ini dites dengan Node 26), Docker yang sedang berjalan |
| Import dari spreadsheet dan `npm run test:import` | Python 3 dengan paket `openpyxl` (`pip install openpyxl`), hanya untuk membaca file Excel |

1. Clone repo, lalu masuk ke foldernya:

   ```
   git clone https://github.com/aripurnomo2/Task-Manager-Web-v1.git
   cd Task-Manager-Web-v1
   ```

2. Pasang dependensi (sekali saja, dan setiap `package.json` berubah). Supabase CLI ikut terpasang di sini, jadi tidak perlu dipasang global:

   ```
   npm install
   ```

   Preview tidak membutuhkan langkah ini.

Belum ada file `.env` yang perlu diisi. Tes membaca URL dan kunci Supabase lokal langsung dari `npx supabase status` saat berjalan, dan `.env.example` hanya berisi nama variabel.

## Menjalankan preview

Preview adalah HTML, CSS, dan JavaScript biasa, tanpa build dan tanpa dependensi. Ia membutuhkan `preview/data.js`, yang **tidak ada di repo ini** karena berisi data asli tim. Tanpa file itu preview hanya menampilkan "Could not load sprint data".

1. Taruh `data.js` di folder `preview/`. Minta ke anggota tim, atau buat sendiri dengan bentuk di bawah.
2. Jalankan server statis dari folder repo (port lain juga boleh):

   ```
   python3 -m http.server 8766 --bind 127.0.0.1
   ```

3. Buka `http://127.0.0.1:8766/preview/`.
4. Hentikan server dengan Ctrl+C di terminal tempat ia berjalan.

Yang perlu diketahui saat mencoba:

- Login hanya simulasi. Password tidak dicek dan tidak disimpan.
- Semua perubahan disimpan di `localStorage` browser, bukan di server. Link **Reset preview data** di kaki halaman mengembalikan data awal.
- `?state=loading` dan `?state=error` di alamat menampilkan tampilan memuat dan tampilan gagal.

### Bentuk `data.js`

```js
window.QA_DATA = {
  sprints: [
    { name: "Sprint7", start: "2026-12-01", end: "2026-12-31", workingDays: 23, status: "active" }
  ],
  entries: [
    {
      sprint: "Sprint7", owner: "Nama", track: "qa", ticket: "ABC-123", noId: false,
      title: "Judul ticket", project: "Nama project", env: "Dev", status: "In Progress",
      priority: "Medium", url: null, start: "2026-12-02", end: "2026-12-03",
      est: 4, actual: 3.5, notes: null
    }
  ],
  capacity: [
    { sprint: "Sprint7", member: "Nama", workingDays: 23, hoursPerDay: 8, leaveDays: 0 }
  ],
  // Opsional:
  projects: { qa: ["Nama project", "OffDay"], automation: ["Automation Test", "OffDay"] },
  prefixes: { ABC: "Nama project", AUTO: "Automation Test" }
};
```

| Field | Nilai |
|---|---|
| `sprints[].status` | `closed`, `active`, `planned` |
| `entries[].track` | `qa`, `automation` |
| `entries[].env` | `Created`, `Dev`, `Prod`, atau kosong |
| `entries[].status` | `To Do`, `In Progress`, `Pending`, `Blocked`, `Done`, atau kosong |
| `entries[].priority` | `High`, `Medium`, `Low` |
| Tanggal | `YYYY-MM-DD`; `start` dan `end` task boleh `null` |
| `title`, `project`, `url`, `est`, `actual`, `notes` | boleh `null` |
| `noId` | `true` kalau task di spreadsheet tidak punya nomor ticket |
| `projects` | Opsional. Pilihan project per jenis kerja, sesuai urutan tampil. Kalau tidak ada, diambil dari project yang dipakai di `entries` |
| `prefixes` | Opsional. Awalan nomor ticket ke nama project, untuk menebak project saat nomor ticket diketik. Kalau tidak ada, tiap awalan memakai project yang paling sering dipakai di `entries` |

## Menjalankan database lokal dan tes

Database lokal adalah Supabase lengkap (Postgres, Auth, API) yang berjalan di Docker, dengan semua migrasi di `supabase/migrations/`. Tidak ada yang terhubung ke Supabase di internet.

| Perintah | Yang terjadi |
|---|---|
| `npm run db:start` | Menyalakan Supabase lokal dan menerapkan migrasi. Pertama kali bisa beberapa menit karena image Docker diunduh |
| `npm test` | Menjalankan semua tes Vitest (proyek `db`, `import`, dan `app`). Supabase lokal harus sudah menyala |
| `npm run db:reset` | Menghapus isi database lokal lalu membangunnya ulang dari migrasi. Jalankan setelah menambah atau mengubah migrasi |
| `npm run db:stop` | Mematikan Supabase lokal. Datanya tetap tersimpan sampai `db:reset` berikutnya |
| `npx supabase status` | Menampilkan alamat dan kunci Supabase lokal |

Perintah lain untuk aplikasi:

| Perintah | Yang terjadi |
|---|---|
| `npm run env:local` | Menulis `.env.local` (URL dan kunci anon Supabase lokal) dari Supabase yang sedang menyala. Jalankan sebelum `dev` atau `test:e2e`, dan lagi setelah `db:reset` |
| `npm run dev` | Menjalankan aplikasi di `http://127.0.0.1:5173` |
| `npm run build` | Cek tipe, lalu build ke `dist/` |
| `npm run typecheck` | Cek tipe TypeScript |
| `npm run lint` | Menjalankan ESLint |
| `npm run test:app` | Tes komponen saja (Vitest, jsdom) |
| `npm run test:db` | Tes database saja |
| `npm run test:import` | Tes skrip import saja, tanpa database |
| `npm run import:build -- "<file.xlsx>"` | Membaca spreadsheet dan menulis laporan serta file SQL import (lihat "Import dari spreadsheet") |
| `npm run test:e2e` | Tes Playwright di browser terhadap Supabase lokal; screenshot masuk ke `test-results/screens/`. Butuh Chromium: `npx playwright install chromium` (sekali saja) |

Urutan biasa:

```
npm run db:start
npm test
npm run db:stop
```

Saat Supabase lokal menyala, isi tabelnya bisa dilihat di Supabase Studio: `http://127.0.0.1:54323`. API-nya ada di `http://127.0.0.1:54321`.

Setiap tes membuat akun dan tim sendiri dengan alamat `@example.com`, jadi tes bisa dijalankan berulang kali tanpa reset. Data tes itu menumpuk di database lokal; `npm run db:reset` membersihkannya.

### Kalau ada masalah

| Gejala | Penyebab dan jalan keluar |
|---|---|
| `Local Supabase is not running. Run npm run db:start.` | Supabase lokal belum menyala, atau baru sebagian. Jalankan `npm run db:start`, lalu ulangi `npm test` |
| `db:start` gagal karena Docker | Docker belum berjalan. Nyalakan Docker, lalu ulangi |
| `db:start` gagal karena port sudah dipakai | Port 54321 sampai 54327 dipakai program lain, misalnya Supabase lokal dari project lain. Matikan program itu dulu |
| Tes gagal setelah menarik migrasi baru | Database lokal masih memakai skema lama. Jalankan `npm run db:reset` |

## Menjalankan aplikasi

```
npm run db:start
npm run env:local
npm run dev
```

Lalu buka `http://127.0.0.1:5173`. `npm run env:local` menulis `.env.local` (alamat dan kunci Supabase lokal) dan cukup dijalankan sekali, atau lagi setelah `db:reset`. File itu tidak masuk git.

Perintah lain, termasuk build, lint, dan semua jenis tes, ada di tabel "Perintah lain untuk aplikasi" di bagian sebelumnya.

## Import dari spreadsheet

Dipakai sekali untuk memindahkan data lama, dan bisa diulang dengan file yang lebih baru selama tim belum pindah. Aturannya ada di `docs/PRD.md` bagian 8. File Excel hanya dibaca, tidak diubah.

Semua hasil dan pengaturannya ada di `import-data/`. Isinya data asli tim, jadi folder itu tidak masuk git dan jangan dibagikan. Skrip menolak menulis kalau git tidak mengabaikan folder itu.

1. Jalankan sekali untuk membuat pengaturan kosong dan daftar nama:

   ```
   npm run import:build -- "/path/ke/spreadsheet.xlsx"
   ```

2. Isi `import-data/config.json`. Nama orang dan project yang bisa dipilih ada di `import-data/report.md`.

   | Field | Isi |
   |---|---|
   | `adminName` | Nama admin QA, ditulis seperti di spreadsheet |
   | `adminEmail` | Email untuk undangan admin |
   | `siteUrl` | Awal alamat website, misalnya `http://127.0.0.1:5173` |
   | `projectMerges` | Project yang ditulis dengan dua ejaan, misalnya `{ "Biling": "Billing" }`. Kosongkan (`{}`) kalau tidak ada |
   | `inactive` | Nama orang yang sudah keluar dari tim, misalnya `["Dina"]`. Boleh kosong (`[]`) |

3. Jalankan perintah di langkah 1 sekali lagi. Skrip mencocokkan hitungannya dengan sheet `Salinan dari Member_Summary`, lalu menulis `report.md`, `import.sql`, `proof.sql`, dan `invite.txt`. Baca `report.md`, terutama baris yang tidak diimport dan yang tampak dobel.

4. Masukkan ke database lokal. `npm run db:reset` menghapus semua isi database lokal, jadi lewati baris itu kalau isinya masih dibutuhkan dan tim Portament belum ada:

   ```
   npm run db:reset
   env DO_NOT_TRACK=1 SUPABASE_TELEMETRY_DISABLED=1 npx supabase db query -f import-data/import.sql
   ```

   Data masuk seluruhnya atau batal seluruhnya. Kalau satu angka saja berbeda dari spreadsheet, atau tim Portament sudah ada, tidak ada yang masuk.

5. Lihat perbandingan lengkapnya per sprint dan orang. Kolom `ok` harus `true` di semua baris. Jalankan sebelum orang mulai mengubah task, karena setelah itu angkanya memang akan berbeda.

   ```
   env DO_NOT_TRACK=1 SUPABASE_TELEMETRY_DISABLED=1 npx supabase db query -f import-data/proof.sql > import-data/proof.txt
   ```

6. Admin membuka link di `import-data/invite.txt` dan membuat akun dengan email yang sama. Orang lain disambungkan lewat **Link email** di halaman Team.

## Data dan privasi

Repo ini publik. `preview/data.js`, file spreadsheet (`*.xlsx`, `*.xls`) dan file CSV, termasuk hasil export dari aplikasi, berisi nama orang, judul ticket, dan link internal. Semuanya ada di `.gitignore` dan tidak boleh di-commit.

## Lisensi

Font di `preview/fonts/` adalah Atkinson Hyperlegible Next dengan lisensi SIL Open Font License 1.1 (`preview/fonts/OFL.txt`). Repo ini belum punya file lisensi untuk isi lainnya.
