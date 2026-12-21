# PRD: QA Task Manager

Status: draft untuk direview (revisi 6: revisi 5 ditambah jawaban pertanyaan e sampai g; login berganti ke email dan password). Tanggal: 2026-12-14. Sumber data: `QA_TaskManager_2026_v2.xlsx`. Arah visual: `DESIGN.md`.

## 1. Ringkasan

Website untuk tim QA yang menggantikan spreadsheet `QA_TaskManager_2026_v2.xlsx`. Setiap anggota mencatat pekerjaannya per sprint. Semua anggota tim bisa melihat progress seluruh tim, tapi hanya bisa mengubah catatan miliknya sendiri. Dashboard, ringkasan per member, dan kapasitas dihitung otomatis dari catatan itu. Data disimpan di Supabase.

Website bisa dipakai **banyak tim tanpa datanya tercampur**. Setiap orang login dengan akunnya sendiri, lalu masuk ke tim tempat ia jadi anggota (misalnya Portament). Sprint, project, task, dan kapasitas selalu milik satu tim dan tidak terlihat oleh tim lain.

## 2. Latar belakang

Spreadsheet sekarang berisi 7 sprint, sekitar 1.120 baris kerja, 449 ticket unik, dan 7 nama anggota. Masalah yang terlihat di file:

- **Satu ticket tersebar di banyak baris tanpa penghubung.** 380 dari 449 ticket punya lebih dari satu baris. 117 ticket dikerjakan lebih dari satu orang, 75 ticket berlanjut ke sprint berikutnya, dan 66 ticket punya baris berulang di sprint dan environment yang sama (retest setelah revisi). Riwayat satu ticket tidak bisa dilihat utuh.
- **Input bebas membuat data kotor.** 4 tanggal diketik sebagai teks ("29/06/2026"). Beberapa tanggal tertukar hari dan bulannya (9 Juni terbaca 6 September). 2 sel tanggal rusak. 16 baris tanpa environment, 78 tanpa estimasi, 47 berstatus Done tanpa jam aktual. Ada 23 baris tanpa nomor ticket, dan sebagian kolom ticket berisi nama pekerjaan, bukan nomor. Di Sprint 6 dan 7 saja, 17 baris punya judul ticket di kolom link Notion.
- **Daftar pilihan tidak konsisten.** Satu nama yang dipakai di baris data tidak ada di dropdown member. Satu project ditulis dengan dua ejaan, jadi tercatat sebagai dua project berbeda. Pilihan sprint berbeda di tiap sheet: Dashboard sampai Sprint8, Member_Summary sampai Sprint4, leave_Plan sampai Sprint4.
- **Angka penting diketik manual.** Kapasitas di Dashboard ditulis 736 jam, padahal Capacity_Planning bisa menghitungnya. Capacity_Planning hanya menyimpan nilai untuk satu sprint (yang sedang dipilih), jadi kapasitas sprint lama hilang.
- **Ada sheet yang tumpang tindih.** Ada `Member_Summary` dan `Salinan dari Member_Summary`. `Automation_backlog` baru berisi 6 baris dan strukturnya sama persis dengan `Sprint_Backlog`.
- **Satu file untuk satu tim.** Tim lain yang ingin memakai cara yang sama harus menyalin file dan rumusnya.

## 3. Tujuan

1. Setiap anggota bisa mencatat dan memperbarui pekerjaannya dalam kurang dari satu menit per baris, dengan pilihan tetap untuk sprint, project, environment, prioritas, dan status.
2. Siapa pun di tim bisa melihat progress sprint mana pun: per tim, per member, dan per ticket. Daftar task bisa diurutkan (default: yang terakhir ditambahkan di atas) dan disaring.
3. Riwayat satu ticket (siapa mengerjakan apa, di environment mana, di sprint mana) terlihat di satu halaman.
4. Angka dashboard, ringkasan member, dan kapasitas selalu dihitung dari data, tidak ada yang diketik manual.
5. Data lama dari spreadsheet ikut pindah ke tim Portament dan dibersihkan saat import.
6. Tim lain bisa membuat timnya sendiri dan mengundang anggotanya, tanpa melihat atau tercampur dengan data tim lain.
7. Perubahan hanya tersimpan saat pengguna menekan tombol simpan. Mengubah beberapa status sekaligus cukup dengan satu kali simpan.

**Bukan tujuan (non-goals):**
- Menggantikan Notion sebagai tempat ticket. Website hanya menyimpan nomor ticket dan link-nya.
- Sinkronisasi otomatis dengan Notion (bisa jadi fase berikutnya).
- Manajemen test case penuh. Sheet `Test Case` masuk fase 2.
- Fitur penilaian kinerja individu.
- Billing atau paket berbayar per tim.

**Anti-goals (gagal walau secara teknis jalan):**
- Mengisi website lebih lambat atau lebih ribet daripada mengisi spreadsheet. Kalau itu terjadi, tim akan kembali ke spreadsheet.
- Seseorang bisa mengubah atau menghapus catatan milik orang lain.
- Seseorang bisa melihat data tim yang bukan timnya, termasuk lewat API langsung.
- Perubahan tersimpan tanpa disengaja, atau perubahan yang belum disimpan hilang tanpa peringatan.
- Angka dashboard berbeda dari yang dihitung dengan rumus spreadsheet lama untuk data yang sama.

## 4. Pengguna, tim, dan hak akses

Setiap data (sprint, project, ticket, task, kapasitas) milik **satu tim**. Seseorang bisa jadi anggota lebih dari satu tim dan berpindah tim lewat "Switch team". Hak aksesnya ditentukan per tim.

Hak akses terdiri dari dua pilihan yang **bisa dipilih keduanya** (centang, bukan pilih salah satu): **Admin**, **Member**, atau **Admin dan Member**. Minimal satu harus dipilih.

| Hak akses (per tim) | Bisa melihat | Bisa mengubah |
|---|---|---|
| Member | Semua data timnya | Task miliknya, kapasitas dan cutinya sendiri di tiap sprint, data ticket yang ikut ia kerjakan |
| Admin | Semua data timnya | Sprint, daftar project, nama tim, undangan, hak akses dan keanggotaan orang di tim. Admin **tidak** bisa mengubah task orang lain |
| Admin dan Member | Semua data timnya | Gabungan keduanya: mengelola tim dan mencatat pekerjaannya sendiri (misalnya lead QA yang juga ikut testing) |

Yang hanya punya Admin tidak mencatat pekerjaan: tidak ada tombol Add new task, My work, atau edit kapasitas, dan namanya tidak muncul sebagai pilihan Member di filter kecuali ia sudah punya task. Kalau hak Member dicabut dari orang yang sudah punya task, task-nya tetap dihitung di angka tim tapi tidak bisa diubah lagi.

Di tim Portament, admin adalah **admin QA** (lead QA), bukan admin perusahaan. Siapa orangnya diisi saat import; di preview, orang pertama menurut abjad dipakai sebagai contoh.

**Login dan logout**
- Halaman **Sign in**: **email dan password**. Tidak ada login Google, karena anggota tidak punya akun Google kantor, dan tidak ada link login lewat email. Kolom email dan password mendukung paste, isian otomatis browser, dan pengelola password. Ada tombol Show password.
- **Create an account** (dari halaman Sign in): nama, email, dan password minimal 8 karakter. Akun langsung aktif dan orangnya langsung masuk; tidak ada email konfirmasi. Email yang sudah punya akun ditolak dengan pesan yang mengarahkan ke Sign in.
- Kalau email atau password salah, pesannya satu dan sama ("Email or password is not right."), supaya tidak membocorkan email mana yang terdaftar.
- **Website tidak mengirim email apa pun di MVP** (jawaban f), jadi tidak perlu layanan SMTP. Akibatnya ada dua: alamat email tidak dibuktikan milik orangnya, dan tidak ada "lupa password" lewat email. Yang pertama ditutup dengan link undangan (lihat Undangan). Yang kedua: orang yang lupa password menghubungi pengelola website, yang mengatur ulang password-nya lewat alat admin Supabase. Halaman Sign in menulis ini di bawah tombolnya.
- Password bisa diganti sendiri di halaman Settings selama masih login (password sekarang, lalu password baru).
- Sesi bertahan di perangkat itu sampai orangnya menekan Sign out. Tidak ada batas waktu sesi di MVP. Detail teknis ada di bagian 9.
- Tidak ada allowlist global dan pendaftaran tidak dibatasi ke domain email tertentu (jawaban e). Siapa pun bisa membuat akun, tapi hanya melihat tim tempat ia jadi anggota. Tanpa tim, ia hanya melihat halaman pilih tim.
- **Sign out** ada di bawah sidebar. Kalau masih ada perubahan yang belum disimpan, muncul dialog konfirmasi dulu.

**Tim**
- Halaman **Choose a team** muncul setelah login kalau orang itu punya lebih dari satu tim, datang lewat link undangan, atau belum punya tim. Kalau ia hanya punya satu tim dan tidak membawa undangan, ia langsung masuk ke dashboard tim itu.
- **Create a team**: siapa pun yang login bisa membuat tim (sudah diputuskan). Pembuatnya otomatis mendapat Admin dan Member. Tim baru mulai tanpa sprint, dengan ajakan "Create sprint", dan dengan project awal General dan OffDay (QA task) serta Automation Test dan OffDay (Automation).
- **Undangan**: admin membuat undangan dari nama, email, dan hak akses (centang Admin dan/atau Member, default Member). Setiap undangan punya **link undangan** dengan kode acak sekali pakai. Admin menyalin link itu (tombol Copy invite link) dan mengirimkannya sendiri lewat chat; website tidak mengirimnya. Orang yang membuka link itu login atau membuat akun dengan email yang tertulis di undangan, melihat undangannya di halaman pilih tim, lalu memilih Join team atau Decline. Tanpa link atau kodenya, undangan tidak terlihat dan tidak bisa diterima, walau emailnya sama. Itu yang mencegah orang lain mendaftar dengan email seseorang lalu masuk ke timnya. Undangan berlaku sampai dipakai atau dibatalkan admin.
- **Anggota tanpa akun.** Orang di tim dan akun login adalah dua hal yang terpisah. Anggota hasil import sudah ada di tim (dengan task dan kapasitasnya) sebelum punya akun. Admin menyambungkannya lewat **Link email** di halaman Team: admin mengisi email orang itu dan mengirimkan link undangannya, lalu saat orang itu membuka link, login dengan email tersebut, dan memilih Join team, akunnya tersambung ke anggota yang sudah ada. Tidak ada orang kedua yang dibuat, dan semua task lamanya langsung jadi miliknya. Satu anggota hanya bisa tersambung ke satu akun, dan sambungan itu tidak bisa dipindah ke akun lain.
- Tim selalu punya minimal satu admin. Hak Admin dari admin terakhir tidak bisa dicabut, dan admin terakhir tidak bisa dikeluarkan.
- Anggota yang dikeluarkan kehilangan akses, tapi task lamanya tetap ada di tim supaya angka sprint lama tidak berubah.
- Orang yang sudah dikeluarkan bisa diundang lagi dengan email yang sama. Saat ia memilih Join team, barisnya yang lama aktif kembali dengan hak akses dari undangan baru, dan task lamanya kembali jadi miliknya; tidak ada orang kedua yang dibuat. Nama di baris lama tetap dipakai, nama di undangan baru diabaikan. Undangan Link email milik anggota yang dikeluarkan ikut dibatalkan, dan undangan Link email tidak bisa dibuat untuk anggota yang sudah dikeluarkan. Link email juga menolak email milik akun yang sudah dikeluarkan dari tim ("This email belongs to someone who was removed from the team. Invite them again with Invite someone."), karena undangan itu tidak akan bisa diterima; orang itu diundang lagi lewat Invite someone.

Aturan "hanya milik sendiri" dan "hanya tim sendiri" ditegakkan di database (Row Level Security Supabase), tidak hanya disembunyikan di tampilan.

## 5. Konsep data

Spreadsheet mencampur dua hal dalam satu baris: **ticket** (nomor, judul, link) dan **pekerjaan seseorang pada ticket itu** (sprint, project, environment, status, tanggal, jam). Website memisahkan keduanya:

