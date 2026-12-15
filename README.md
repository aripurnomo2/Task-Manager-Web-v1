# QA Task Manager

Rencana dan preview untuk website pencatat pekerjaan tim QA per sprint, pengganti spreadsheet yang dipakai sekarang.

## Status

Skema database (tabel, constraint, RLS dan fungsi RPC di `supabase/`) dan tes RLS-nya (`tests/db/`) sudah ada. Aplikasinya belum dibuat. Repo ini juga berisi dokumen rencana dan sebuah preview statis untuk mencoba alur dan tampilan. `PRD.md` masih draft untuk direview (revisi 6).

## Isi repo

| Path | Isi |
|---|---|
| `PRD.md` | Apa yang dibangun: pengguna dan hak akses, konsep data, halaman, rumus, migrasi dari spreadsheet, pendekatan teknis, aturan akses, dan daftar keputusan |
| `DESIGN.md` | Arah tampilan: warna, huruf, tata letak, gerak |
| `preview/` | Preview yang bisa diklik: `index.html`, `styles.css`, `app.js`, dan font di `fonts/` |
| `supabase/` | Konfigurasi Supabase lokal (`config.jsonc`) dan migrasi database |
| `tests/db/` | Tes Vitest yang memanggil API Supabase lokal dengan akun sungguhan |
| `docs/superpowers/plans/` | Rencana implementasi |
| `package.json` | Perintah `db:start`, `db:stop`, `db:reset` dan `test` |
| `AGENTS.md` | Aturan kerja untuk agen AI di repo ini (`CLAUDE.md` hanya menunjuk ke file ini) |

## Yang akan dibangun

- Setiap anggota mencatat pekerjaannya per sprint. Semua anggota tim melihat progress seluruh tim, tapi hanya bisa mengubah catatannya sendiri.
- Satu website dipakai banyak tim tanpa datanya tercampur.
- Dua jenis kerja, QA tasks dan Automation, masing-masing dengan sprintnya sendiri.
- Dashboard, ringkasan per anggota, dan kapasitas dihitung otomatis dari catatan itu.
- Export ke CSV dan XLSX.
- Login dengan email dan password.

Rencana teknisnya: website React (Vite + TypeScript) yang langsung memakai Supabase, dengan aturan akses di RLS. Alasannya ada di `PRD.md` bagian 9.

## Menjalankan preview

Preview adalah HTML, CSS, dan JavaScript biasa, tanpa build dan tanpa dependensi. Ia membutuhkan `preview/data.js`, yang **tidak ada di repo ini** karena berisi data asli tim. Tanpa file itu preview hanya menampilkan "Could not load sprint data".

1. Taruh `data.js` di folder `preview/`. Minta ke anggota tim, atau buat sendiri dengan bentuk di bawah.
2. Jalankan server statis dari folder repo (perintahnya sama di Bash, Fish, dan Zsh; port lain juga boleh):

   ```
   python3 -m http.server 8766 --bind 127.0.0.1
   ```

3. Buka `http://127.0.0.1:8766/preview/`.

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

## Menjalankan tes database

Syarat: Docker yang sedang berjalan dan Node.js. Perintahnya sama di Bash, Fish dan Zsh.

```
npm install
npm run db:start
npm test
npm run db:stop
```

`npm run db:start` menyalakan Supabase lokal lewat Docker dan menerapkan migrasi. Tes memakai URL dan kunci dari `npx supabase status` saat berjalan. Untuk memulai dari database kosong, jalankan `npm run db:reset` sebelum `npm test`.

## Data dan privasi

Repo ini publik. `preview/data.js` dan file spreadsheet (`*.xlsx`, `*.xls`) berisi nama orang, judul ticket, dan link internal, jadi keduanya ada di `.gitignore` dan tidak boleh di-commit.

## Lisensi

Font di `preview/fonts/` adalah Atkinson Hyperlegible Next dengan lisensi SIL Open Font License 1.1 (`preview/fonts/OFL.txt`). Repo ini belum punya file lisensi untuk isi lainnya.
