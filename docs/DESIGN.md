# DESIGN: QA Task Manager

Arah tampilan untuk preview dan aplikasi. Warna (merah, biru, hitam), huruf yang mudah dibaca dan open source, dan tanpa logo adalah keputusan pemilik (2026-12-14). Tata letak dan alur mengikuti masukan UX pemilik di revisi 4.

Dial: ENERGY 1 / RHYTHM 2 / MOTION 2 (hanya transisi respons aksi, lihat Gerak)

## Subjek

Alat kerja harian tim QA: mencatat ticket yang dites per sprint, memindahkan pekerjaan dari Created ke Dev ke Prod, dan melihat apakah sprint masih sesuai kapasitas. Dibuka berkali-kali sehari, jadi yang penting adalah cepat dibaca dan padat, bukan dekoratif.

## Warna

| Nama | Light | Dark | Peran |
|---|---|---|---|
| Ink | #15181e | #e9ecf1 | Teks utama |
| Paper | #f3f4f6 | #0e1015 | Latar halaman, abu-abu dingin (bukan krem) |
| Surface | #ffffff | #171a21 | Panel dan tabel |
| Line | #d5d9e0 | #2c313b | Garis pemisah baris |
| Black (sidebar) | #0f1217 | #07080b | Bingkai: sidebar dan bar atas di HP, hitam di kedua tema |
| Blue | #1a4bd1 | #86a8ff | Identitas: menu aktif, link, kode ticket, fokus, bar progres, tombol sekunder |
| Red | #c8102e | #ff6b6b | Satu-satunya aksen: tombol aksi utama per layar (Add new task, Save changes) |
| Changed | #eaf0fe | #1d2740 | Latar baris yang diubah tapi belum disimpan (biru muda, supaya tidak terbaca sebagai error) |