- **Ticket** adalah data bersama di dalam satu tim. Satu nomor ticket hanya punya satu record per tim.
- **Task** (di database: `work_entries`) adalah pekerjaan satu orang pada satu ticket di satu sprint dan satu environment. Bentuknya sama dengan satu baris di `Sprint_Backlog`, jadi tetap terasa familier. Retest di environment yang sama boleh jadi baris baru.
- **Project ada di task, bukan di ticket.** Di data, kolom Project sering berarti jenis pekerjaan pada baris itu. Di Sprint 6 dan 7 saja ada 25 ticket dengan lebih dari satu project, misalnya ticket yang tercatat dengan nama produknya di satu baris dan dengan jenis pekerjaannya di baris lain. Kalau project ditaruh di ticket, import harus membuang salah satunya dan angka per project jadi salah.
- **Pekerjaan yang berlanjut ke sprint berikutnya** dicatat sebagai baris baru di sprint itu, sama seperti di spreadsheet. Baris lama tidak dipindah.

### Tabel

Semua tabel data punya kolom `team_id`. Nama yang unik (sprint, project, kode ticket) unik **per tim**, bukan global.

**teams**
| Kolom | Tipe | Catatan |
|---|---|---|
| id | uuid | |
| name | text | "Portament". Bisa diubah admin |
| created_by | fk profiles, opsional | Kosong untuk tim yang dibuat skrip import |
| created_at | timestamptz | |

**profiles** (satu per akun login)
| Kolom | Tipe | Catatan |
|---|---|---|
| id | uuid | Sama dengan `auth.users.id` |
| display_name | text | "Dina", "Raka", ... Diisi dari nama yang diketik saat daftar, atau bagian depan email kalau kosong, bisa diubah |
| email | text, unik | |

**team_members** (satu per orang per tim; ini identitas orang di dalam tim)
| Kolom | Tipe | Catatan |
|---|---|---|
| id | uuid | Task, kapasitas, dan ticket menunjuk ke sini, bukan ke akun. Karena itu anggota bisa punya task sebelum punya akun |
| team_id | fk teams | |
| profile_id | fk profiles, opsional | Akun login orang ini. Kosong selama belum tersambung (anggota hasil import). Unik per tim kalau terisi. Sekali terisi tidak bisa diganti |
| name | text | Nama yang tampil selama belum ada akun (dari spreadsheet). Setelah tersambung, yang tampil adalah `display_name` akunnya |
| is_admin | boolean | Hak Admin |
| is_member | boolean | Hak Member. Constraint: `is_admin or is_member` |
| active | boolean | False kalau dikeluarkan. Task lamanya tetap ada |

**team_invites**
| Kolom | Tipe | Catatan |
|---|---|---|
| team_id, email | pk gabungan | Satu undangan per email per tim |
| code | text, unik | Kode di link undangan: acak, 12 karakter huruf besar dan angka. Hanya terbaca admin tim |
| name | text | Nama yang tampil sebelum orang itu login |
| member_id | fk team_members, opsional | Terisi kalau undangan dibuat lewat **Link email** untuk anggota yang belum punya akun. Saat undangan diterima, baris anggota itu yang disambungkan ke akun, bukan baris baru. Satu anggota hanya boleh punya satu undangan seperti ini |
| is_admin, is_member | boolean | Hak akses yang akan diberikan. Minimal satu true. Untuk undangan Link email, sama dengan hak akses anggota itu sekarang |
| invited_by | fk profiles, opsional | Kosong untuk undangan yang dibuat skrip import |
| created_at | timestamptz | |

**sprints**
| Kolom | Tipe | Catatan |
|---|---|---|
| id | uuid | |
| team_id | fk teams | |
| track | enum: qa, automation | Jenis kerja pemilik sprint ini. QA task dan Automation punya daftar sprint sendiri |
| name | text, unik per tim dan per track | "Sprint7". QA task dan Automation boleh punya nama yang sama (Sprint7 QA task dan Sprint7 Automation) |
| start_date, end_date | date | Di data Portament, sprint QA task = satu bulan kalender (Sprint7 = Desember 2026, 23 hari kerja, cocok dengan Capacity_Planning), sprint Automation sebelum pemisahan sama dengan sprint QA task (Sprint6 = November, Sprint7 hanya sampai 11 Desember), dan sejak 14 Desember 2026 satu minggu Senin sampai Jumat (Auto-Sprint1, Auto-Sprint2) |
| default_working_days | numeric | Hari kerja sprint. Di form, terisi otomatis dari jumlah hari kerja (Senin sampai Jumat) di antara tanggal, bisa dikurangi untuk libur nasional. Tidak dipakai sebagai isian awal kapasitas: baris kapasitas baru memakai hari Senin sampai Jumat di bulan itu (keputusan pemilik, bagian 13) |
| is_active | boolean | Tepat satu sprint aktif per tim **per track** (unique partial index pada team_id, track). Sprint aktif jadi pilihan default untuk semua anggota |
| closed_at | timestamptz, opsional | Kalau terisi, sprint terkunci: task dan kapasitasnya read-only sampai dibuka lagi |
| capacity_month | date, dihitung | Tanggal 1 bulan yang memuat hari Senin sampai Jumat terbanyak di antara tanggal sprint (bulan yang lebih akhir kalau seri). Dihitung dari tanggal sprint, tidak diisi tangan |

**team_sprint_settings** (satu baris per tim per track)
| Kolom | Tipe | Catatan |
|---|---|---|
| team_id, track | pk gabungan | |
| length_count | int | Angka panjang sprint, bebas: 1 sampai 60 hari kerja, 1 sampai 26 minggu, atau 1 sampai 12 bulan |
| length_unit | enum: days, weeks, months | Satuan panjang sprint. `days` = hari kerja (Sabtu dan Minggu dilewati). Panjang sprint dipakai untuk mengisi tanggal sprint baru. Default: QA task 1 months, Automation 1 weeks. Mengubahnya tidak mengubah sprint yang sudah ada |

**projects**
| Kolom | Tipe | Catatan |
|---|---|---|
| id | uuid | |
| team_id | fk teams | |
| name | text, unik per tim | "Billing Portal". Daftar project tim Portament diambil dari spreadsheet saat import dan tidak ditulis di dokumen ini (di preview: `projects` di `preview/data.js`). Tim baru mulai dengan "General" dan "OffDay" (QA task), "Automation Test" dan "OffDay" (Automation) |
| ticket_prefixes | text array | Awalan nomor ticket milik project ini, boleh lebih dari satu, misalnya "BILL" untuk BILL-2145. Dipakai untuk menebak project saat nomor ticket diketik. Awalan tim Portament ikut diambil saat import (di preview: `prefixes` di `preview/data.js`) |
| tracks | array enum (qa, automation) | Jenis kegiatan yang boleh memakai project ini |
| active | boolean | Project yang sudah dipakai tidak bisa dihapus, hanya dinonaktifkan |

**tickets**
| Kolom | Tipe | Catatan |
|---|---|---|
| id | uuid | |
| team_id | fk teams | |
| code | text, unik per tim | "BILL-2145". Untuk pekerjaan tanpa nomor, boleh nama singkat ("Payment Gateway") |
| title | text | Saat import diambil dari slug link Notion, bisa diedit |
| url | text, opsional | Link utama ticket ("Ticket link"). Biasanya Notion, tapi boleh layanan lain |
| created_by | fk team_members | Untuk ticket hasil import: pemilik task pertamanya |

**work_entries** (task)
| Kolom | Tipe | Catatan |
|---|---|---|
| id | uuid | |
| team_id | fk teams | Harus sama dengan team_id ticket dan sprint-nya (dicek constraint) |
| ticket_id | fk tickets, opsional | Wajib saat disimpan, kecuali project-nya OffDay. Task OffDay tidak punya ticket (dicek constraint). Baris import boleh kosong, lihat "Kolom wajib dan baris import" |
| sprint_id | fk sprints | |
| owner_id | fk team_members | Pemilik task. Hanya akun yang tersambung ke anggota itu yang bisa mengubah |
| track | enum: qa, automation | Jenis kegiatan: QA task atau Automation. Menentukan halaman tempat task ini tampil dan pilihan project di form |
| project_id | fk projects, opsional | Wajib saat disimpan. Di form, terisi otomatis dari project task terakhir pada ticket yang sama, atau dari prefix ticket. Baris import boleh kosong |
| environment | enum: Created, Dev, Prod, opsional | Wajib saat disimpan, kecuali OffDay. Baris import boleh kosong |
| priority | enum: Low, Medium, High, opsional | Kolom "Priority & Severity". Wajib saat disimpan (default Medium). Baris import boleh kosong |
| status | enum: To Do, In Progress, Done, Blocked, Pending, opsional | Wajib saat disimpan (default To Do). Baris import boleh kosong |
| start_date, end_date | date, opsional | end_date tidak boleh sebelum start_date |
| est_hours, actual_hours | numeric, opsional | Tidak boleh negatif. Untuk OffDay selalu 0 (dicek constraint) |
| links | text array | "Other links": test sheet, dokumen, PR. Setiap item harus diawali http:// atau https:// |
| notes | text, opsional | "Notes / Reason". Link di dalam catatan juga ditampilkan sebagai nama layanan |
| created_at, updated_at | timestamptz | `created_at` dipakai untuk urutan default "Newest added" |

**capacity** (satu baris per anggota per bulan)
| Kolom | Tipe | Catatan |
|---|---|---|
| team_id, month, member_id | pk gabungan | `member_id` menunjuk ke `team_members`. `month` = tanggal 1 bulan itu (misalnya 2026-12-01). Kapasitas adalah jatah jam satu orang dalam satu bulan, dipakai bersama oleh QA task dan Automation |
| working_days | numeric | Default: jumlah hari kerja (Senin sampai Jumat) di bulan itu, bisa dikurangi untuk libur nasional |
| hours_per_day | numeric | Di data sekarang ada 6,4 dan 7. Baris baru memakai nilai terakhir orang itu |
| leave_days | numeric | Menggantikan sheet leave_Plan. Tidak boleh lebih dari working_days |

**Kolom wajib dan baris import.** Ticket, project, environment, prioritas, dan status wajib diisi setiap kali task disimpan dari website (ticket dan environment tidak berlaku untuk OffDay). Tapi data lama punya baris yang salah satu kolomnya kosong, dan import tidak mengisinya dengan tebakan. Jadi aturannya:

- Di database kelima kolom itu boleh kosong, karena baris import harus bisa masuk. Kewajibannya ditegakkan di dua tempat: form menolak simpan kalau ada yang kosong, dan database menolak task baru dari pengguna kalau ada yang kosong, serta menolak update yang mengosongkan kolom yang sudah terisi. Skrip import dikecualikan.
- Baris import yang kosong tetap tampil dan tetap dihitung di jumlah task dan jam. Nilai kosongnya ditulis apa adanya: "No ticket", "No project", "No environment", "No status". Prioritas yang kosong ditulis "–" di daftar dan halaman ticket, dan "No priority" di pilihan Export. Task tanpa ticket dikumpulkan di satu blok "No ticket", seperti blok "Off day".
- Task tanpa status dihitung di total task, tapi tidak masuk status mana pun; di bar status ia punya bagian sendiri ("No status").
- Status dan jam aktual baris seperti itu tetap bisa diubah langsung di daftar. Begitu pemiliknya membuka Edit, form meminta semua kolom wajib diisi sebelum bisa disimpan. Baris di sprint yang sudah ditutup tetap seperti adanya.

**Automation dipisah dari QA task** lewat kolom `track`, bukan tabel terpisah. Keduanya punya halaman, dashboard, dan pilihan project sendiri. Tapi kapasitas tetap satu, karena orangnya sama dan rumus lama juga menjumlahkan keduanya. Satu tabel juga membuat halaman ticket tetap bisa menampilkan riwayat lengkap kalau satu ticket punya pekerjaan QA dan automation.

## 6. Halaman (MVP)

### Sebelum masuk tim
1. **Sign in.** Email dan password, dengan tombol Show password, keterangan soal lupa password, dan link ke **Create an account** (nama, email, password). Kalau orangnya datang lewat link undangan, halaman ini menyebut tim yang mengundang dan email yang harus dipakai.
2. **Choose a team.** Daftar tim (nama, jumlah orang, hak akses), undangan yang dibawa lewat link (Join team / Decline), isian **Join a team** untuk menempel link atau kode undangan, dan form Create a team. Ada Sign out. Kalau email akun tidak sama dengan email di undangan, tombol Join diganti keterangan email mana yang harus dipakai. Link undangan yang sudah dipakai atau dibatalkan menampilkan pesan yang menyebut itu, di halaman Sign in maupun di sini.

### Di dalam tim
Navigasi lewat **sidebar kiri**. Di layar sempit (di bawah 900px), sidebar menjadi panel geser yang dibuka dengan tombol Menu. Isi sidebar, dari atas:

- **Nama tim** ("QA" lalu nama tim) dengan tombol **Switch** di kanannya
- **Dashboard**, **My work** (hanya untuk yang punya hak Member), **QA tasks**, **Automation**. Tiga yang terakhir memakai angka dengan arti yang sama: "N open", yaitu task yang belum Done di sprint terpilih jenis itu (QA tasks di sprint QA task terpilih, Automation di sprint Automation terpilih, My work gabungan keduanya untuk milik sendiri). OffDay tidak dihitung
- Garis pemisah, lalu **Capacity**, **Export**, **Sprints** (hanya tampil untuk admin), **Team**, **Settings**
- Bawah: hanya inisial dan nama pengguna, dengan tombol **Sign out** di sebelahnya. Tema dan hak akses pindah ke halaman Settings.

**Sprint per jenis kerja.** QA task dan Automation punya sprint sendiri, karena jadwalnya beda (di Portament: QA task per bulan, Automation per minggu mulai 14 Desember 2026; sebelumnya automation ikut sprint QA task) dan bisa berubah. **Pilihan sprint ada tepat di atas isi yang dipengaruhinya**, bukan di sidebar atau kepala halaman: di QA tasks, Automation, My work, dan Capacity berupa **bar kerja** di atas filter atau tabel (pilihan sprint di kiri, tombol utama seperti Add new task di kanan); di Dashboard ada di setiap panel jenis kerja. QA tasks memilih sprint QA task, Automation memilih sprint Automation, My work mengikuti tombol QA tasks / Automation. Capacity tidak memakai sprint, tapi **pilihan bulan** ("December 2026") di tempat yang sama. Pilihannya berupa dropdown (terbaru di atas) yang hanya berisi nama dan tanggal sprint, tanpa status, misalnya "Sprint7 (1 Dec to 31 Dec)", tanpa label terpisah. Default: sprint aktif jenis itu. Pilihan diingat per jenis selama sesi.

**Kapasitas per bulan.** Kapasitas adalah jatah jam tiap orang per bulan, untuk QA task dan Automation sekaligus, jadi tidak terikat ke sprint mana pun. Setiap sprint (QA task atau Automation) masuk ke **bulan yang memuat hari kerja terbanyak** dari sprint itu; kalau seri, bulan yang lebih akhir. Contoh: sprint mingguan 29 Desember sampai 2 Januari punya 3 hari kerja di Desember dan 2 di Januari, jadi masuk Desember. Bulan itu terlihat di kolom **Capacity month** di halaman Sprints. Tidak ada lagi isian Counts toward.

Halaman:

**Kepala halaman** berupa pita putih (di tema gelap: warna panel) selebar area konten, berisi **breadcrumb** (nama tim, lalu halaman, lalu ticket kalau sedang membuka ticket; nama tim membuka Dashboard), judul, dan deskripsi. **Kepala halaman hanya berisi informasi** (dan tombol Back di halaman ticket); pilihan sprint dan tombol aksi ada di dekat isi yang dipengaruhinya. Susunannya sama di semua halaman. Di desktop pita ini menempel (sticky) saat daftar di-scroll, dengan bayangan tipis begitu konten lewat di bawahnya. Judul kolom daftar task menempel tepat di bawahnya. Di layar sempit, yang menempel adalah bar atas (QA, nama tim, Menu), supaya layar kecil tidak habis untuk header.

1. **Dashboard.** Bagian paling atas adalah dua panel berdampingan, **QA tasks** dan **Automation**, masing-masing dengan **pilihan sprintnya sendiri** di kepala panel (QA task per bulan, Automation per minggu). Pilihan ini sama dengan pilihan sprint di QA tasks, Automation, dan My work: sprint yang dipilih di Dashboard juga terpilih di halaman jenis itu, dan sebaliknya. Pilihannya berisi semua sprint jenis itu, termasuk yang sudah ditutup. Isi panel: kesimpulan sebagai judul ("On track", "Behind", "Not started", "Sprint ended", atau "No tasks yet") dengan satu kalimat penjelas (sprint yang ditutup menambahkan "<sprint> is closed."; sprint tanpa task menulis "Add the first task to start tracking.", kecuali kalau sudah ditutup: kalimatnya hanya "<sprint> is closed.", karena sprint yang ditutup tidak bisa ditambah task), dua bar (hari kerja yang sudah lewat di sprint itu, misalnya "10 / 23" atau "1 / 5", dan task Done, misalnya "7 / 12"), bar status dengan jumlah per status (hanya kalau sprint punya task; task tanpa status masuk "No status"), estimasi dan aktual ("42 h estimated, 38 h actual"), dan link Open list ke halaman jenis itu. Jenis yang belum punya sprint menulis "No sprint yet." atau "No automation sprint yet.", dengan link Create one on Sprints untuk admin. Lalu **Needs attention**: task Blocked/Pending di sprint QA task dan sprint Automation yang dipilih, ditambah semua sprint Automation di bulan kapasitas sprint QA task itu, supaya task yang tertahan tidak hilang hanya karena minggunya sudah lewat. Kalau tim belum punya sprint QA task, Needs attention hanya mencakup sprint Automation yang dipilih. Kalimat di atasnya menyebut cakupannya. Daftarnya memakai tampilan yang sama seperti halaman task (dengan kolom Owner, terbaru di atas, tanpa ubah langsung di baris), dan Back dari halaman ticket kembali ke Dashboard. Kalau kosong: "Nothing blocked or pending". Task Done tanpa jam aktual dihitung **per jenis di sprint jenis itu yang dipilih di atas**, dengan satu link per jenis yang punya task seperti itu ("3 done tasks have no actual hours yet: 2 in QA tasks, 1 in Automation."). Link membuka halaman jenis itu dengan filter "Done without actual hours" terpasang, jadi angkanya sama dengan jumlah baris yang dibuka. Dashboard tidak lagi punya bagian jam dan kapasitas; semuanya ada di halaman Capacity. Dashboard tidak punya tombol Add new task; tombol itu ada di QA tasks, Automation, My work, dan halaman ticket. Task OffDay tidak ikut dihitung di jumlah task dan bar, dan jamnya 0. Tim yang belum punya sprint sama sekali melihat pesan tanpa sprint yang sama seperti halaman task. Ini halaman pertama setelah masuk tim.
2. **QA tasks.** Semua task QA di sprint terpilih, **dikelompokkan per ticket** supaya mudah dibaca: satu blok per ticket, dengan kepala berisi nomor ticket, judul, project, dan chip link (Ticket link dan Other links). Di bawahnya satu baris per orang dan environment: owner, environment, status, prioritas, tanggal, estimasi / aktual, dan catatan di baris kecil di bawahnya. Judul kolom ditulis sekali di atas daftar (juga di Automation dan My work yang punya beberapa bagian) dan selalu tampil, juga saat semua blok tertutup. Kalau semua hasil milik satu orang (misalnya filter "Only my tasks" atau satu Member), kolom Owner disembunyikan dan baris jumlah hasil menyebut orangnya ("all by you"). Urutan blok mengikuti urutan sort yang dipilih (ticket muncul di posisi task pertamanya). Task OffDay dikumpulkan di satu blok "Off day".
   - **Buka-tutup per ticket**: setiap blok punya tombol panah (dan kepala blok bisa diklik). Blok yang semua task-nya Done mulai tertutup; blok yang masih punya task belum Done, atau punya perubahan yang belum disimpan, mulai terbuka. Blok tertutup tetap menampilkan satu baris pendek per task dengan urutan dan posisi kolom yang sama seperti judul kolom: **nama owner**, environment, status (nama tidak ditampilkan hanya kalau kolom Owner memang disembunyikan, yaitu saat semua hasil milik satu orang). Ada tombol **Expand all** dan **Collapse all**. Pilihan buka-tutup diingat selama sesi. Keadaan awal bisa diubah di Settings: hanya ticket yang belum selesai terbuka (default), semua terbuka, atau semua tertutup.
   - **Ubah status tanpa buka form**: di baris milik sendiri, status dan jam aktual bisa langsung diubah di baris itu. Baris yang berubah ditandai warna, dan tombol Edit di baris itu berganti menjadi **Save** dan **Undo**, jadi perubahan disimpan atau dibatalkan tepat di tempat ia dibuat. Kalau ada dua perubahan atau lebih, bar kerja di atas daftar menukar Add new task dengan "2 unsaved changes", **Discard all**, dan **Save all**. Tidak ada bar yang melayang di bawah layar. Setelah perubahan disimpan atau dibatalkan, tombol Edit kembali. Baris orang lain read-only. Jam aktual yang negatif atau bukan angka (misalnya "-1", "abc", atau "1,5") ditolak sebelum dikirim: kotaknya ditandai dan pesannya "Actual hours must be 0 or more. Fix the highlighted field, then save." Save all tidak menyimpan satu baris pun selama masih ada baris yang salah. Jam aktual yang dikosongkan berarti tidak ada nilai, bukan 0.
   - **Filter utama** selalu terlihat: Search, Member, Status, **Sort by**. Search mencari di nomor ticket, judul, catatan, nama orang, status, project, environment, prioritas, dan sprint. Beberapa kata dipisah spasi harus cocok semua, misalnya "dina prod" atau "billing done". Filter terpisah tetap ada untuk yang lebih suka memilih.
   - **More filters** (bisa dibuka-tutup, dengan angka jumlah filter yang aktif): Project, Environment, Priority, tanggal mulai dari/sampai, "Only my tasks", "Done without actual hours".
   - **Sort by**: Newest added (default), Oldest added, Start date (terbaru dulu), Priority (High dulu), Status (Blocked dulu), Owner A sampai Z, Ticket A sampai Z.
   - Jumlah hasil ("54 tasks in 31 tickets", ditambah "filtered from N" kalau ada filter) dan tombol Clear filters yang hanya muncul kalau ada filter aktif. Kalau tidak ada hasil, tampil pesan dan tombol Clear filters.
3. **Automation.** Sama seperti QA tasks (termasuk ubah status di baris dengan Save/Undo per baris dan Save all), tapi hanya task automation di **sprint Automation** yang dipilih (di Portament: satu minggu). Kalau panjang sprint Automation diubah jadi lebih dari seminggu, daftarnya otomatis dikelompokkan per minggu (Senin sampai Jumat, dari tanggal mulai), minggu terbaru di atas.
4. **My work.** Task milik sendiri di sprint terpilih, dengan pilihan **QA tasks / Automation** (tombol segmen dengan jumlah task), dikelompokkan per status (Blocked, In Progress, To Do, Pending, Done, lalu task tanpa status; status tanpa task tidak ditampilkan), lalu per ticket. Buka-tutup per ticket sama seperti QA tasks, jadi bagian Done biasanya tertutup. Status dan jam aktual langsung bisa diubah di baris, tanpa mode edit terpisah, lalu disimpan dengan **Save** di baris itu (atau **Save all** di bar kerja kalau ada dua perubahan atau lebih). **Undo** dan **Discard all** membatalkan. Orang yang hanya punya hak Admin dan membuka My work lewat alamatnya melihat "You have Admin access only" dengan link Open Team.
5. **Form Add new task / Edit task.** Dibuat lebih ringkas: semua field utama muat dalam satu layar tanpa scroll di desktop. Tombolnya bernama **Add new task** di semua halaman. Pilih jenis lewat tombol segmen (QA task / Automation), lalu ketik nomor ticket. Field utama: ticket, judul, project, environment, status, prioritas, tanggal mulai dan selesai, estimasi, aktual. Pilihan Sprint mengikuti jenis: QA task memilih dari sprint QA task, Automation dari sprint Automation (keduanya hanya yang belum ditutup, terbaru di atas); default sprint yang sedang dipilih di halaman jenis itu. Field yang jarang dipakai (Ticket link, Other links, Notes, Sprint) ada di bagian lipat **Links, notes and sprint**, yang menyebut isinya kalau sudah terisi ("2 links, notes") dan terbuka sendiri kalau ada error di dalamnya. Kalau ticket sudah ada, jenis, judul, link, dan project terisi dari task terakhir ticket itu; yang sudah diketik tidak ditimpa. Petunjuk di bawah field ticket menyebut hasilnya: "Known ticket with 2 tasks. Type, title, link and project were filled in." atau "New ticket. It is created when you add the task." Form yang dibuka dari halaman ticket atau dari Copy as Prod task sudah berisi jenis, judul, link, dan project, dan isian itu tetap dipakai, jadi petunjuknya hanya "Known ticket with 2 tasks." Kalau Add task ditekan saat pencarian ticket belum selesai, atau setelah pencarian gagal, form menunggu atau mengulang pencarian itu dulu dan mengisi judul dan link yang masih kosong dari ticket sebelum menyimpan, supaya judul dan link ticket tidak terhapus. Kalau ticket tetap tidak bisa dibaca, task tidak disimpan dan form menulis "Could not check ticket AUTO-100, so the task was not saved. Check your connection and try again." Prefix ticket milik project Automation Test otomatis memilih Automation. Pilihan project mengikuti jenis. Sprint yang ditutup tidak bisa dipilih. Pemilik selalu diri sendiri. Field link: **Ticket link** (satu) dan **Other links** (satu per baris). Tombol simpan: "Add task" untuk task baru, "Save changes" untuk edit. Selama menyimpan, semua field dikunci; kalau gagal, isiannya tetap dan fokus kembali ke field semula. Ada aksi "Copy as Prod task" untuk membuat task Prod dari task Dev, dan Delete dengan konfirmasi. Copy as Prod task menyalin task yang tersimpan; kalau form masih berisi perubahan yang belum disimpan, form bertanya dulu: "Discard unsaved changes?" dengan tombol **Discard and copy**.
   - **Pesan error form**, digabung dalam satu baris di atas tombol; semua field yang salah ditandai dan field pertama difokus (bagian lipat terbuka kalau field itu ada di dalamnya): "Enter a ticket.", "Choose a project.", "Choose an environment.", "Choose a status.", "Choose a priority.", "Every sprint is closed. Ask an admin to reopen or create one." (untuk Automation: "Every automation sprint is closed. ..."), "Ticket link must start with http:// or https://.", "Each other link must start with http:// or https://.", "End date cannot be before the start date.", "Estimate cannot be negative.", "Actual hours cannot be negative." Pilihan environment dan status task baru terisi Dev dan To Do; di Edit task import yang kolom itu kosong, pilihannya menampilkan "Choose an environment" atau "Choose a status" sampai diisi. Estimasi dan aktual yang dikosongkan disimpan sebagai tidak ada nilai, bukan 0.
   - **Ticket task yang sudah tersimpan tidak bisa diganti**: field Ticket read-only dengan keterangan "A saved task keeps its ticket. To use another ticket, delete this task and add a new one." Task import tanpa ticket justru diminta ticketnya ("This task was imported without a ticket. Enter its ticket to save it.").
   - **OffDay**: kalau project OffDay dipilih, field ticket, judul, link, dan environment disembunyikan, estimasi dan aktual dikunci 0, dan muncul keterangan "Off day: no ticket and 0 hours. Set the dates of the days off." Yang diisi hanya tanggal (dan catatan kalau perlu).