Di dalam sidebar hitam, biru memakai versi terang (#9bb8ff) supaya kontrasnya cukup.

Merah dipakai untuk aksi utama, dan keluarga merah yang sama dipakai untuk Blocked dan aksi hapus, karena ketiganya meminta perhatian. Supaya tidak tertukar: aksi hapus selalu menyebut aksinya ("Delete task"), muncul di dialog konfirmasi, dan tombol hapus di luar dialog berupa tombol bergaris tepi dengan teks merah, bukan tombol merah penuh. Blocked selalu bersama bentuk belah ketupat dan teksnya.

Warna status (Done, In Progress, Blocked, To Do, Pending) adalah sinyal, bukan palet. Selalu dipasangkan dengan teks dan bentuk penanda. Kontras terendah semua teks yang dicek: 4,81:1.

## Tipografi

- **Atkinson Hyperlegible Next** (Braille Institute, SIL OFL 1.1, variable 200 sampai 800, subset latin 34 KB), **di-host sendiri** di `preview/fonts/` bersama `OFL.txt`, dipreload, `font-display: swap`, fallback system-ui. Dipilih karena dirancang untuk keterbacaan: huruf dan angka yang mirip (1 l I, 0 O) dibuat jelas berbeda, penting untuk kode ticket seperti BILL-2145 dan AUTO-100. Punya tabular figures. Pengganti Plus Jakarta Sans atas permintaan pemilik ("lebih enak dibaca dan open source").
- Skala: 13 / 14 / 15 (dasar) / 18 / 22 / 28 / 40.
- Angka memakai tabular figures supaya kolom jam rata.
- Kode ticket ditulis semibold dengan font yang sama, bukan monospace.
- Tidak ada label huruf kapital semua.

## Layout

- Sidebar kiri 240px: baris tim ("QA Portament" di kiri, tombol kecil Switch di kanan, garis di bawahnya), menu kerja dengan angka "N open", garis pemisah, menu perencanaan (Capacity, Export, Sprints, Team, Settings), lalu satu baris di bawah: inisial, nama, dan tombol Sign out. Tema dan hak akses ada di Settings, bukan di sidebar. Di bawah 900px, sidebar menjadi panel geser.
- Kepala halaman adalah **pita Surface** selebar area konten (putih di tema terang) dengan garis bawah: breadcrumb kecil, judul, deskripsi. Kepala halaman hanya berisi informasi (dan Back di halaman ticket), tanpa kontrol. Pilihan sprint (di Capacity: pilihan bulan) dan tombol utama ada di **bar kerja** tepat di atas isi: dropdown di kiri (tebal, tanpa label terlihat, berisi nama dan tanggal saja: "Sprint7 (1 Dec to 31 Dec)"; di My work didahului tombol segmen jenis kerja), tombol utama di kanan. Di Dashboard dropdown sprint ada di kepala tiap panel jenis kerja. Di halaman ticket Add new task ada di samping judul History. Di HP isi bar kerja bertumpuk penuh lebar. Ruang scrollbar selalu disediakan (`scrollbar-gutter: stable`) supaya halaman pendek dan panjang tidak bergeser. Pita ini menjadi pasangan sidebar hitam di tema terang, supaya halaman punya bingkai atas dan tidak terasa kosong; di tema gelap warnanya sedikit lebih terang dari latar. Di desktop pita menempel saat scroll dan mendapat bayangan tipis hanya saat konten lewat di bawahnya. Judul kolom daftar menempel tepat di bawahnya. Di bawah 900px kepala halaman ikut scroll dan yang menempel adalah bar atas, supaya layar HP tidak habis untuk header.
- Export dan Settings memakai pola yang sama: **satu panel** dengan baris-baris dipisah garis, label di kolom kiri (180 sampai 200px) dan pilihan di kanan. Pilihan ganda (sprint, bulan, orang, jenis, status, environment, prioritas) memakai dropdown multi-select: tombol seperti select yang menyebut pilihannya, membuka panel dengan Select all / Clear dan daftar centang (tinggi baris 44px, maksimal 300px lalu scroll). Panel ini satu-satunya tempat bayangan di halaman Export, karena ia memang melayang di atas isi. Bagian bawah panel adalah bar yang menempel dengan jumlah baris yang akan diunduh (Export) atau tombol Save settings. Di HP label naik ke atas pilihannya.
- Konten rata kiri, lebar maksimal 1180px.
- Daftar task berbentuk **blok per ticket**: kepala blok (ticket, judul, project, link) lalu baris per orang dan environment dalam grid kolom tetap, dengan satu judul kolom di atas daftar. Di bawah 1100px baris membungkus jadi dua baris dengan label kecil per sel. Blok bisa dibuka-tutup lewat tombol panah 28px (area sentuh 44px); blok tertutup menyisakan satu baris pendek per task di grid kolom yang sama (owner, environment, status), jadi judul kolom di atas daftar selalu tampil dan selalu cocok. Di bawah 760px judul ticket turun ke baris sendiri.
- Utilisasi: persen tebal yang berwarna (hijau `--done`, kuning `--progress`, merah `--blocked`), tanpa label kata; arti warna ditulis di bawah tabel dan kata statusnya ada untuk pembaca layar.
- Halaman ticket: tombol Back (dengan chevron) di depan breadcrumb. Judul = nomor ticket (biru, sama seperti di daftar) dan judul ticket; fakta ticket (People, Project, Type, Hours, Links) sebagai baris label kecil di bawah judul, masih di pita kepala. History memakai tabel biasa, bukan linimasa, supaya kolomnya lurus dan bisa dibandingkan baris demi baris.
- Halaman Sprints dibagi dua bagian dengan judul kecil (QA task sprints, Automation sprints). Tiap bagian: satu baris pengaturan Sprint length (isian angka 84px, select satuan, dan tombol sekunder Save length, dengan pratinjau sprint berikutnya di bawahnya) lalu tombol biru New ... sprint, lalu tabel. Tombol merah tidak dipakai di halaman ini karena ada dua aksi setara.
- Tabel biasa dipakai untuk Capacity, Sprints, Team, dan History di halaman ticket. Di layar 820px ke bawah tabel bertumpuk jadi kartu per baris, supaya tabel lebar tidak bergeser ke samping di tablet tegak (768px). Isi sel yang terdiri dari beberapa bagian (nama dan tag You, email dan keterangannya) dibungkus jadi satu supaya tetap berdampingan di kartu.
- Perubahan yang belum disimpan: baris diberi latar biru muda (`--changed`) dan tombol Edit di baris itu berganti jadi **Save** (tombol kecil biru) dan **Undo** (tombol tenang), tepat di sebelah isian yang diubah. Mulai dua perubahan, sisi kanan bar kerja menukar Add new task dengan "N unsaved changes", Discard all, dan **Save all** (satu-satunya tombol merah di layar). Pesan error simpan muncul tepat di bawah bar kerja. Tidak ada bar yang melayang di bawah layar, jadi toast tidak bertabrakan dengan apa pun. Edit kapasitas memakai pola yang sama: "Editing your row", Discard, Save capacity di bar kerja.
- Form task: dialog lebar 760px, grid 4 kolom (2 kolom di layar sempit), field yang jarang dipakai dilipat di "Links, notes and sprint". Pilihan jenis memakai tombol segmen dari radio asli, bukan radio yang direntang.
- Konfirmasi memakai dialog aplikasi 460px dengan tombol yang menyebut aksinya; aksi hapus memakai tombol merah penuh.

## Hal yang membuat tampilan ini khas

1. **Garis waktu sprint** di setiap panel jenis kerja di dashboard: kesimpulannya ("On track", "Behind") jadi judul, lalu dua bar yang membandingkan hari kerja yang sudah lewat dengan task yang sudah Done, masing-masing dengan angkanya (10 / 23, 47 / 54). QA tasks dan Automation punya garis waktu sendiri karena panjang sprintnya beda. Tidak ada angka besar terpisah, supaya fakta yang sama tidak tampil dua kali.
2. **Jalur environment** (Created ke Dev ke Prod) berupa tiga ruas kecil yang terisi sampai environment baris itu. Muncul di tabel dan riwayat ticket, supaya posisi sebuah ticket terbaca sekilas.
3. Link ditampilkan dengan nama layanannya (Notion, Google Sheets, Google Docs), bukan URL penuh.

## Logo

Tidak ada logo (keputusan pemilik). Penandanya hanya huruf **QA** dalam biru tebal, diikuti nama: "QA Task Manager" di halaman sign in, "QA Portament" di sidebar. Tidak ada kotak atau simbol.

## Gerak

MOTION 2, terbatas pada transisi yang menjawab aksi pengguna, masing-masing maksimal 200 ms: drawer bergeser (0,2 detik, menunjukkan dari mana panel datang), toast memudar (0,2 detik, supaya pesan tidak muncul mendadak), panah buka-tutup berputar (0,15 detik, menunjukkan arah buka). Kerangka loading berdenyut hanya selama data dimuat, karena menandai status memuat yang nyata. Tidak ada animasi saat halaman dibuka, tidak ada scroll reveal. Semuanya dimatikan kalau `prefers-reduced-motion` aktif. (Sebelumnya tertulis MOTION 1, yang berarti hanya hover; itu tidak cocok dengan transisi di atas.)