6. **Halaman ticket.** Di atas ada tombol **Back** dan breadcrumb (misalnya Portament / Automation / AUTO-100). Back kembali ke daftar asal dengan filter dan posisi scroll yang sama; kalau halaman ticket dibuka langsung dari link, Back membuka QA tasks atau Automation sesuai jenis ticket. Kepala halamannya memakai susunan yang sama dengan halaman lain: judul berisi nomor ticket dan judulnya, di bawahnya People, Project, Type, Hours, dan Links, dan di atas tabel History, tombol **Add new task** yang membuka form dengan ticket, judul, link, dan project sudah terisi (untuk retest atau task Prod). Di bawahnya tabel **History**: semua task pada ticket itu dari semua sprint dan orang, dari yang paling lama, dengan kolom yang sama seperti daftar task (Sprint, Person, Environment, Status, Priority, Dates, Est / actual, Notes) dan tombol Edit di task milik sendiri yang sprintnya masih terbuka. Priority yang kosong ditulis "–". Kolom Type hanya muncul kalau ticket punya task QA dan Automation. Di layar 820px ke bawah (HP dan tablet tegak) tabel bertumpuk jadi kartu.
7. **Capacity.** Tabel per anggota untuk **bulan** terpilih (default bulan ini; pilihan berisi bulan yang punya sprint ditambah bulan ini, terbaru di atas; pilihannya diingat per tim selama sesi). Barisnya adalah orang yang punya baris kapasitas di bulan itu, termasuk yang sudah keluar dari tim (dengan namanya). Kolomnya: hari kerja, jam per hari, cuti, **QA tasks done** dan **Automation done** (task Done dari semua task orang itu jenis itu di bulan itu, misalnya "9 / 9", atau "0 / 0" kalau tidak ada; OffDay tidak dihitung), jam tersedia, estimasi, aktual, sisa jam, dan utilisasi. Estimasi, aktual, dan jumlah Done menghitung semua task di sprint QA task dan sprint Automation yang masuk bulan itu; kalimat di atas tabel menyebut sprint-sprintnya ("Estimate and actual count every task in the sprints of December 2026: QA task Sprint7 and automation Sprint7, Sprint8."), atau "No sprint falls in December 2026 yet, so there are no hours to count." Baris **Team** menjumlahkan orang yang punya baris; kalau tidak semua orang yang punya task di bulan itu sudah mengisi kapasitas, baris itu menulis "x of y people". Orang yang punya task tapi belum mengisi kapasitas disebut di bawah tabel ("No capacity yet: Dina. Their tasks are not in the Team row."). Bagian "Hours and capacity" yang dulu ada di Dashboard pindah ke sini. Utilisasi ditampilkan sebagai **persen yang berubah warna**, tanpa label kata: hijau 70% sampai 100%, kuning di bawah 70%, merah di atas 100%. Arti warna dijelaskan di bawah tabel, dan pembaca layar tetap mendengar kata statusnya (Optimal, Underutilized, Overloaded). Tombol **Edit my capacity** (atau **Add my capacity** kalau orangnya belum punya baris di bulan itu) di bar kerja membuat baris sendiri bisa diedit; selama mengedit, tombol itu berganti menjadi "Editing your row", **Discard**, dan **Save capacity** di tempat yang sama. Baris baru ada di paling atas selama diisi, dengan isian awal: hari kerja = hari Senin sampai Jumat di bulan itu, jam per hari = baris terakhir orang itu di bulan mana pun (kosong kalau belum pernah), cuti 0. Jam tersedia, sisa jam, dan utilisasi baris itu dan baris Team dihitung ulang saat mengetik (isian yang tidak terbaca dihitung 0), tapi baru tersimpan setelah Save capacity. Sebelum dikirim, isian ditolak dengan "Fill in working days, hours per day and leave days with numbers of 0 or more." atau "Leave days cannot be more than working days.", dan isiannya tetap. Setelah tersimpan muncul "Capacity saved for December 2026." Mengganti bulan atau meninggalkan halaman dengan isian yang belum disimpan meminta konfirmasi dulu. Bulan tanpa baris kapasitas menampilkan "Capacity for December 2026 was not recorded" dengan tombol Add my capacity. Kalau semua sprint di bulan itu sudah Closed, kapasitas bulan itu read-only, dengan banner "Every sprint in December 2026 is closed, so capacity is read only."; bulan tanpa sprint tetap bisa diisi. Kalau bulan itu ditutup saat seseorang sedang mengedit, Save capacity ditolak dengan "This was changed by someone else, and the page now shows the latest version. Check it and try again.", tidak ada yang tersimpan, halaman dimuat ulang, dan tabelnya menjadi read-only. Hanya yang punya hak Member yang bisa mengisi baris sendiri; yang hanya Admin melihat tabelnya read-only.
8. **Sprints** (hanya admin). Dua bagian: **QA task sprints** dan **Automation sprints**. Masing-masing punya pengaturan **Sprint length** yang bebas: satu isian angka dan satu pilihan satuan (**working days**, **weeks**, atau **months**), misalnya 3 weeks, 10 working days, atau 2 months, dengan tombol Save length. Di bawahnya ada pratinjau yang berubah saat mengetik: "Next new sprint: Sprint9, 1 Feb to 28 Feb 2027 (20 working days)". Angka di luar batas ditolak dengan pesan di tempat, tombol **New ... sprint**, dan tabel sprint (tanggal, hari kerja, status, jumlah task, dan **Capacity month**: bulan kapasitas tempat sprint itu dihitung). Aksinya:
   - **New sprint**: nama, tanggal mulai dan selesai, dan hari kerja. Isian awal mengikuti Sprint length jenis itu: mulai setelah sprint terakhir jenis itu (atau hari ini untuk tim baru); satuan months yang mulai tanggal 1 selesai di akhir bulan ke-N (kalau mulai di tanggal lain, selesai sehari sebelum tanggal yang sama N bulan kemudian); satuan weeks mulai Senin berikutnya dan selesai Jumat minggu ke-N; satuan working days mulai di hari kerja berikutnya dan selesai di hari kerja ke-N. Nama awal melanjutkan nomor sprint jenis itu, apa pun panjangnya (Automation setelah Sprint7 menjadi "Sprint8", lalu "Sprint9"); bisa diganti. Sprint pertama tiap jenis otomatis jadi aktif. Di dialog New dan Edit, di bawah Working days ada baris yang berubah saat tanggal diubah, misalnya "Capacity month: December 2026.", supaya admin tahu ke bulan mana sprint itu dihitung.
   - **Edit**: ubah nama, tanggal, dan hari kerja. Nama harus unik per jenis di tim. Mengubah tanggal bisa memindahkan sprint ke bulan kapasitas lain.
   - **Make active**: menjadikan sprint ini default jenisnya untuk semua anggota. Sprint aktif sebelumnya tetap terbuka.
   - **Close**: mengunci sprint. Konfirmasi menyebut jumlah task yang belum Done. Pekerjaan yang belum selesai dicatat ulang oleh pemiliknya di sprint berikutnya.
   - **Reopen**: membuka kunci lagi.
   - **Delete**: hanya untuk sprint yang tidak aktif dan tanpa task. Kapasitas tidak terikat ke sprint, jadi tidak menghalangi.
9. **Export.** Semua anggota tim bisa mengunduh data tim sebagai **CSV** atau **Excel (.xlsx)**. Semua kriteria ada dalam satu panel: label di kiri, pilihan di kanan, dan bar Download di bagian bawah panel. Kriteria:
   - **File type**: CSV atau Excel (.xlsx). File Excel dibuat langsung di browser tanpa library dan tanpa request keluar: satu sheet (Tasks atau Capacity), baris judul tebal dan dibekukan, filter di baris judul, lebar kolom menyesuaikan isi, jam sebagai angka.
   - **What to export**: Tasks atau Capacity.
   - **QA task sprints** dan **Automation sprints**: dua pilihan terpisah (default: sprint QA task dan sprint Automation yang sedang dipilih; dari tombol Export these: sprint yang sedang dipilih di halaman itu). Untuk Capacity, kedua pilihan sprint diganti satu pilihan **Months** (default: bulan sprint QA task terpilih). **People** default semua. **People** juga berisi orang yang sudah keluar dari tim, dan "Everyone" ikut menghitung mereka, supaya total sprint lama tidak berkurang. Sprint, People, Type, Status, Environment, dan Priority memakai **dropdown multi-select**: satu tombol yang menyebut pilihannya ("Everyone", "Sprint7", "Sprint7, Sprint6"), dan saat dibuka berisi daftar centang dengan Select all dan Clear. Tutup dengan klik di luar atau Escape.
   - Khusus Tasks: **Type** (QA tasks, Automation), **Status** (termasuk "No status"), **Environment** (termasuk "No environment"), **Priority** (termasuk "No priority"), Project, tanggal mulai dari/sampai, Search dengan aturan yang sama seperti daftar task (ticket, judul, catatan, nama orang, status, project, environment, prioritas, dan sprint; semua kata harus cocok), "Include off days", "Only done tasks without actual hours".
   - Jumlah baris yang akan diunduh tampil langsung saat kriteria diubah ("104 tasks from 1 sprint, 5 people"). Kalau kosong, tombol Download menjelaskan apa yang harus dipilih. Selama data sprint atau bulan yang baru dipilih masih dimuat, tulisannya "Counting..." dan Download menunggu; kalau gagal dimuat, muncul pesan dengan tombol Try again dan data lama tidak ikut terunduh. Nama tombol mengikuti jenis file (Download CSV atau Download Excel file).
   - Kolom Tasks: Sprint, Type, Ticket, Title, Project, Owner, Environment, Status, Priority, Start date, End date, Estimate (h), Actual (h), Ticket link, Other links, Notes. Kolom Capacity: Month, Member, Working days, Hours per day, Leave days, Available (h), Estimate (h), Actual (h), Remaining (h), Utilization (%).
   - Urutan baris: Tasks menurut tanggal mulai sprint lalu yang paling lama ditambahkan; Capacity menurut bulan lalu nama.
   - Nama file: `<tim>-tasks-<sprint atau N-sprints>-<tanggal>.csv` atau `<tim>-capacity-<bulan, misalnya 2026-12, atau N-months>-<tanggal>.csv`, atau `.xlsx`. File UTF-8 dengan BOM supaya Excel membaca huruf non-ASCII dengan benar. Isi sel yang diawali `=`, `+`, `-`, atau `@` diberi tanda kutip tunggal di depannya di file CSV supaya tidak dijalankan sebagai rumus. Di file Excel sel itu ditulis sebagai teks, jadi isinya tidak diubah. Sel Excel paling banyak 32.767 karakter; catatan yang lebih panjang dipotong dan diakhiri "…" (di CSV tetap utuh).
   - Dari halaman QA tasks dan Automation ada tombol **Export these** yang membuka Export dengan sprint di halaman itu dan semua filter yang sedang dipakai, jadi isi filenya sama dengan daftar yang tampil. Tombol ini hanya ada kalau daftarnya berisi task. Kalau ada perubahan di baris yang belum disimpan, aplikasi bertanya dulu.
   - Kriteria diingat selama berpindah halaman, dan kembali ke awal saat halaman dimuat ulang.
10. **Team.** Semua anggota bisa melihat; hanya admin yang bisa mengubah.
   - Nama tim.
   - Orang di tim: nama, email, hak akses (Admin, Member, atau Admin and member), jumlah task. Admin bisa **Edit access** (dialog dengan dua centang, Admin dan Member, masing-masing dengan penjelasan singkat) dan Remove (dengan konfirmasi). Tidak bisa menyimpan tanpa centang sama sekali; untuk mengeluarkan orang, pakai Remove.
   - Anggota yang belum punya akun (hasil import) tampil dengan tulisan "No account yet" di kolom email, dan admin punya aksi **Link email** di barisnya. Aksi itu membuka dialog dengan satu isian email dan tombol "Create invite". Dialognya menyebut akibatnya: orang yang bergabung lewat undangan ini mendapat task milik anggota ini. Setelah dibuat, kolom email menampilkan alamatnya dengan keterangan "invited, has not joined yet", dan undangannya ikut tampil di daftar undangan yang menunggu. Setelah orangnya Join team, baris itu menampilkan emailnya seperti anggota lain.
   - Undangan yang menunggu, masing-masing dengan kodenya, tombol **Copy invite link**, dan Cancel invite; dan form Invite someone (nama, email, centang Admin dan/atau Member) dengan tombol "Create invite". Setelah undangan dibuat, pesan singkatnya mengingatkan admin untuk menyalin dan mengirim link-nya. Email yang sudah diundang atau sudah jadi anggota ditolak dengan pesan. Form ini untuk orang baru. Kalau nama yang diketik sama dengan anggota yang belum punya akun, form menolak dan mengarahkan ke Link email, supaya tidak ada orang yang sama tercatat dua kali.
   - Project per jenis (QA tasks, Automation) dengan jumlah pemakaian. Project yang sudah dipakai tidak bisa dihapus. Form Add a project.
11. **Settings.** Pengaturan milik pengguna sendiri, berlaku di semua tim. **Profile**: nama (wajib diisi), email (hanya tampil), dan hak akses di tim ini dengan link ke Team. **Theme**: Same as device (default, mengikuti tema terang atau gelap perangkat), Light, Dark. Pilihan tema lama dari tombol tema sebelumnya tidak dibawa, jadi semua orang mulai dari Same as device. **Task lists open with**: ticket yang belum selesai terbuka (default), semua terbuka, semua tertutup. Semua disimpan sekaligus dengan **Save settings**. **Password** ada di bagian terpisah dengan tombolnya sendiri (Change password): password sekarang dan password baru minimal 8 karakter.

**Aturan simpan (tidak ada auto-save):**
- Tidak ada perubahan yang tersimpan sendiri. Setiap perubahan lewat tombol simpan yang jelas: Add task / Save changes di form, Save per baris atau Save all di bar kerja (QA tasks, Automation, My work), Save capacity di bar kerja Capacity, Save settings di Settings. Aksi sekali klik yang mengubah data (Close, Make active, Delete, Remove) selalu minta konfirmasi. Edit access memakai dialog dengan tombol Save access.
- Konfirmasi memakai **dialog milik aplikasi**, bukan dialog bawaan browser (OK/Cancel). Judulnya berupa pertanyaan ("Delete your BILL-2145 Dev task?"), dan tombolnya menyebut aksinya ("Delete task", "Discard and leave"). Fokus awal ada di Cancel. Aksi yang menghapus memakai tombol merah.
- Kalau ada perubahan yang belum disimpan, berpindah halaman, ganti sprint, sign out, atau menutup tab akan meminta konfirmasi dulu.
- Setelah tersimpan, muncul pesan singkat yang memakai kata yang sama dengan tombolnya ("Task added", "Saved AUTO-84 Dev", "Changes saved", "Capacity saved").

**Tampilan link:** link tidak pernah ditampilkan sebagai URL lengkap. Yang tampil adalah nama layanannya, sebagai chip yang bisa diklik dan membuka tab baru: Notion, Google Sheets, Google Docs, Google Slides, Google Forms, Google Drive, GitHub, GitLab, Slack, Figma, Jira, Loom. Domain lain tampil sebagai nama domain tanpa "www" (misalnya "example.com"). Ini berlaku untuk Ticket link, Other links, dan URL di dalam catatan.

Setiap tabel dan dashboard punya tampilan saat data kosong, saat memuat, dan saat gagal memuat. Sprint yang ditutup menampilkan banner "closed, read only" di setiap halaman.

## 7. Rumus

Rumus disalin dari sheet Dashboard, Capacity_Planning, dan `Salinan dari Member_Summary`. Semua rumus lama menjumlahkan `Sprint_Backlog` **dan** `Automation_backlog`, jadi angka gabungan (jam tim, kapasitas, utilisasi) tetap sama walau tampilannya dipisah per jenis. (`Member_Summary` yang lama hanya menghitung `Sprint_Backlog` dan tidak dipakai sebagai acuan.)

- Jam aktual dan estimasi dijumlahkan dari **semua status**, tidak hanya Done.
- Tidak ada project yang dikecualikan dari jam. Project penampung pekerjaan lain-lain juga ikut dihitung. **OffDay** tetap project, tapi task OffDay selalu 0 jam dan tidak dihitung sebagai task di jumlah task, bar status, dan garis waktu sprint. Cuti untuk kapasitas tetap diisi di leave_days.

| Metrik | Rumus |
|---|---|
| Total task | Jumlah task di sprint terpilih |
| Jumlah per status | Jumlah task per status di sprint terpilih |
| Jam tersedia (per anggota) | (working_days − leave_days) × hours_per_day, paling kecil 0 (saat mengetik, cuti bisa sempat lebih besar dari hari kerja) |
| Kapasitas tim | Jumlah jam tersedia semua anggota yang punya baris kapasitas di bulan itu (menggantikan angka 736 yang diketik manual). Kalau bulan itu belum punya data kapasitas, tampil "Capacity for <bulan> was not recorded", bukan 0 |
| Estimasi / aktual (per anggota) | Jumlah est_hours / actual_hours milik anggota di semua sprint QA task dan Automation yang masuk bulan itu |
| Utilisasi | aktual ÷ jam tersedia (0 kalau jam tersedia 0) |
| Sisa jam | jam tersedia − aktual |
| Warna utilisasi | Di atas 100% merah, 70% sampai 100% hijau, di bawah 70% kuning. Tidak ada label kata di tampilan |
| Per jenis (QA task / Automation) | Jumlah task, jumlah per status, estimasi, dan aktual difilter `track`. Kapasitas dan utilisasi tetap gabungan |
| Utilisasi tim | Aktual dari anggota yang punya baris kapasitas ÷ kapasitas tim. Kalau belum semua anggota mengisi kapasitas, tampil "x of y people" supaya angkanya tidak menyesatkan |
| Garis waktu sprint | Hari kerja lewat = hari Senin sampai Jumat dari start_date sampai hari ini (maksimal sampai end_date; sprint tertutup dihitung penuh). Dibandingkan dengan Done ÷ total task. "On track" kalau persentase Done + 5 poin ≥ persentase hari kerja lewat, selain itu "Behind" |

## 8. Migrasi dari spreadsheet

Import sekali lewat skrip, dari `Sprint_Backlog`, `Automation_backlog`, dan `Capacity_Planning`, ke tim baru bernama **Portament**. Sheet lain (Dashboard, Member_Summary, salinannya) hanya berisi rumus, jadi tidak perlu dipindah.

Skrip berjalan di komputer sendiri (`npm run import:build`, caranya di `README.md`). Hasilnya laporan import dan satu file SQL yang masuk seluruhnya atau batal seluruhnya, dan pembuktian ikut berjalan di dalamnya. File yang sama dipakai untuk database lokal dan produksi. Selama tim masih mengisi spreadsheet, skrip bisa dijalankan lagi dengan file yang lebih baru. Import menolak berjalan kalau tim Portament sudah ada, supaya data tidak masuk dua kali.

Angka di bagian ini dihitung dari file 21 Desember 2026: 1.209 baris terisi, 1.196 di antaranya menjadi task, milik 7 orang.

Aturan pembersihan:
- **Tanggal:** teks "dd/mm/yyyy" diubah jadi tanggal. Tanggal yang hari dan bulannya tertukar dibetulkan kalau tukarannya membuat tanggal jatuh di dalam rentang sprintnya, kecuali kalau tanggal mulai dan selesai aslinya sudah berurutan dan tukaran itu malah membaliknya (10 tanggal dibetulkan). Tanggal lain di luar rentang sprint dibiarkan, karena mulai beberapa hari lebih awal atau selesai lebih lambat itu wajar. Yang dikosongkan hanya tanggal yang mustahil: bukan tanggal, sebelum 1 Mei 2026, atau setelah 31 Januari 2027 dan lebih dari sebulan setelah sprintnya berakhir, dan tanggal selesai yang lebih awal dari tanggal mulai. Semuanya masuk laporan import.
- **Project:** project yang ditulis dengan dua ejaan digabung jadi satu nama. Pasangan namanya dibaca dari konfigurasi import lokal (bagian 13) dan dicantumkan di laporan import.
- **Jenis (track):** baris dari `Automation_backlog`, dan baris `Sprint_Backlog` dengan project "Automation Test", menjadi Automation. Sisanya QA task. Hasilnya 113 task automation dan 1.083 QA task.
- **Sprint:** sprint QA task dibuat dari nama sprint di data. Tanggal mengikuti pola satu bulan kalender (Sprint1 = Juni 2026 sampai Sprint7 = Desember 2026) dan dicek ulang oleh admin setelah import. Sprint dengan nomor tertinggi aktif (sekarang Sprint7), yang sebelumnya closed. Nama sprint yang tidak dikenali menghentikan skrip dan menyebut nomor barisnya, begitu juga kolom yang pindah tempat. Kolom lain yang berisi tapi tidak dipakai disebut di laporan.
- **Sprint Automation:** baris `Automation_backlog` punya kolom tanpa judul berisi nama sprint mingguan yang dipakai tim (Auto-Sprint1, Auto-Sprint2). Nama itu dipakai langsung: Auto-Sprint1 = 14 sampai 18 Desember 2026, dan setiap nomor berikutnya satu minggu kemudian, Senin sampai Jumat. Sprint mingguan dengan nomor tertinggi aktif, yang lain tetap terbuka. Task automation tanpa nama mingguan masuk ke sprint Automation yang namanya sama dengan sprint QA task-nya (Sprint2, Sprint3, dan Sprint6, closed), kecuali Sprint7, yang hanya 1 sampai 11 Desember 2026 (9 hari kerja) dan tetap terbuka supaya task yang belum selesai masih bisa diperbarui.
- **Anggota:** semua nama yang muncul di data (termasuk yang tidak ada di dropdown member) dibuat sebagai baris `team_members` tim Portament tanpa akun (`profile_id` kosong), karena spreadsheet tidak menyimpan email. Task dan kapasitas hasil import menunjuk ke baris itu. Baris tanpa nama anggota (12 baris, tanpa jam) tidak diimport, karena task harus punya pemilik, dan dicantumkan di laporan. Skrip import menerima **email admin QA** sebagai masukan, langsung membuat undangan Link email untuk anggota itu, dan menulis link undangannya ke file lokal, supaya ada satu orang yang bisa masuk dan menyambungkan yang lain. Sisanya disambungkan admin lewat Link email di halaman Team (bagian 4 dan 6). Yang sudah tidak aktif ditandai nonaktif dan tidak perlu disambungkan.
- **Ticket:** baris dengan nomor yang sama digabung ke satu ticket. Spasi dan URL ganda dibersihkan. Judul diambil dari slug link Notion.
- **OffDay:** tetap jadi project. Baris OffDay lama diimport tanpa ticket, estimasi dan aktualnya diubah jadi 0, dan setiap baris yang jamnya berubah dicantumkan di laporan import.
- **Kolom link berisi judul, bukan URL** (103 baris): teksnya menjadi judul, dan link di balik sel itu dipakai sebagai link ticket. Judul dan link pertama sebuah ticket yang dipakai; judul lain dicantumkan di laporan, link lain disimpan di task-nya.
- **Baris yang tampak dobel** (orang dan ticket yang sama di kedua sheet, atau baris yang persis sama): semuanya diimport supaya angkanya sama dengan spreadsheet, dan dicantumkan di laporan. Kalau memang dobel, pemiliknya yang menghapus.
- **Satu sel berisi beberapa nomor ticket** (9 baris; bentuknya seperti "MOB-210" dan "MOB-211" dalam satu sel): baris itu **tetap satu task**, tidak dipecah. Task-nya masuk ke ticket pertama di sel itu, dan nomor lainnya ditulis di awal catatan ("Also covers MOB-211."), supaya tetap ketemu lewat Search. Dengan begitu jumlah task dan jam sama persis dengan spreadsheet, dan jam tidak terhitung ganda. Baris seperti ini dicantumkan di laporan import. Kalau pemiliknya memang ingin satu task per ticket, ia menambahkannya sendiri setelah import.
- **Baris tanpa nomor ticket** tetap diimport karena jamnya ikut dihitung di rumus kapasitas lama. Sel yang hanya berisi "-" atau spasi dihitung sebagai tanpa nomor. Urutannya: kalau ada link Notion, ticket dikenali dari ID halaman Notion, dengan kode dan judul dari slug link. Kalau tidak ada link tapi sel ticket berisi nama pekerjaan ("Payment Gateway"), nama itu jadi kode ticket. Kalau tidak ada keduanya, task diimport tanpa ticket dan tampil di blok "No ticket". Ketiga kasus dicantumkan di laporan import.
- **Kolom wajib yang kosong** (28 baris tanpa project, environment, atau status, dan 17 baris tanpa prioritas): diimport apa adanya, tidak diisi tebakan. Aturannya ada di bagian 5, "Kolom wajib dan baris import". Setiap baris seperti ini dicantumkan di laporan import.
- **Baris tanpa sprint** (2 baris, satu di antaranya tanpa tanggal)**:** kalau tanggal mulainya jatuh di dalam tepat satu sprint jenis itu, baris masuk ke sprint itu. Kalau tidak punya tanggal, atau tanggalnya tidak jatuh di sprint mana pun, baris tidak diimport. Dua-duanya dicantumkan di laporan import lengkap dengan jamnya, karena inilah satu-satunya tempat angka per sprint boleh berbeda dari spreadsheet.
- **Urutan:** `created_at` diisi mengikuti urutan baris di sheet, supaya urutan "Newest added" sama dengan urutan input di spreadsheet.
- Skrip menghasilkan **laporan import**: jumlah baris masuk, baris yang diubah, dan baris yang perlu dicek manual.
- **Kapasitas:** spreadsheet hanya menyimpan kapasitas satu sprint (Sprint7) dan sheet leave_Plan kosong. Kapasitas Sprint7 diimport sebagai kapasitas **Desember 2026** (bulan Sprint7). Bulan lain tampil "not recorded". Bulan yang semua sprintnya Closed read-only; kalau perlu diisi, admin membuka (reopen) salah satu sprint di bulan itu dulu.
- **Pembuktian:** untuk setiap sprint (QA task dan Automation) dan anggota, jumlah task, total estimasi, dan total aktual di website harus sama dengan hasil rumus `Salinan dari Member_Summary` pada file asli. Skrip lebih dulu mencocokkan hitungannya sendiri dengan sheet itu, lalu database dicocokkan di dalam import: total per sprint dan orang, dan setiap task satu per satu dengan hasil pembersihan. Satu saja berbeda, seluruh import dibatalkan. Sheet itu memakai satu nama Sprint7, jadi QA task Sprint7, Automation Sprint7, dan semua Auto-Sprint yang berlabel Sprint7 dijumlahkan. Pembersihan hanya mengubah tanggal, nama project, judul/link, dan penggabungan ticket, jadi angka-angka ini tidak boleh berubah. Selisih hanya boleh terjadi pada baris yang tidak punya sprint atau nomor ticket, dan pada baris OffDay yang jamnya dinolkan. Semua baris itu harus tercantum di laporan import, dan pembuktian dihitung tanpa baris OffDay.

**Automation per minggu.** Tim sudah memakai sprint mingguan di spreadsheet sejak 14 Desember 2026, jadi tidak ada task yang perlu dipindah setelah import. Yang tersisa untuk admin: menutup Automation Sprint7 dan Auto-Sprint1 setelah tidak ada lagi task yang dikerjakan, dan membuat sprint baru tiap minggu. Isian awalnya melanjutkan nama yang ada (setelah Auto-Sprint2: Auto-Sprint3, 28 Desember 2026 sampai 1 Januari 2027). Auto-Sprint1 dan Auto-Sprint2 masuk kapasitas Desember bersama Sprint7.

**Nama sprint dua jenis.** QA task dan Automation boleh punya sprint bernama sama dengan rentang berbeda: Sprint7 QA task adalah seluruh Desember, Sprint7 Automation hanya sampai 11 Desember. Supaya tidak tertukar, nama sprint selalu tampil bersama tanggalnya di pilihan sprint, dan di tempat yang memuat kedua jenis, jenisnya selalu ikut disebut: panel Dashboard per jenis, kalimat di atas tabel Capacity ("QA task Sprint7 and automation Sprint7"), dua pilihan sprint terpisah di Export, dan kolom Type di file export.

## 9. Pendekatan teknis

| Pendekatan | Kelebihan | Kekurangan |
|---|---|---|
| **A. Website React (Vite + TypeScript) langsung ke Supabase, keamanan lewat RLS** *(dipilih)* | Paling sederhana: tidak ada server sendiri. Hosting statis gratis (Vercel, Netlify, atau Cloudflare Pages). Login, database, dan realtime sudah disediakan Supabase | Semua aturan akses (milik sendiri dan tim sendiri) harus benar di RLS, jadi policy wajib dites |
| B. Next.js dengan server sendiri | Logika bisa disembunyikan di server | Lebih banyak bagian untuk dirawat, padahal tidak ada logika rahasia di aplikasi ini |
| C. Tanpa koding (database Notion, atau Supabase + Appsmith) | Paling cepat jadi | Sulit membuat aturan "edit hanya milik sendiri" per baris, pemisahan tim, dan rumus kapasitas yang rapi. Tampilan terbatas |

A dipilih karena kebutuhannya baca/tulis data dengan aturan per baris dan per tim, dan itu memang keahlian Supabase. Detail library di luar React, Vite, dan supabase-js diserahkan ke builder.

**Login:** Supabase Auth dengan email dan password (tanpa Google, tanpa link login lewat email). Tidak ada allowlist global; akses data ditentukan oleh keanggotaan tim.

**Login tanpa email keluar.** Pemilik memilih email dan password supaya tidak perlu layanan SMTP (jawaban f). Layanan email bawaan Supabase tidak bisa dipakai untuk pengguna sungguhan: menurut dokumentasinya (dicek 14 Desember 2026) batasnya 2 email per jam dan hanya terkirim ke anggota organisasi Supabase itu sendiri. Jadi MVP dirancang supaya tidak ada satu pun email yang harus terkirim:

- **Konfirmasi email dimatikan** (pengaturan "Confirm email" di Supabase Auth). Dengan begitu akun langsung aktif dan orangnya langsung punya sesi setelah mendaftar. Akibatnya alamat email tidak pernah dibuktikan milik orangnya.
- **Karena email tidak terbukti, undangan tidak boleh bergantung pada email saja.** Undangan diterima hanya dengan kode dari link undangan (bagian 4 dan 10). Email di undangan tetap dicocokkan, tapi sebagai pemeriksaan tambahan, bukan sebagai kunci.
- **Password** minimal 8 karakter (pengaturan panjang minimal di Supabase Auth). Form memakai `autocomplete` yang benar (`username`, `current-password`, `new-password`) supaya pengelola password bekerja.
- **Lupa password** tidak punya jalan otomatis di MVP. Pengelola website mengatur ulang password lewat alat admin Supabase, setelah memastikan sendiri siapa yang meminta. Admin tim tidak bisa mengatur ulang password anggotanya, karena satu akun bisa ada di beberapa tim. Cara persisnya di sisi Supabase dicek saat build.
- **Pendaftaran terbuka** (jawaban e). Batas permintaan bawaan Supabase Auth dibiarkan aktif untuk menahan pendaftaran massal. Akun tanpa tim tidak bisa membaca data apa pun.
- **Email bisa didahului orang lain.** Karena tidak ada konfirmasi, seseorang bisa mendaftar lebih dulu dengan email orang lain. Ia tidak mendapat akses apa pun (undangan butuh kode), tapi pemilik email yang asli jadi tidak bisa mendaftar dengan email itu. Kalau terjadi, pengelola website menghapus akun tersebut.
- **Sesi** bertahan sampai Sign out (token diperbarui otomatis). Tidak ada batas waktu sesi di MVP.
- **Kalau nanti butuh lupa password lewat email atau email undangan**, yang ditambah adalah SMTP sendiri dan konfirmasi email (bagian 11). Rancangan undangan dengan kode tetap bisa dipakai.

Save all (banyak perubahan sekaligus) dikirim sebagai satu request (satu `upsert` atau satu fungsi RPC), supaya berhasil semua atau gagal semua.

**Data yang sudah diubah orang lain.** Kalau penyimpanan ditolak karena datanya sudah berubah sejak halaman dimuat (misalnya admin lain menghapus sprint itu atau mencabut hak admin), halaman memuat ulang datanya sendiri dan menampilkan "This was changed by someone else, and the page now shows the latest version. Check it and try again." Pengguna tidak perlu me-reload browser.

## 10. Aturan akses (RLS)

Empat fungsi bantu di database, semuanya membaca baris `team_members` yang `profile_id`-nya sama dengan akun yang login dan masih aktif: `is_team_member(team_id)` (apa pun hak aksesnya; dipakai untuk membaca), `is_team_admin(team_id)` (punya hak Admin), `can_log_work(team_id)` (punya hak Member), dan `my_member_id(team_id)` (id baris anggota milik akun itu di tim tersebut). Anggota yang belum tersambung ke akun tidak punya akses apa pun, karena belum ada akun yang bisa login sebagai dia.

- `teams`: select kalau `is_team_member`. Insert oleh siapa pun yang login; pembuatnya otomatis dimasukkan sebagai admin (lewat fungsi RPC dalam satu transaksi). Update nama hanya `is_team_admin`.
- `team_members`: select kalau `is_team_member` di tim yang sama. Tidak ada insert atau delete langsung lewat API: orang masuk ke tim hanya lewat undangan (fungsi RPC yang mengecek kode undangan, lalu email akun sama dengan email undangan), dan mengeluarkan orang berarti `active = false` supaya task lamanya tetap ada. Update hanya oleh `is_team_admin`, hanya pada kolom `name`, `is_admin`, `is_member` dan `active`; `profile_id` tidak bisa ditulis lewat API. Hak Admin dari admin aktif terakhir tidak bisa dicabut dan admin aktif terakhir tidak bisa dinonaktifkan; `is_admin` dan `is_member` tidak boleh false keduanya (dicek di fungsi dan constraint).
- **Menyambungkan anggota ke akun:** kolom `profile_id` tidak bisa diisi lewat update biasa, juga oleh admin. Satu-satunya jalan adalah fungsi RPC terima undangan. Kalau undangannya punya `member_id`, fungsi itu mengisi `profile_id` baris anggota tersebut dengan akun yang login, dalam satu transaksi dengan penghapusan undangannya. Fungsi menolak kalau kodenya tidak cocok, kalau email akun tidak sama dengan email undangan, kalau baris anggota itu sudah punya `profile_id`, atau kalau akun itu sudah jadi anggota lain di tim yang sama. Undangan tanpa `member_id` membuat baris anggota baru seperti biasa, kecuali akun itu sudah punya baris tidak aktif di tim tersebut: baris itu yang diaktifkan kembali.
- `team_invites`: hanya admin tim yang bisa select dan delete. Undangan dibuat lewat fungsi `create_invite`, bukan insert langsung. Orang yang diundang tidak membaca tabel ini langsung. Ia memakai tiga fungsi RPC yang menerima kode: `view_invite` (nama tim, hak akses, dan email yang dituju; boleh dipanggil sebelum login), `accept_invite` dan `decline_invite` (butuh login, dan email akun harus sama dengan email undangan tanpa membedakan huruf besar kecil). Tanpa kode yang benar ketiganya tidak mengembalikan apa pun selain status penolakan. Kode yang salah dibatasi 10 per akun per jam supaya kode tidak bisa ditebak.
- `profiles`: select untuk diri sendiri dan anggota tim yang sama. Update hanya diri sendiri.
- `sprints`, `projects`, `tickets`, `work_entries`, `capacity`: **select** hanya kalau `is_team_member(team_id)`. Tidak ada satu pun data yang bisa dibaca dari luar tim.
- `work_entries`: insert/update/delete hanya kalau `owner_id = my_member_id(team_id)` dan `can_log_work(team_id)`. Saat insert, `owner_id` dipaksa sama dengan baris anggota milik akun yang login. `team_id` task, ticket, sprint, dan project harus sama.
- `capacity`: insert/update hanya kalau `member_id = my_member_id(team_id)` dan `can_log_work` di tim itu.
- **Sprint tertutup:** insert/update/delete pada `work_entries` ditolak kalau sprint-nya punya `closed_at`, juga untuk pemiliknya sendiri. Insert/update pada `capacity` ditolak kalau bulan itu punya sprint dan semuanya punya `closed_at`. Memindahkan task ke sprint tertutup juga ditolak.
- `tickets`: insert oleh anggota tim mana pun. Update oleh pembuatnya atau oleh anggota yang punya task di ticket itu. Ticket tidak bisa dihapus selama masih punya task.
- `sprints`, `projects`, `team_sprint_settings`: insert/update hanya `is_team_admin`. Delete sprint hanya kalau sprint itu tidak aktif dan tidak ada task yang merujuk ke sprint itu. Delete project hanya kalau belum dipakai.
- **Aturan tambahan untuk halaman Team dan Sprints** (migrasi `20261215000800_team_pages.sql`, tiap aturan dites):
  - `create_invite` hanya menolak email yang dimiliki anggota **aktif**, jadi orang yang sudah dikeluarkan bisa diundang lagi.
  - `create_invite` dengan `member_id` (Link email) menolak email milik akun yang punya baris **tidak aktif** di tim, karena `accept_invite` akan menjawab `already_member` (migrasi `20261216000100_link_email_removed.sql`).
  - `accept_invite`: kalau akun itu sudah punya baris **tidak aktif** di tim dan undangannya tanpa `member_id`, baris itu menjadi aktif dengan hak akses dari undangan, undangannya dihapus, dan hasilnya `joined`. Baris yang aktif, atau undangan dengan `member_id`, tetap `already_member`.
  - Saat `team_members.active` berubah dari true ke false, undangan Link email anggota itu (`team_invites.member_id`) dihapus dalam pernyataan yang sama (trigger).
  - Project OffDay tidak bisa dihapus selama timnya ada ("The OffDay project cannot be removed.") dan harus tetap punya kedua jenis pekerjaan ("The OffDay project is used for both QA tasks and automation."). Namanya dicocokkan tanpa membedakan huruf besar kecil.
  - Jenis pekerjaan (`tracks`) tidak bisa dicabut dari project selama masih ada task project itu dengan jenis tersebut ("This project still has tasks for that type of work.").
  - Fungsi `team_work_counts(p_team)` (security invoker, hanya `authenticated`) mengembalikan jumlah task dan jumlah yang belum Done per pemilik, sprint, project dan jenis pekerjaan; RLS membatasi hasilnya ke tim sendiri.
  - Fungsi `save_task(p_team, p_id, p_task)` (security invoker, hanya `authenticated`, migrasi `20261216000200_task_pages.sql`) menyimpan task dan ticketnya dalam satu transaksi: ticket dicari atau dibuat lewat kode tanpa membedakan huruf besar kecil (kode tersimpan memakai huruf pembuat pertama), judul dan link ticket ikut diperbarui, dan kalau task ditolak tidak ada ticket yang tertinggal. Task yang sudah tersimpan dan punya ticket tidak bisa pindah ke ticket lain ("A saved task keeps its ticket."); task impor tanpa ticket mendapat ticket saat disimpan.
- **Tes wajib:** setiap policy dites dengan tiga akun: A dan B di tim yang sama, C di tim lain. B tidak bisa mengubah atau menghapus data A. C tidak bisa membaca apa pun dari tim A dan B. Ditambah satu akun Admin saja di tim A: bisa mengelola sprint, tapi insert task dan kapasitas ditolak. Keduanya dites juga lewat API langsung, bukan hanya lewat tampilan.
- **Tes sambungan anggota:** anggota import D punya task dan belum punya akun. Setelah admin membuat undangan Link email untuk D dan akun dengan email itu Join team: jumlah orang di tim tidak bertambah, akun itu bisa mengubah task D, dan nama D hanya muncul sekali di filter Member. Akun dengan email yang sama tapi tanpa kode tidak bisa melihat atau menerima undangan itu, dan akun dengan kode yang benar tapi email lain juga ditolak. Admin tidak bisa mengisi `profile_id` lewat API langsung. Baris D yang sudah tersambung tidak bisa disambungkan ke akun kedua.

## 11. Setelah MVP

- Halaman checklist test case (pengganti sheet `Test Case`: node, PIC, cek sheet, cek ticket, cek sukses).
- Riwayat perubahan per task.
- Update realtime di dashboard.
- Mengambil judul dan status ticket dari Notion.
- Email dari website: lupa password, konfirmasi email saat mendaftar, dan notifikasi undangan. Ketiganya butuh SMTP sendiri (di MVP, admin menyalin link undangan dan mengirimkannya sendiri, dan lupa password ditangani pengelola website).

## 12. Pertanyaan terbuka

Pertanyaan e sampai h sudah dijawab pemilik; jawabannya ada di bagian 13. Saat ini tidak ada pertanyaan terbuka.

## 13. Keputusan yang diambil di dokumen ini (bisa dikoreksi)

- Utilisasi selalu dihitung dari kapasitas satu bulan penuh, juga saat bulan itu masih berjalan, bukan pro-rata (keputusan pemilik; dulu ditulis per sprint, sebelum kapasitas dicatat per bulan). Akibatnya di tengah bulan persen biasanya masih kuning; itu wajar dan tidak berarti tim kurang kerja.
- Satuan data adalah task milik satu orang, bukan satu baris per ticket, karena 117 ticket dikerjakan lebih dari satu orang.
- Project melekat ke task, bukan ke ticket.
- Pekerjaan lanjutan di sprint berikutnya jadi baris baru.
- Bulan tanpa data kapasitas tampil "Capacity for <bulan> was not recorded" dengan tombol Add my capacity.
- Status Done tidak mewajibkan jam aktual, tapi task Done tanpa jam aktual ditandai di dashboard (di data lama ada 47) dan bisa difilter.
- Panjang sprint bebas (angka dan satuan), bukan pilihan jadi 1 week / 2 weeks / 1 month (permintaan pemilik).
- Automation dipisah lewat kolom `track` di task, dengan halaman, pilihan project, dan **sprint sendiri** (permintaan pemilik: QA task per bulan, Automation per minggu, bisa berubah). Panjang sprint diatur per jenis di halaman Sprints.
- Kapasitas dicatat **per bulan**, bukan per sprint, karena kapasitas adalah jatah jam yang dipakai bersama oleh QA task dan Automation (keputusan pemilik). Sprint masuk ke bulan berdasarkan tanggal **sprint** (bulan dengan hari kerja terbanyak), bukan tanggal task, karena di spreadsheet ada task automation berlabel Sprint7 yang tanggalnya masih di akhir November. Kapasitas Sprint7 di spreadsheet diimport sebagai Desember 2026.
- Perubahan langsung di baris disimpan dengan Save/Undo di baris itu dan Save all di bar kerja, bukan bar yang melayang di bawah layar (permintaan pemilik: bar bawah terasa tidak pada tempatnya dan bertabrakan dengan pesan toast).
- Pengaturan sprint dibuat per jenis kerja (QA task, Automation), bukan per project, karena yang jadwalnya beda adalah jenisnya. Kalau nanti satu project QA butuh jadwal sendiri, itu perlu jenis kerja baru.
- Pilihan sprint pindah dari sidebar ke kepala halaman.
- Penguncian sprint lama diputuskan per sprint lewat tombol Close/Reopen oleh admin. Hasil import: Sprint 1 sampai 6 closed.
- Make active tidak otomatis menutup sprint sebelumnya. Menutup adalah langkah terpisah.
- Satu project bisa punya lebih dari satu awalan ticket (`ticket_prefixes`, array), karena data tim Portament punya project dengan dua awalan.
- Make active berjalan lewat satu fungsi (`set_active_sprint`) yang memindahkan tanda aktif dalam satu transaksi, supaya selalu ada tepat satu sprint aktif per jenis dan tidak ada celah di antara dua perintah terpisah. Sprint pertama di sebuah jenis otomatis aktif.
- Sidebar menjadi panel geser di layar di bawah 900px.
- Cuti dan kapasitas diisi oleh masing-masing anggota untuk dirinya sendiri.
- Admin hanya mengelola tim, sprint, dan project, tidak bisa mengubah pekerjaan orang lain.
- Data dipisah per tim dengan `team_id` di setiap tabel dan RLS berbasis keanggotaan tim. Satu database untuk semua tim, bukan database per tim.
- Satu orang bisa ada di beberapa tim, dengan hak akses berbeda di tiap tim.
- Tidak ada auto-save. Perubahan banyak status disimpan sekaligus dengan satu tombol.
- Urutan default daftar task: yang terakhir ditambahkan di atas.
- Link ditampilkan sebagai nama layanan, bukan URL lengkap.
- Bahasa tampilan website: Inggris, mengikuti label di spreadsheet.
- Admin tim Portament adalah admin QA (lead QA). (Jawaban pertanyaan a.)
- Login lewat email dan password, tanpa Google (tidak ada akun Google kantor) dan tanpa link login lewat email. (Jawaban b, diperbarui oleh jawaban f.)
- OffDay tetap project, tanpa ticket dan 0 jam. (Jawaban c.)
- Siapa pun yang login boleh membuat tim. (Jawaban d.)
- Theme dan "Task lists open with" di Settings disimpan per akun di browser (`localStorage`), jadi tidak ikut pindah ke perangkat lain; nama disimpan di database.
- Daftar task dikelompokkan per ticket. Status dan jam aktual milik sendiri bisa diubah langsung di daftar, lalu disimpan sekaligus.
- Konfirmasi memakai dialog aplikasi dengan tombol yang menyebut aksinya.
- Anggota tim tidak dibuat atau dihapus langsung lewat API. Orang masuk hanya lewat undangan, dan mengeluarkan orang berarti `active = false` supaya task lamanya tetap ada. Syarat "minimal satu admin" hanya menghitung admin aktif yang sudah punya akun, karena anggota tanpa akun tidak bisa login dan tidak bisa mengelola tim. Baris yang dibuat skrip import dikecualikan.
- Font di-host sendiri (tidak memanggil Google Fonts), supaya tidak ada permintaan ke layanan luar saat halaman dibuka.
- Hak akses Admin dan Member bisa dipilih keduanya (permintaan pemilik). Yang membuat tim mendapat keduanya.
- Export berupa CSV atau Excel (.xlsx) dengan kriteria sprint, orang, jenis, status, project, tanggal, dan teks (permintaan pemilik). File Excel dibuat di browser tanpa library tambahan.
- Export juga punya kriteria Environment dan Priority, supaya Export these mengunduh tepat task yang tampil di daftar (disetujui pemilik, 21 Desember 2026). Pencariannya memakai aturan yang sama dengan daftar task, dan orang yang sudah keluar dari tim tetap ikut di "Everyone".
- Catatan yang melebihi batas satu sel Excel dipotong di file Excel, Export these hanya tampil kalau ada task, dan kriteria Export tidak disimpan setelah halaman dimuat ulang.
- Kepala halaman berupa pita dengan breadcrumb, menempel di desktop; di layar sempit yang menempel bar atas.
- Label utilisasi dihapus; persennya berubah warna (keputusan pemilik).
- Isian awal hari kerja di baris kapasitas baru memakai hari Senin sampai Jumat di bulan itu, bukan `default_working_days` sprint (keputusan pemilik, pertanyaan h). Libur nasional dikurangi sendiri oleh tiap orang saat mengisi barisnya.
- Warna utilisasi mengikuti persen yang tampil, yaitu yang sudah dibulatkan: 100,4% tampil "100%" dan tetap hijau, 69,5% tampil "70%" dan sudah hijau.
- Judul kolom daftar task selalu tampil, dan blok tertutup memakai urutan kolom yang sama dengan nama owner (permintaan pemilik).
- Halaman ticket punya tombol Back.
- Halaman **Settings** (baru): nama, tema (Same as device, Light, Dark), dan keadaan awal daftar task, disimpan dengan **Save settings**. Hak akses tampil di sana sebagai info. Sidebar bawah hanya nama dan Sign out.
- Orang di tim dipisah dari akun login: task dan kapasitas menunjuk ke `team_members`, dan akun disambungkan lewat Link email. Tanpa ini anggota hasil import tidak bisa mewarisi task lamanya.
- Kolom wajib yang kosong di data lama diimport apa adanya dan tampil sebagai "No ...", bukan diisi tebakan. Kewajiban berlaku saat task disimpan dari website.
- Sel yang berisi beberapa nomor ticket tetap satu task di ticket pertama, nomor lain masuk catatan. Dipilih supaya jumlah task dan jam sama persis dengan spreadsheet.
- Nama sprint mingguan Automation diambil dari spreadsheet (Auto-Sprint1, Auto-Sprint2), bukan melanjutkan nomor menjadi Sprint8 dan Sprint9 (keputusan pemilik, 21 Desember 2026, menggantikan keputusan sebelumnya). Peralihan manual setelah import tidak diperlukan lagi.
- Import: baris tanpa nama anggota tidak dimasukkan, baris yang tampak dobel tetap dimasukkan, dan tanggal di luar sprint yang masih masuk akal dibiarkan (disetujui pemilik, 21 Desember 2026).
- Prioritas yang kosong di data lama tetap kosong (tampil "–"), bukan diisi Medium (disetujui pemilik, 21 Desember 2026).
- Import dijalankan sebagai satu file SQL, bukan lewat API, supaya tidak bisa berhenti di tengah dan tidak memerlukan kunci rahasia produksi. Pembuktian ada di dalam file itu.
- Website tidak mengirim email di MVP, jadi tidak perlu SMTP: konfirmasi email dimatikan, undangan diterima lewat link berkode yang disalin admin, dan lupa password ditangani pengelola website. (Jawaban f, menggantikan rencana sebelumnya: login lewat link dan kode 6 angka.)
- Pendaftaran tidak dibatasi ke domain email tertentu. (Jawaban e.)
- Pemilik repo memberi kendali penuh atas repo kepada pemilik dokumen ini, jadi `PRD.md` dan `preview/` boleh masuk repo. (Jawaban g.)
- `preview/data.js` dan file spreadsheet tetap tidak masuk repo (`.gitignore`), karena berisi data asli tim.
- Nama orang, nama project, awalan dan nomor ticket, dan judul ticket yang asli tidak ditulis di dokumen maupun kode. Contoh di dokumen ini memakai nilai karangan ("Dina", "Billing Portal", "BILL-2145"). Preview membaca daftar project dan awalan ticket dari `preview/data.js`, dan skrip import nanti membaca nama-nama asli (termasuk pasangan nama project yang digabung) dari konfigurasi lokal yang tidak masuk repo. Nama tim "Portament" dan nama project bawaan (General, Automation Test, OffDay) tetap ditulis.
- Warna: merah, biru, hitam (sidebar hitam, biru untuk identitas, merah untuk aksi utama). Huruf: Atkinson Hyperlegible Next, open source (SIL OFL), dipilih karena mudah dibaca. Tidak ada logo, hanya tulisan "QA". (Keputusan pemilik, detail di `DESIGN.md`.)
- Kode undangan disimpan apa adanya di kolom `code` dan hanya terbaca admin tim lewat RLS, bukan sebagai hash. Bagian 6.10 menampilkan kode dan **Copy invite link** di setiap undangan yang menunggu, dan itu tidak mungkin kalau yang disimpan hash. Alternatifnya hash, dengan link yang hanya tampil sekali saat undangan dibuat dan admin membuat link baru kalau hilang.
- `view_invite` boleh dipanggil sebelum login, supaya halaman Sign in bisa menyebut tim dan email undangan. Batas 10 kode salah per jam berlaku per akun yang sudah login; sebelum login pengamannya panjang kode (12 karakter acak). Alternatifnya mewajibkan login dulu sebelum undangan terlihat.
- Project OffDay dikenali dari namanya, jadi namanya dikunci: database menolak mengganti nama OffDay, dan menolak project lain memakai nama itu lewat penggantian nama (huruf besar kecil tidak dibedakan). Aturan tanpa ticket dan tanpa jam tidak bisa dimatikan dengan mengganti nama.
- Nomor ticket unik per tim tanpa membedakan huruf besar kecil, jadi `BILL-2145` dan `bill-2145` dianggap satu ticket.
- Hak mengubah ticket (judul dan link) tetap ada pada pembuat ticket dan orang yang punya task di ticket itu, juga setelah hak Member-nya dicabut dan ia tinggal Admin (keputusan pemilik). Task lamanya sendiri tetap tidak bisa ia ubah.
- Link undangan berbentuk `<alamat website>/join/<kode>`.
- Orang yang dikeluarkan lalu diundang lagi mendapat baris lamanya kembali (bersama task-nya) dengan hak akses dari undangan baru dan namanya yang lama (nama di undangan diabaikan), bukan baris baru, supaya riwayat sprint lama tetap satu orang.
- Mengeluarkan anggota membatalkan undangan Link email miliknya, supaya link lama tidak bisa dipakai menyambungkan akun ke anggota yang sudah keluar.
- OffDay tidak bisa dihapus dan harus tetap berlaku untuk QA dan Automation, karena aturan off day dan pilihan project di kedua jenis pekerjaan bergantung padanya.
- Jenis pekerjaan yang masih dipakai task tidak bisa dicabut dari project, supaya task lama tidak berada di project yang tidak lagi mengizinkannya.
- Jumlah task untuk halaman Team dan Sprints dihitung oleh fungsi database `team_work_counts`, karena API hanya mengembalikan paling banyak 1000 baris, jadi jumlah tidak bisa dihitung dengan mengambil semua task. Hasilnya, satu baris per orang, sprint, project, dan jenis, tetap dibaca per halaman 1000 baris, supaya tim dengan riwayat panjang tidak kehilangan jumlah.
- Menutup sprint yang sedang aktif tidak mengubah statusnya: sprint itu tetap aktif dan jadi bawaan sampai admin mengaktifkan sprint lain.
- Untuk tim baru tanpa sprint, sprint pertama dengan panjang dalam minggu mulai di hari Senin pekan ini bila hari ini hari kerja, dan di hari Senin berikutnya bila hari ini Sabtu atau Minggu.
- Task dan ticket baru disimpan lewat satu fungsi `save_task`, supaya ticket tidak tertinggal tanpa task kalau penyimpanan task ditolak, dan dua orang yang menambah ticket yang sama bersamaan tetap mendapat satu ticket.
- Filter di QA tasks dan Automation tetap terpasang saat sprint diganti, karena filter disimpan per tim dan jenis selama sesi; Clear filters mengosongkannya. Member atau Project yang dipilih tetap ada di pilihannya walaupun tidak punya task di sprint baru, dengan namanya (atau "Unknown person" dan "Unknown project" kalau namanya tidak dikenal), supaya filter yang masih berlaku selalu terlihat. Kalau More filters sedang dipakai, panelnya terbuka saat halaman dibuka lagi.
- Kalau sprint ditutup saat seseorang masih punya perubahan di baris, Save ditolak dengan pesan "You can only edit your own tasks in open sprints.", daftar dan sprint dimuat ulang, dan baris itu menjadi read only, jadi perubahannya tidak lagi ditawarkan untuk disimpan. Baris pendek di blok yang tertutup juga menampilkan status yang tersimpan, bukan perubahan itu.
- Task yang disimpan dari form ke sprint lain di jenis yang sama membuka sprint itu; kalau masih ada perubahan di baris, halaman bertanya "Discard unsaved changes?" dulu.
- Di halaman ticket, **Add new task** hanya muncul untuk Member kalau sprint yang sedang dipilih untuk jenis task terbaru ticket itu masih terbuka. Form terisi ticket, judul, link, project, dan prioritas dari task terbaru, sprint itu, dan status To Do. Nomor ticket yang tidak ada di tim, atau ticket yang tidak punya task lagi, menampilkan "Ticket <nomor> is not in this team" dengan link Back to QA tasks. Back mengembalikan posisi scroll setelah daftar selesai dimuat, bukan sebelumnya.
- `save_task` menulis judul dan link ticket persis seperti yang dikirim (mengosongkan judul adalah perubahan yang sah), jadi penjagaannya ada di form: form tidak mengirim judul dan link kosong untuk ticket yang belum selesai dibaca, dan menolak menyimpan kalau ticket tidak bisa dibaca.
- Copy as Prod task menyalin task yang tersimpan, bukan isi form yang belum disimpan, dan bertanya dulu sebelum perubahan di form dibuang, supaya task Prod tidak berisi nilai yang tidak pernah disimpan dan ketikan tidak hilang tanpa peringatan.
- Task yang sudah tersimpan tetap di ticketnya: form menampilkan ticket sebagai read-only, dan `save_task` menolak penggantian ticket ("A saved task keeps its ticket."). Untuk memakai ticket lain, task dihapus lalu dibuat baru. Dipilih supaya riwayat ticket tidak berubah diam-diam. Task import tanpa ticket mendapat ticket saat pemiliknya menyimpannya lewat Edit.
- Jam yang dikosongkan (estimasi di form, aktual di form dan di baris) disimpan sebagai tidak ada nilai (`null`), bukan 0, supaya "belum diisi" tetap beda dari "0 jam" dan filter "Done without actual hours" tetap benar. Nilai negatif atau bukan angka ditolak dengan nama field-nya dan tidak dikirim.
- Form menolak task import yang environment, status, atau prioritasnya kosong dengan "Choose an environment.", "Choose a status.", dan "Choose a priority." (setelah "Choose a project."), bukan mengisinya dengan tebakan Dev, To Do, atau Medium, sesuai aturan kolom wajib di bagian 5.
- Halaman ticket yang tidak ditemukan menulis "It may belong to another team, or it was typed wrong." Kalimat di preview berbeda dengan sengaja, karena preview menyebut data contohnya sendiri yang hanya memuat sebagian sprint.
- Di tabel History halaman ticket, Priority yang kosong ditulis "–", sama seperti jam yang kosong.
- Pilihan sprint di panel Dashboard sama dengan pilihan sprint per jenis di QA tasks, Automation, dan My work. Memilih sprint di Dashboard juga memilihnya di halaman jenis itu selama sesi, supaya Open list membuka sprint yang sama dengan yang baru dilihat.
- Needs attention mencakup bulan kapasitas sprint QA task yang dipilih: sprint QA task dan sprint Automation yang dipilih, ditambah semua sprint Automation di bulan itu. Kalau tim belum punya sprint QA task, Needs attention hanya mencakup sprint Automation yang dipilih.
- Task Done tanpa jam aktual di Dashboard dihitung per jenis, dengan satu link per jenis yang membuka halamannya dengan filter "Done without actual hours" terpasang. Preview lama hanya punya satu link ke QA tasks walaupun angkanya mencakup kedua jenis. Angka tiap jenis hanya menghitung sprint jenis itu yang dipilih di Dashboard, bukan seluruh cakupan Needs attention, supaya angka di link sama dengan jumlah baris yang dibuka link itu. Needs attention sendiri tetap mencakup satu bulan.
- Pilihan bulan di Capacity berisi bulan yang punya sprint (menurut bulan kapasitasnya) ditambah bulan ini, terbaru di atas. Default bulan ini, dan pilihannya diingat per tim selama sesi.
- Tabel Capacity berisi orang yang punya baris kapasitas di bulan itu, aktif atau tidak, dengan namanya. Orang yang punya task di sprint bulan itu tapi belum punya baris disebut di bawah tabel, bukan ditampilkan sebagai baris kosong.
- Kolom QA tasks done dan Automation done di Capacity dihitung per jenis dari semua task orang itu di sprint jenis itu yang masuk bulan itu, tanpa OffDay. Orang yang tidak punya task jenis itu mendapat "0 / 0" (preview dulu menulis "–").
- "x of y people" di baris Team: y adalah semua orang yang punya baris kapasitas di bulan itu atau punya task (bukan OffDay) di sprint bulan itu, x adalah yang punya baris. Hanya tampil kalau x kurang dari y.
- "Hari ini" dan "bulan ini" (garis waktu sprint di Dashboard, default bulan di Capacity) memakai tanggal lokal browser, sama seperti bagian lain website.
