# Database dan RLS Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Skema Supabase untuk QA Task Manager (tabel, constraint, RLS, fungsi RPC) yang berjalan di Supabase lokal, dengan tes untuk setiap policy lewat API.

**Architecture:** Semua aturan akses hidup di Postgres: RLS per tabel, empat fungsi bantu yang membaca `team_members`, dan fungsi RPC untuk aksi yang butuh satu transaksi (buat tim, undangan, sprint aktif, Save all). Tes memakai `supabase-js` terhadap Supabase lokal dengan akun sungguhan, jadi yang dites adalah API yang sama dengan yang nanti dipakai website. Belum ada tampilan di rencana ini.

**Tech Stack:** Supabase CLI (lokal, lewat Docker), Postgres, `@supabase/supabase-js`, Vitest, TypeScript, npm.

**Spec:** `PRD.md` bagian 4, 5, 8 (hanya pengecualian untuk import), 9 (login) dan 10. Ini rencana 1 dari 7; aplikasi React, import spreadsheet dan rilis punya rencana sendiri.

## Keputusan yang perlu dikonfirmasi pemilik

PRD tidak konsisten atau diam di tiga tempat. Rencana ini memakai pilihan di kolom kedua; kalau pemilik memilih lain, yang berubah hanya task yang disebut.

| Soal | Dipakai di rencana ini | Alternatif | Task |
|---|---|---|---|
| Bagian 5 menyebut kode undangan disimpan sebagai hash, tapi bagian 6.10 menampilkan kode dan Copy invite link di setiap undangan yang menunggu. Dua-duanya tidak bisa sekaligus | Kode disimpan apa adanya di kolom `code`, hanya terbaca admin tim lewat RLS | Simpan hash; link hanya tampil sekali saat undangan dibuat, dan admin membuat link baru kalau hilang | 3 |
| Bagian 5 memberi satu `ticket_prefix` per project, tapi data tim punya project dengan dua awalan | `ticket_prefixes text[]` | Tetap satu awalan; awalan kedua tidak dikenali | 4 |
| Bagian 6 meminta halaman Sign in menyebut tim dan email undangan sebelum login, tapi bagian 10 membatasi percobaan kode "per akun" | `view_invite` boleh dipanggil tanpa login. Batas 10 kode salah per jam berlaku untuk akun yang sudah login; sebelum login pengamannya panjang kode (12 karakter acak) | Wajib login dulu sebelum undangan terlihat | 3 |

## Global Constraints

- Repo ini publik. Tes, contoh dan pesan commit memakai nilai karangan dan alamat `@example.com`. Tidak ada nama orang, nama project, nomor ticket atau link asli.
- Sebelum setiap commit jalankan `git status` dan pastikan `preview/data.js`, `*.xlsx` dan `*.xls` tidak ikut.
- Rahasia tidak masuk repo. Tes membaca URL dan kunci dari `npx supabase status` saat berjalan dan tidak menulisnya ke file. `.env.example` hanya berisi nama variabel.
- `preview/` tidak disentuh dan tetap tanpa dependensi.
- `PRD.md` adalah sumber kebenaran. Perilaku yang berbeda dari PRD dicatat di PRD bagian 13 dalam commit yang sama.
- Commit: Conventional Commits `type(scope): subject`, satu perubahan logis per commit, tanpa force-push.
- Dokumen proyek berbahasa Indonesia, tanpa em dash, tanpa hard wrap. Kode, identifier, pesan error dan pesan commit berbahasa Inggris.
- Setiap tabel di `public`: RLS aktif, semua hak dicabut dari `anon` dan `authenticated` lalu diberikan lagi secara eksplisit. Tidak ada tabel yang memberi hak UPDATE atas `id` atau `team_id`.
- Setiap fungsi: `set search_path = ''`, nama objek ditulis lengkap dengan skema, `execute` dicabut dari `public` lalu diberikan ke `authenticated` (dan ke `anon` hanya kalau disebut). `security definer` hanya di fungsi yang disebut begitu.
- Penolakan memakai dua SQLSTATE: `42501` untuk soal hak akses, `23514` untuk aturan data. Pelanggaran unik dan foreign key memakai kode bawaan Postgres (`23505`, `23503`).
- Aturan yang PRD kecualikan untuk skrip import ("baris import boleh kosong") hanya ditegakkan kalau `auth.uid()` tidak null.
- Nama file migrasi: `supabase/migrations/<14 angka>_<nama>.sql`. Migrasi yang sudah di-commit tidak diedit; perubahan ditulis sebagai migrasi baru.

## Review Focus

- Email undangan diketik dengan huruf besar, akun terdaftar dengan huruf kecil: orangnya tetap bisa Join. Tes di Task 3.
- Anggota dikeluarkan saat sesinya masih hidup: semua baca dan tulis berikutnya ditolak. Tes di Task 2 dan Task 5.
- Task dikirim dengan `sprint_id`, `ticket_id` atau `project_id` milik tim lain: ditolak, walau pengirimnya anggota sah di timnya. Tes di Task 5.
- Project yang sudah dinonaktifkan dipilih untuk task baru: ditolak, tapi task lama yang memakainya tetap bisa diubah. Tes di Task 5.
- Pemanggil yang belum login: tidak membaca satu baris pun dari tabel mana pun dan tidak bisa membuat tim. Tes di Task 7.

---

### Task 1: Supabase lokal dan kerangka tes

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.env.example`
- Create: `supabase/config.toml` (hasil `npx supabase init`, lalu diubah)
- Create: `tests/db/global-setup.ts`, `tests/db/helpers.ts`
- Test: `tests/db/auth.test.ts`
- Modify: `.gitignore`, `AGENTS.md`

**Interfaces:**
- Produces, di `tests/db/helpers.ts`:
  - `type TestUser = { id: string; email: string; client: SupabaseClient }`
  - `const service: SupabaseClient` (kunci service role; hanya untuk menyiapkan dan memeriksa data)
  - `anonClient(): SupabaseClient` (klien baru tanpa sesi, `persistSession: false`)
  - `uniqueEmail(label: string): string` menghasilkan `<label>-<8 karakter acak>@example.com`
  - `newUser(label: string, opts?: { email?: string; name?: string | null }): Promise<TestUser>` membuat akun lewat `service.auth.admin.createUser` (password `password-123`, `user_metadata.name` = `opts.name` atau `label`; `null` berarti tanpa nama), lalu login di klien baru
  - `rows(query): Promise<any[]>` menunggu query, memastikan `error` null, mengembalikan `data ?? []`
  - `code(query): Promise<string | null>` menunggu query, mengembalikan `error?.code ?? null`
- Produces, skrip npm: `db:start` (`supabase start`), `db:stop` (`supabase stop`), `db:reset` (`supabase db reset`), `test` (`vitest run`).

Konvensi tes untuk semua task: baca yang ditolak RLS menghasilkan `[]` tanpa error; insert yang ditolak menghasilkan error `42501`; update dan delete yang ditolak RLS tidak mengubah apa pun dan menghasilkan `[]` kalau query diakhiri `.select()`.

- [ ] **Step 1: Pasang alat**

Tulis `package.json` dengan `"name": "qa-task-manager"`, `"private": true`, `"type": "module"` dan keempat skrip di atas. Jangan pakai `npm init -y`: nama folder repo ini mengandung spasi dan bukan nama paket yang sah.

Run: `npm install -D supabase vitest typescript @supabase/supabase-js @types/node && npx supabase init` Tambahkan `supabase/.temp/` dan `supabase/.branches/` ke `.gitignore`.

- [ ] **Step 2: Tulis `tests/db/global-setup.ts` dan `tests/db/helpers.ts`**

`global-setup.ts` menjalankan `npx supabase status -o env`, lalu mengisi `process.env.SUPABASE_URL`, `SUPABASE_ANON_KEY` dan `SUPABASE_SERVICE_KEY`. Nama variabel dibaca dari keluaran perintah itu (CLI lama: `API_URL`, `ANON_KEY`, `SERVICE_ROLE_KEY`; CLI baru bisa memakai `PUBLISHABLE_KEY` dan `SECRET_KEY`). Kalau perintahnya gagal, lempar error "Local Supabase is not running. Run npm run db:start." `vitest.config.ts` menunjuk ke file ini lewat `globalSetup` dan memakai `testTimeout: 20000`. `.env.example` berisi tiga nama variabel itu tanpa nilai.

- [ ] **Step 3: Tulis tes yang gagal**

```ts
// tests/db/auth.test.ts
import { expect, test } from "vitest";
import { anonClient, uniqueEmail } from "./helpers";

test("sign up gives a session at once, without email confirmation", async () => {
  const { data, error } = await anonClient().auth.signUp({ email: uniqueEmail("signup"), password: "password-123" });
  expect(error).toBeNull();
  expect(data.session).not.toBeNull();
});

test("a password shorter than 8 characters is rejected", async () => {
  const { error } = await anonClient().auth.signUp({ email: uniqueEmail("short"), password: "1234567" });
  expect(error).not.toBeNull();
});
```

- [ ] **Step 4: Jalankan dan lihat gagal**

Run: `npm run db:start && npm test`
Expected: tes kedua FAIL, karena panjang minimal password bawaan adalah 6.

- [ ] **Step 5: Atur `supabase/config.toml`**

Di `[auth]`: `enable_signup = true`, `minimum_password_length = 8`. Di `[auth.email]`: `enable_signup = true`, `enable_confirmations = false`. Di `[auth.rate_limit]`: naikkan batas sign in dan sign up (kunci `sign_in_sign_ups`; cek namanya di file hasil `supabase init`) ke `10000`, dengan komentar bahwa nilai ini hanya untuk tes lokal dan produksi memakai batas bawaan (PRD bagian 9).

- [ ] **Step 6: Jalankan ulang**

Run: `npm run db:stop && npm run db:start && npm test`
Expected: 2 passed.

- [ ] **Step 7: Catat perintah di `AGENTS.md`, lalu commit**

Di `AGENTS.md`: tambahkan baris `supabase/`, `tests/db/` dan `docs/superpowers/plans/` ke tabel Layout, dan bagian baru "Commands" berisi `npm install`, `npm run db:start`, `npm run db:reset`, `npm test`, `npm run db:stop`, dengan catatan bahwa tes butuh Docker dan Supabase lokal yang sedang jalan.

```bash
git status
git add package.json package-lock.json tsconfig.json vitest.config.ts .env.example .gitignore supabase/config.toml tests/db AGENTS.md
git commit -m "chore(db): add local Supabase and test harness"
```

---

### Task 2: Akun, tim dan anggota

**Files:**
- Create: `supabase/migrations/20261215000100_identity.sql`
- Modify: `tests/db/helpers.ts`
- Test: `tests/db/identity.test.ts`

**Interfaces:**
- Consumes: `service`, `newUser`, `anonClient`, `rows`, `code` dari Task 1.
- Produces, SQL:
  - Tabel `profiles`, `teams`, `team_members` dengan kolom di PRD bagian 5. Tambahan: `teams.name` tidak boleh kosong; `team_members` unik pada `(team_id, profile_id)`; `profiles.email` disimpan huruf kecil.
  - `is_team_member(p_team uuid) returns boolean`, `is_team_admin(p_team uuid) returns boolean`, `can_log_work(p_team uuid) returns boolean`, `my_member_id(p_team uuid) returns uuid`. Semuanya `stable security definer` dan membaca baris `team_members` dengan `profile_id = auth.uid()` dan `active`.
  - `create_team(p_name text) returns uuid` (`security definer`): menolak dengan `42501` kalau `auth.uid()` null; membuat tim dan baris anggota pembuatnya (`is_admin` dan `is_member` true, `name` = `display_name`-nya) dalam satu transaksi.
- Produces, TypeScript:
  - `seedTeam(owner: TestUser, name?: string): Promise<string>` memanggil `create_team` sebagai `owner`
  - `seedMember(teamId: string, o: { user?: TestUser; name: string; admin?: boolean; member?: boolean; active?: boolean }): Promise<string>` menyisipkan baris `team_members` lewat `service` (tanpa `user` berarti anggota tanpa akun) dan mengembalikan id-nya

Aturan yang harus dipenuhi migrasi:

| Tabel | Baca | Tulis lewat API |
|---|---|---|
| `profiles` | Diri sendiri dan orang yang satu tim (lewat fungsi `security definer`, supaya policy tidak memanggil dirinya sendiri) | UPDATE hanya baris sendiri dan hanya kolom `display_name`. Baris dibuat oleh trigger pada `auth.users`: `display_name` dari `raw_user_meta_data->>'name'`, atau bagian depan email kalau kosong |
| `teams` | `is_team_member(id)` | UPDATE kolom `name` kalau `is_team_admin(id)`. Tidak ada INSERT langsung; tim dibuat lewat `create_team` |
| `team_members` | `is_team_member(team_id)` | UPDATE kolom `name`, `is_admin`, `is_member`, `active` kalau `is_team_admin(team_id)`. Tidak ada INSERT atau DELETE langsung, dan `profile_id` tidak bisa ditulis: anggota baru masuk lewat undangan (Task 3), dan mengeluarkan orang berarti `active = false` supaya task lamanya tetap ada |

Trigger pada `team_members`: `is_admin or is_member` harus benar (`23514`); perubahan yang membuat tim tidak punya admin aktif ditolak (`23514`, pesan "A team needs at least one admin.").

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tests/db/identity.test.ts
import { beforeAll, expect, test } from "vitest";
import { anonClient, code, newUser, rows, seedMember, seedTeam, service, type TestUser } from "./helpers";

let a: TestUser, b: TestUser, c: TestUser, team: string, mA: string, mB: string;
beforeAll(async () => {
  a = await newUser("dina"); b = await newUser("raka"); c = await newUser("sari");
  team = await seedTeam(a, "Team One");
  mB = await seedMember(team, { user: b, name: "raka" });
  mA = (await rows(service.from("team_members").select("id").eq("team_id", team).eq("profile_id", a.id)))[0].id;
  await seedTeam(c, "Team Two");
});

test("a new account gets a profile named from the sign-up name, or from the email", async () => {
  expect((await rows(a.client.from("profiles").select("display_name").eq("id", a.id)))[0].display_name).toBe("dina");
  const u = await newUser("noname", { name: null });
  expect((await rows(u.client.from("profiles").select("display_name").eq("id", u.id)))[0].display_name).toBe(u.email.split("@")[0]);
});

test("create_team makes the caller admin and member", async () => {
  expect(await rows(service.from("team_members").select("profile_id,name,is_admin,is_member,active").eq("id", mA)))
    .toEqual([{ profile_id: a.id, name: "dina", is_admin: true, is_member: true, active: true }]);
});

test("create_team needs a signed-in caller", async () => {
  expect(await code(anonClient().rpc("create_team", { p_name: "Nobody" }))).toBe("42501");
});

test("a team, its people and their profiles are visible to members only", async () => {
  expect(await rows(b.client.from("teams").select("name").eq("id", team))).toEqual([{ name: "Team One" }]);
  expect((await rows(b.client.from("team_members").select("id").eq("team_id", team))).length).toBe(2);
  expect((await rows(b.client.from("profiles").select("id").eq("id", a.id))).length).toBe(1);
  expect(await rows(c.client.from("teams").select("id").eq("id", team))).toEqual([]);
  expect(await rows(c.client.from("team_members").select("id").eq("team_id", team))).toEqual([]);
  expect(await rows(c.client.from("profiles").select("id").eq("id", a.id))).toEqual([]);
});

test("only the owner changes a profile, and only the name", async () => {
  expect(await rows(b.client.from("profiles").update({ display_name: "x" }).eq("id", a.id).select())).toEqual([]);
  expect((await rows(a.client.from("profiles").update({ display_name: "Dina" }).eq("id", a.id).select())).length).toBe(1);
  expect(await code(a.client.from("profiles").update({ email: "other@example.com" }).eq("id", a.id))).toBe("42501");
});

test("only an admin renames the team or changes access", async () => {
  expect(await rows(b.client.from("teams").update({ name: "x" }).eq("id", team).select())).toEqual([]);
  expect(await rows(b.client.from("team_members").update({ is_admin: true }).eq("id", mB).select())).toEqual([]);
  expect((await rows(a.client.from("teams").update({ name: "Team 1" }).eq("id", team).select())).length).toBe(1);
});

test("access needs at least one of admin and member", async () => {
  expect(await code(a.client.from("team_members").update({ is_admin: false, is_member: false }).eq("id", mB))).toBe("23514");
});

test("the last admin cannot lose admin or be removed, until someone else is admin", async () => {
  expect(await code(a.client.from("team_members").update({ is_admin: false }).eq("id", mA))).toBe("23514");
  expect(await code(a.client.from("team_members").update({ active: false }).eq("id", mA))).toBe("23514");
  await rows(a.client.from("team_members").update({ is_admin: true }).eq("id", mB).select());
  expect((await rows(a.client.from("team_members").update({ is_admin: false }).eq("id", mA).select())).length).toBe(1);
  await rows(b.client.from("team_members").update({ is_admin: true }).eq("id", mA).select());
});

test("members are not inserted, deleted or linked to an account through the API", async () => {
  expect(await code(a.client.from("team_members").insert({ team_id: team, name: "x", profile_id: c.id }))).toBe("42501");
  expect(await code(a.client.from("team_members").update({ profile_id: c.id }).eq("id", mB))).toBe("42501");
  expect(await code(a.client.from("team_members").delete().eq("id", mB))).toBe("42501");
});

test("a removed member loses access while still signed in", async () => {
  const gone = await newUser("bayu"); const mGone = await seedMember(team, { user: gone, name: "bayu" });
  expect((await rows(gone.client.from("teams").select("id").eq("id", team))).length).toBe(1);
  await rows(a.client.from("team_members").update({ active: false }).eq("id", mGone).select());
  expect(await rows(gone.client.from("teams").select("id").eq("id", team))).toEqual([]);
  expect(await rows(gone.client.from("team_members").select("id").eq("team_id", team))).toEqual([]);
});
```

- [ ] **Step 2: Jalankan dan lihat gagal**

Run: `npm test -- tests/db/identity.test.ts`
Expected: FAIL, fungsi `create_team` tidak ditemukan.

- [ ] **Step 3: Tulis `supabase/migrations/20261215000100_identity.sql` dan kedua helper**

Isinya mengikuti blok Interfaces dan tabel aturan di atas.

- [ ] **Step 4: Jalankan ulang**

Run: `npm run db:reset && npm test`
Expected: semua lulus.

- [ ] **Step 5: Commit**

```bash
git status
git add supabase/migrations/20261215000100_identity.sql tests/db
git commit -m "feat(db): add profiles, teams and members with access rules"
```

---

### Task 3: Undangan dan menyambungkan anggota ke akun

**Files:**
- Create: `supabase/migrations/20261215000200_invites.sql`
- Modify: `tests/db/helpers.ts`, `PRD.md` (bagian 5 tabel `team_invites`, bagian 10, bagian 13)
- Test: `tests/db/invites.test.ts`

**Interfaces:**
- Consumes: semua dari Task 2.
- Produces, SQL:
  - Tabel `team_invites`: kolom PRD bagian 5, dengan `code text unique` menggantikan `code_hash`; `email` disimpan huruf kecil; `member_id` unik.
  - Tabel `invite_attempts (profile_id uuid, attempted_at timestamptz)` tanpa hak apa pun untuk `anon` dan `authenticated`.
  - `create_invite(p_team uuid, p_name text, p_email text, p_is_admin boolean default false, p_is_member boolean default true, p_member uuid default null) returns text` (`security definer`). Mengembalikan kode: 12 karakter acak dari huruf besar dan angka.
  - `view_invite(p_code text) returns table (team_id uuid, team_name text, email text, is_admin boolean, is_member boolean)` (`security definer`, boleh dipanggil `anon`).
  - `accept_invite(p_code text) returns text` dan `decline_invite(p_code text) returns text` (`security definer`).
- Produces, TypeScript: `invite(admin: TestUser, teamId: string, o: { name: string; email: string; admin?: boolean; member?: boolean; memberId?: string }): Promise<string>` memanggil `create_invite` dan mengembalikan kodenya.

Perilaku fungsi:

- Ketiga fungsi yang menerima kode menormalkannya dulu: huruf besar, lalu semua yang bukan huruf atau angka dibuang. Jadi `abcd-efgh-ijkl` sama dengan `ABCDEFGHIJKL`.
- `create_invite`: `42501` kalau pemanggil bukan admin tim itu. `23514` kalau email itu sudah milik anggota tim yang punya akun, atau kalau `is_admin` dan `is_member` false keduanya. Email yang sudah diundang ditolak oleh primary key (`23505`). Dengan `p_member`: anggota itu harus di tim yang sama dan belum punya akun (`23514` kalau tidak), hak aksesnya disalin dari baris anggota itu dan dua parameter hak akses diabaikan, dan undangan kedua untuk anggota yang sama ditolak (`23505`).
- `accept_invite` dan `decline_invite` mengembalikan status dan tidak melempar error untuk kode yang salah, supaya catatan percobaan tidak ikut dibatalkan. Status `accept_invite`, diperiksa dalam urutan ini: `too_many_attempts` (akun itu punya 10 baris atau lebih di `invite_attempts` dalam satu jam terakhir), `not_found` (dan satu baris percobaan dicatat), `wrong_email` (email akun tidak sama dengan email undangan, tanpa membedakan huruf besar kecil), `already_member` (akun itu sudah punya baris anggota di tim itu), `member_linked` (undangan menunjuk anggota yang sudah punya akun), lalu `joined`.
- `joined`: tanpa `member_id`, baris anggota baru dibuat dengan nama dan hak akses dari undangan; dengan `member_id`, `profile_id` baris itu diisi. Undangannya dihapus dalam transaksi yang sama.
- `decline_invite`: `too_many_attempts`, `not_found`, `wrong_email`, atau `declined` (undangan dihapus).
- `view_invite`: tanpa baris kalau kodenya tidak cocok atau pemanggilnya sedang terkena batas. Kode yang salah dari pemanggil yang sudah login dicatat sebagai percobaan.
- RLS `team_invites`: SELECT dan DELETE kalau `is_team_admin(team_id)`. Tidak ada INSERT atau UPDATE langsung.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tests/db/invites.test.ts
import { beforeAll, expect, test } from "vitest";
import { anonClient, code, invite, newUser, rows, seedMember, seedTeam, service, type TestUser } from "./helpers";

let a: TestUser, b: TestUser, team: string;
const status = async (u: TestUser, fn: string, c: string) => (await u.client.rpc(fn, { p_code: c })).data;
const members = (t: string) => rows(service.from("team_members").select("id,profile_id,name,is_admin,is_member").eq("team_id", t));
beforeAll(async () => {
  a = await newUser("dina"); b = await newUser("raka");
  team = await seedTeam(a, "Team One");
  await seedMember(team, { user: b, name: "raka" });
});

test("an invited person sees the invite and joins with the invited access", async () => {
  const u = await newUser("sari");
  const c = await invite(a, team, { name: "Sari", email: u.email });
  expect(c).toMatch(/^[A-Z0-9]{12}$/);
  expect(await rows(u.client.rpc("view_invite", { p_code: c })))
    .toEqual([{ team_id: team, team_name: "Team One", email: u.email, is_admin: false, is_member: true }]);
  expect(await status(u, "accept_invite", c)).toBe("joined");
  expect((await rows(u.client.from("teams").select("id").eq("id", team))).length).toBe(1);
  expect((await members(team)).filter((m) => m.profile_id === u.id))
    .toEqual([expect.objectContaining({ name: "Sari", is_admin: false, is_member: true })]);
  expect(await rows(service.from("team_invites").select("email").eq("team_id", team).eq("email", u.email))).toEqual([]);
});

test("the code works with dashes and in lower case", async () => {
  const u = await newUser("bayu"); const c = await invite(a, team, { name: "Bayu", email: u.email });
  expect(await status(u, "accept_invite", c.toLowerCase().replace(/(.{4})(?=.)/g, "$1-"))).toBe("joined");
});

test("the invite email matches without regard to capitals", async () => {
  const u = await newUser("tari"); const c = await invite(a, team, { name: "Tari", email: u.email.toUpperCase() });
  expect(await status(u, "accept_invite", c)).toBe("joined");
});

test("the invite page can name the team before sign-in", async () => {
  const email = `later-${Date.now()}@example.com`; const c = await invite(a, team, { name: "Later", email });
  expect(await rows(anonClient().rpc("view_invite", { p_code: c }))).toEqual([expect.objectContaining({ team_name: "Team One", email })]);
});

test("the invited email without the code sees and joins nothing", async () => {
  const u = await newUser("gita"); await invite(a, team, { name: "Gita", email: u.email });
  expect(await rows(u.client.from("team_invites").select("email"))).toEqual([]);
  expect(await rows(u.client.rpc("view_invite", { p_code: "AAAAAAAAAAAA" }))).toEqual([]);
  expect(await status(u, "accept_invite", "AAAAAAAAAAAA")).toBe("not_found");
  expect((await members(team)).some((m) => m.profile_id === u.id)).toBe(false);
});

test("the right code with another email is refused", async () => {
  const u = await newUser("hadi"); const other = await newUser("indra");
  const c = await invite(a, team, { name: "Hadi", email: u.email });
  expect(await status(other, "accept_invite", c)).toBe("wrong_email");
  expect(await status(other, "decline_invite", c)).toBe("wrong_email");
  expect((await members(team)).some((m) => m.profile_id === other.id)).toBe(false);
});

test("a used, declined or cancelled code no longer works", async () => {
  const u = await newUser("joko"); const c1 = await invite(a, team, { name: "Joko", email: u.email });
  expect(await status(u, "accept_invite", c1)).toBe("joined");
  expect(await status(u, "accept_invite", c1)).toBe("not_found");
  const v = await newUser("kiki"); const c2 = await invite(a, team, { name: "Kiki", email: v.email });
  expect(await status(v, "decline_invite", c2)).toBe("declined");
  expect(await status(v, "accept_invite", c2)).toBe("not_found");
  const w = await newUser("lia"); const c3 = await invite(a, team, { name: "Lia", email: w.email });
  expect((await rows(a.client.from("team_invites").delete().eq("team_id", team).eq("email", w.email).select())).length).toBe(1);
  expect(await status(w, "accept_invite", c3)).toBe("not_found");
});

test("only an admin creates, reads and cancels invites", async () => {
  const email = `m-${Date.now()}@example.com`; const c = await invite(a, team, { name: "M", email });
  expect((await rows(a.client.from("team_invites").select("code").eq("email", email)))[0].code).toBe(c);
  expect(await code(b.client.rpc("create_invite", { p_team: team, p_name: "X", p_email: `x-${Date.now()}@example.com` }))).toBe("42501");
  expect(await rows(b.client.from("team_invites").select("email").eq("team_id", team))).toEqual([]);
  expect(await rows(b.client.from("team_invites").delete().eq("team_id", team).eq("email", email).select())).toEqual([]);
  expect(await code(a.client.from("team_invites").insert({ team_id: team, email: "y@example.com", name: "Y", code: "BBBBBBBBBBBB" }))).toBe("42501");
});

test("one invite per email, and none for someone already in the team", async () => {
  const email = `n-${Date.now()}@example.com`; await invite(a, team, { name: "N", email });
  expect(await code(a.client.rpc("create_invite", { p_team: team, p_name: "N", p_email: email }))).toBe("23505");
  expect(await code(a.client.rpc("create_invite", { p_team: team, p_name: "Raka", p_email: b.email }))).toBe("23514");
});

test("an account that is already in the team cannot take a second place", async () => {
  const u = await newUser("oki"); const c = await invite(a, team, { name: "Oki", email: u.email });
  await seedMember(team, { user: u, name: "oki" });
  expect(await status(u, "accept_invite", c)).toBe("already_member");
});

test("ten wrong codes stop further tries, even with the right code", async () => {
  const u = await newUser("maya"); const c = await invite(a, team, { name: "Maya", email: u.email });
  for (let i = 0; i < 10; i++) expect(await status(u, "accept_invite", "WRONG" + String(i).padStart(7, "0"))).toBe("not_found");
  expect(await status(u, "accept_invite", c)).toBe("too_many_attempts");
  expect(await rows(u.client.rpc("view_invite", { p_code: c }))).toEqual([]);
});

test("joining through a link invite connects the account to the existing member", async () => {
  const u = await newUser("nina"); const m = await seedMember(team, { name: "Nina", admin: false, member: true });
  const before = (await members(team)).length;
  const c = await invite(a, team, { name: "Nina", email: u.email, memberId: m, admin: true });
  expect((await rows(u.client.rpc("view_invite", { p_code: c })))[0].is_admin).toBe(false);
  expect(await code(a.client.rpc("create_invite", { p_team: team, p_name: "Nina", p_email: `o-${Date.now()}@example.com`, p_member: m }))).toBe("23505");
  expect(await status(u, "accept_invite", c)).toBe("joined");
  const after = await members(team);
  expect(after.length).toBe(before);
  expect(after.filter((x) => x.name === "Nina")).toEqual([expect.objectContaining({ id: m, profile_id: u.id })]);
  expect(await code(a.client.rpc("create_invite", { p_team: team, p_name: "Nina", p_email: `p-${Date.now()}@example.com`, p_member: m }))).toBe("23514");
});
```

- [ ] **Step 2: Jalankan dan lihat gagal**

Run: `npm test -- tests/db/invites.test.ts`
Expected: FAIL, fungsi `create_invite` tidak ditemukan.

- [ ] **Step 3: Tulis `supabase/migrations/20261215000200_invites.sql` dan helper `invite`**

- [ ] **Step 4: Jalankan ulang**

Run: `npm run db:reset && npm test`
Expected: semua lulus.

- [ ] **Step 5: Samakan `PRD.md`**

Bagian 5, tabel `team_invites`: baris `code_hash` diganti `code` ("Kode di link undangan: acak, 12 karakter huruf besar dan angka. Hanya terbaca admin tim"). Bagian 10, butir `team_invites`: sebut tiga fungsi (`view_invite` boleh dipanggil sebelum login; `accept_invite` dan `decline_invite` butuh login) dan batas 10 kode salah per akun per jam. Bagian 13: dua butir baru untuk keputusan kode undangan dan batas percobaan, dengan alasan dari tabel "Keputusan yang perlu dikonfirmasi pemilik".

- [ ] **Step 6: Commit**

```bash
git status
git add supabase/migrations/20261215000200_invites.sql tests/db PRD.md
git commit -m "feat(db): add invites and linking a member to an account"
```

---

### Task 4: Project, panjang sprint dan sprint

**Files:**
- Create: `supabase/migrations/20261215000300_planning.sql`
- Modify: `tests/db/helpers.ts`, `PRD.md` (bagian 5 tabel `projects`, bagian 13)
- Test: `tests/db/planning.test.ts`

**Interfaces:**
- Consumes: Task 2 (`create_team` ditulis ulang di sini dengan `create or replace`).
- Produces, SQL:
  - Tipe enum `track` (`qa`, `automation`) dan `length_unit` (`days`, `weeks`, `months`).
  - Tabel `projects`: kolom PRD, dengan `ticket_prefixes text[] not null default '{}'` menggantikan `ticket_prefix`; nama unik per tim tanpa membedakan huruf besar kecil; `tracks` minimal satu isi (`23514`).
  - Tabel `team_sprint_settings`: kolom PRD; batas `length_count` per satuan: days 1 sampai 60, weeks 1 sampai 26, months 1 sampai 12 (`23514`).
  - Tabel `sprints`: kolom PRD, ditambah kolom generated `capacity_month date` = `sprint_capacity_month(start_date, end_date)`; `end_date >= start_date` (`23514`); unik pada `(team_id, track, name)`; indeks unik parsial pada `(team_id, track) where is_active`.
  - `sprint_capacity_month(p_start date, p_end date) returns date` (`immutable`): tanggal 1 dari bulan yang memuat hari Senin sampai Jumat terbanyak di rentang itu; kalau seri, bulan yang lebih akhir.
  - `sprint_is_open(p_sprint uuid) returns boolean` (`stable security definer`): true kalau `closed_at` null.
  - `set_active_sprint(p_sprint uuid) returns void`: `42501` kalau pemanggil bukan admin tim sprint itu; memindahkan `is_active` ke sprint itu dalam satu transaksi tanpa mengubah `closed_at` sprint mana pun.
  - `create_team` sekarang juga membuat project `General` (`{qa}`), `Automation Test` (`{automation}`) dan `OffDay` (`{qa,automation}`), dan dua baris `team_sprint_settings`: `qa` 1 `months`, `automation` 1 `weeks`.
- Produces, TypeScript:
  - `projectId(teamId: string, name: string): Promise<string>`
  - `seedProject(teamId: string, o: { name: string; tracks?: ("qa" | "automation")[]; active?: boolean }): Promise<string>` (default `tracks: ["qa"]`)
  - `seedSprint(teamId: string, o: { track?: "qa" | "automation"; name: string; start: string; end: string; active?: boolean; closed?: boolean }): Promise<string>` lewat `service`; `closed: true` mengisi `closed_at`

Aturan:

| Tabel | Baca | Tulis lewat API |
|---|---|---|
| `projects` | `is_team_member(team_id)` | INSERT dan UPDATE (`name`, `ticket_prefixes`, `tracks`, `active`) kalau `is_team_admin(team_id)`. DELETE kalau admin; project yang sudah dipakai ditahan foreign key di Task 5 |
| `team_sprint_settings` | `is_team_member(team_id)` | INSERT dan UPDATE (`length_count`, `length_unit`) kalau admin |
| `sprints` | `is_team_member(team_id)` | INSERT kalau admin. UPDATE (`name`, `start_date`, `end_date`, `default_working_days`, `closed_at`) kalau admin; `is_active` hanya lewat `set_active_sprint`. DELETE kalau admin dan `not is_active` |

Trigger INSERT pada `sprints`, hanya kalau `auth.uid()` tidak null: `is_active` diisi true kalau tim itu belum punya sprint di track tersebut, selain itu false.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tests/db/planning.test.ts
import { beforeAll, expect, test } from "vitest";
import { code, newUser, rows, seedMember, seedTeam, service, type TestUser } from "./helpers";

let a: TestUser, b: TestUser, team: string;
const sprint = (o: object) => ({ team_id: team, track: "qa", name: "Sprint7", start_date: "2026-12-01", end_date: "2026-12-31", default_working_days: 23, ...o });
const month = async (s: string, e: string) => (await a.client.rpc("sprint_capacity_month", { p_start: s, p_end: e })).data;
beforeAll(async () => {
  a = await newUser("dina"); b = await newUser("raka");
  team = await seedTeam(a, "Team One"); await seedMember(team, { user: b, name: "raka" });
});

test("a new team starts with its default projects and sprint lengths", async () => {
  expect(await rows(a.client.from("projects").select("name,tracks,active").eq("team_id", team).order("name"))).toEqual([
    { name: "Automation Test", tracks: ["automation"], active: true },
    { name: "General", tracks: ["qa"], active: true },
    { name: "OffDay", tracks: ["qa", "automation"], active: true },
  ]);
  expect(await rows(a.client.from("team_sprint_settings").select("track,length_count,length_unit").eq("team_id", team).order("track"))).toEqual([
    { track: "qa", length_count: 1, length_unit: "months" },
    { track: "automation", length_count: 1, length_unit: "weeks" },
  ]);
});

test("a sprint counts toward the month holding most of its working days, the later month on a tie", async () => {
  expect(await month("2026-12-01", "2026-12-31")).toBe("2026-12-01");
  expect(await month("2025-12-29", "2026-01-02")).toBe("2025-12-01"); // 3 days in December, 2 in January
  expect(await month("2026-12-30", "2027-01-04")).toBe("2027-01-01"); // 2 and 2
});

test("only an admin manages sprints, projects and sprint length", async () => {
  expect(await code(b.client.from("sprints").insert(sprint({ name: "B1" })))).toBe("42501");
  expect(await code(b.client.from("projects").insert({ team_id: team, name: "Billing Portal", tracks: ["qa"] }))).toBe("42501");
  expect(await rows(b.client.from("team_sprint_settings").update({ length_count: 2 }).eq("team_id", team).select())).toEqual([]);
  expect(await code(a.client.from("projects").insert({ team_id: team, name: "Billing Portal", tracks: ["qa"], ticket_prefixes: ["BILL", "BUG"] }))).toBeNull();
  expect((await rows(b.client.from("projects").select("name").eq("team_id", team))).length).toBe(4);
});

test("the first sprint of each type becomes active on its own, later ones do not", async () => {
  const s7 = (await rows(a.client.from("sprints").insert(sprint({})).select("id,is_active,capacity_month")))[0];
  expect(s7).toMatchObject({ is_active: true, capacity_month: "2026-12-01" });
  const s8 = (await rows(a.client.from("sprints").insert(sprint({ name: "Sprint8", start_date: "2027-01-01", end_date: "2027-01-31" })).select("is_active")))[0];
  expect(s8.is_active).toBe(false);
  const auto = (await rows(a.client.from("sprints").insert(sprint({ track: "automation" })).select("is_active")))[0];
  expect(auto.is_active).toBe(true); // same name, other type
  expect(await code(a.client.from("sprints").insert(sprint({})))).toBe("23505");
});

test("set_active_sprint moves the active sprint and closes nothing", async () => {
  const list = await rows(a.client.from("sprints").select("id,name").eq("team_id", team).eq("track", "qa").order("name"));
  expect(await code(b.client.rpc("set_active_sprint", { p_sprint: list[1].id }))).toBe("42501");
  expect(await code(a.client.rpc("set_active_sprint", { p_sprint: list[1].id }))).toBeNull();
  expect(await rows(a.client.from("sprints").select("name,is_active,closed_at").eq("team_id", team).eq("track", "qa").order("name")))
    .toEqual([{ name: "Sprint7", is_active: false, closed_at: null }, { name: "Sprint8", is_active: true, closed_at: null }]);
  expect(await code(a.client.from("sprints").update({ is_active: true }).eq("id", list[0].id))).toBe("42501");
});

test("only an inactive sprint is deleted", async () => {
  const list = await rows(a.client.from("sprints").select("id,name").eq("team_id", team).eq("track", "qa").order("name"));
  expect(await rows(a.client.from("sprints").delete().eq("id", list[1].id).select())).toEqual([]);
  expect((await rows(a.client.from("sprints").delete().eq("id", list[0].id).select())).length).toBe(1);
});

test("data rules for sprints, sprint length and projects", async () => {
  expect(await code(a.client.from("sprints").insert(sprint({ name: "Bad", start_date: "2027-02-10", end_date: "2027-02-01" })))).toBe("23514");
  const len = (n: number, u: string) => code(a.client.from("team_sprint_settings").update({ length_count: n, length_unit: u }).eq("team_id", team).eq("track", "qa"));
  expect(await len(60, "days")).toBeNull();
  expect(await len(61, "days")).toBe("23514");
  expect(await len(27, "weeks")).toBe("23514");
  expect(await len(0, "months")).toBe("23514");
  expect(await code(a.client.from("projects").insert({ team_id: team, name: "general", tracks: ["qa"] }))).toBe("23505");
  expect(await code(a.client.from("projects").insert({ team_id: team, name: "Empty", tracks: [] }))).toBe("23514");
});
```

- [ ] **Step 2: Jalankan dan lihat gagal**

Run: `npm test -- tests/db/planning.test.ts`
Expected: FAIL, tabel `projects` tidak ditemukan.

- [ ] **Step 3: Tulis `supabase/migrations/20261215000300_planning.sql` dan ketiga helper**

- [ ] **Step 4: Jalankan ulang**

Run: `npm run db:reset && npm test`
Expected: semua lulus.

- [ ] **Step 5: Samakan `PRD.md`**

Bagian 5, tabel `projects`: `ticket_prefix | text, opsional` menjadi `ticket_prefixes | text array` ("Awalan nomor ticket milik project ini, boleh lebih dari satu"). Tabel `sprints`: tambah baris `capacity_month` ("Dihitung dari tanggal sprint, tidak diisi tangan"). Bagian 13: butir untuk awalan ganda, dan butir bahwa Make active berjalan lewat satu fungsi supaya selalu ada tepat satu sprint aktif per jenis.

- [ ] **Step 6: Commit**

```bash
git status
git add supabase/migrations/20261215000300_planning.sql tests/db PRD.md
git commit -m "feat(db): add projects, sprint settings and sprints"
```

---

### Task 5: Ticket dan task

**Files:**
- Create: `supabase/migrations/20261215000400_work.sql`
- Modify: `tests/db/helpers.ts`
- Test: `tests/db/work.test.ts`

**Interfaces:**
- Consumes: Task 2 sampai 4.
- Produces, SQL:
  - Tipe enum `environment` (`Created`, `Dev`, `Prod`), `priority` (`Low`, `Medium`, `High`), `task_status` (`To Do`, `In Progress`, `Done`, `Blocked`, `Pending`).
  - Tabel `tickets` dan `work_entries` dengan kolom PRD bagian 5. `work_entries.priority` default `Medium`, `links` default `'{}'`. Foreign key dari `work_entries` ke `sprints`, `projects` dan `tickets` memakai `on delete restrict`.
  - `save_inline_edits(p_edits jsonb) returns integer` (`security invoker`): `p_edits` adalah array `{ "id": uuid, "status": text, "actual_hours": number | null }`. Mengubah `status` dan `actual_hours` tiap baris dalam satu transaksi dan mengembalikan jumlahnya. Kalau ada satu baris yang tidak berubah (tidak terlihat, bukan milik pemanggil, atau sprintnya ditutup), melempar `42501` dan tidak ada yang tersimpan.
- Produces, TypeScript:
  - `seedTicket(teamId: string, createdBy: string, code: string): Promise<string>` lewat `service`
  - `seedEntry(o: Record<string, unknown>): Promise<string>` lewat `service`, mengembalikan id
  - `world(): Promise<World>` membuat data berikut dan mengembalikan id-nya: akun `a` (admin dan member), `b` (member), `d` (admin saja), `c` (satu-satunya orang di tim lain); `team`, `otherTeam`; `mA`, `mB`, `mD`; `sprint` (qa `Sprint7`, 2026-12-01 sampai 2026-12-31, aktif), `closedSprint` (qa `Sprint6`, 2026-11-01 sampai 2026-11-30, `closed`), `autoSprint` (automation `Sprint8`, 2026-12-14 sampai 2026-12-18, aktif), `otherSprint` (qa di `otherTeam`); `general`, `offDay`, `autoTest` (id project bawaan `team`); `ticket` (`BILL-2145`, dibuat `mA`)
  - `draft(w: World, over?: object)` mengembalikan `{ team_id: w.team, ticket_id: w.ticket, sprint_id: w.sprint, owner_id: w.mA, track: "qa", project_id: w.general, environment: "Dev", status: "To Do", ...over }`

Aturan:

| Tabel | Baca | Tulis lewat API |
|---|---|---|
| `tickets` | `is_team_member(team_id)` | INSERT kalau `is_team_member(team_id)` dan `created_by = my_member_id(team_id)`. UPDATE (`title`, `url`) dan DELETE oleh pembuatnya atau anggota yang punya task di ticket itu |
| `work_entries` | `is_team_member(team_id)` | INSERT, UPDATE dan DELETE kalau `owner_id = my_member_id(team_id)` dan `can_log_work(team_id)` dan `sprint_is_open(sprint_id)`; untuk UPDATE syarat itu berlaku pada baris lama dan baris baru. Kolom yang bisa di-UPDATE: semua kecuali `id`, `team_id`, `owner_id`, `created_at`, `updated_at` |

Trigger sebelum INSERT dan UPDATE pada `work_entries`, semua penolakan `23514`:

1. Sprint, ticket, project dan pemilik harus punya `team_id` yang sama dengan task. `track` sprint harus sama dengan `track` task, dan `tracks` project harus memuat `track` task.
2. Project bernama `OffDay`: `ticket_id` harus null, dan `est_hours` serta `actual_hours` harus 0 atau null.
3. `end_date` tidak sebelum `start_date`; jam tidak negatif; setiap isi `links` diawali `http://` atau `https://`. `tickets.url` mengikuti aturan link yang sama.
4. Hanya kalau `auth.uid()` tidak null: saat INSERT, `project_id` dan `status` wajib, dan `ticket_id` serta `environment` wajib kecuali OffDay; saat UPDATE, `ticket_id`, `project_id`, `environment` dan `status` yang sudah terisi tidak boleh dikosongkan (kecuali `ticket_id` dan `environment` saat pindah ke OffDay); saat INSERT atau saat `project_id` berubah, project-nya harus `active`.
5. `updated_at` diisi `now()` di setiap UPDATE.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tests/db/work.test.ts
import { beforeAll, expect, test } from "vitest";
import { code, draft, invite, newUser, rows, seedEntry, seedMember, seedProject, seedTicket, service, world, type World } from "./helpers";

let w: World;
const add = async (u: World["a"], row: object) => (await rows(u.client.from("work_entries").insert(row).select("id")))[0].id as string;
const get = async (id: string) => (await rows(service.from("work_entries").select().eq("id", id)))[0];
beforeAll(async () => { w = await world(); });

test("a member logs own work and reads the whole team's work", async () => {
  const id = await add(w.a, draft(w));
  expect((await rows(w.b.client.from("work_entries").select("id").eq("id", id))).length).toBe(1);
  expect((await rows(w.d.client.from("work_entries").select("id").eq("id", id))).length).toBe(1);
});

test("nobody changes or deletes another person's task", async () => {
  const id = await add(w.a, draft(w));
  expect(await rows(w.b.client.from("work_entries").update({ status: "Done" }).eq("id", id).select())).toEqual([]);
  expect(await rows(w.d.client.from("work_entries").update({ status: "Done" }).eq("id", id).select())).toEqual([]);
  expect(await rows(w.b.client.from("work_entries").delete().eq("id", id).select())).toEqual([]);
  expect((await get(id)).status).toBe("To Do");
  expect(await code(w.b.client.from("work_entries").insert(draft(w)))).toBe("42501"); // owner_id is A
  expect(await code(w.a.client.from("work_entries").update({ owner_id: w.mB }).eq("id", id))).toBe("42501");
});

test("an admin without member access cannot log work", async () => {
  expect(await code(w.d.client.from("work_entries").insert(draft(w, { owner_id: w.mD })))).toBe("42501");
});

test("another team reads nothing", async () => {
  await add(w.a, draft(w));
  expect(await rows(w.c.client.from("work_entries").select("id").eq("team_id", w.team))).toEqual([]);
  expect(await rows(w.c.client.from("tickets").select("id").eq("team_id", w.team))).toEqual([]);
});

test("a closed sprint is read only, also for the owner", async () => {
  const old = await seedEntry(draft(w, { sprint_id: w.closedSprint }));
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { sprint_id: w.closedSprint })))).toBe("42501");
  expect(await rows(w.a.client.from("work_entries").update({ status: "Done" }).eq("id", old).select())).toEqual([]);
  expect(await rows(w.a.client.from("work_entries").delete().eq("id", old).select())).toEqual([]);
  const open = await add(w.a, draft(w));
  expect(await code(w.a.client.from("work_entries").update({ sprint_id: w.closedSprint }).eq("id", open))).toBe("42501");
});

test("ticket, project, environment and status are required when a person saves", async () => {
  for (const col of ["ticket_id", "project_id", "environment", "status"])
    expect(await code(w.a.client.from("work_entries").insert(draft(w, { [col]: null })))).toBe("23514");
});

test("an imported row with blanks stays editable inline, but filled columns cannot be cleared", async () => {
  const id = await seedEntry(draft(w, { ticket_id: null, project_id: null, environment: null, status: null }));
  expect((await rows(w.a.client.from("work_entries").update({ status: "Done", actual_hours: 2 }).eq("id", id).select())).length).toBe(1);
  expect(await code(w.a.client.from("work_entries").update({ status: null }).eq("id", id))).toBe("23514");
});

test("an off day has no ticket and no hours", async () => {
  const off = { project_id: w.offDay, ticket_id: null, environment: null, start_date: "2026-12-24", end_date: "2026-12-24" };
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { ...off, est_hours: 0, actual_hours: 0 })))).toBeNull();
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { ...off, ticket_id: w.ticket })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { ...off, est_hours: 2 })))).toBe("23514");
});

test("dates, hours and links are checked", async () => {
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { start_date: "2026-12-10", end_date: "2026-12-09" })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { actual_hours: -1 })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { links: ["example.com/sheet"] })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { links: ["https://example.com/sheet"] })))).toBeNull();
});

test("a task cannot point at another team's sprint, ticket or project", async () => {
  const otherMember = (await rows(service.from("team_members").select("id").eq("team_id", w.otherTeam)))[0].id;
  const otherTicket = await seedTicket(w.otherTeam, otherMember, "MOB-210");
  const otherProject = await seedProject(w.otherTeam, { name: "Mobile App" });
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { sprint_id: w.otherSprint })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { ticket_id: otherTicket })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { project_id: otherProject })))).toBe("23514");
});

test("the sprint and the project must fit the type of work", async () => {
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { sprint_id: w.autoSprint })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { project_id: w.autoTest })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { track: "automation", sprint_id: w.autoSprint, project_id: w.autoTest })))).toBeNull();
});

test("a deactivated project takes no new tasks, but its old tasks stay editable", async () => {
  const p = await seedProject(w.team, { name: "Helpdesk" });
  const id = await add(w.a, draft(w, { project_id: p }));
  await rows(w.a.client.from("projects").update({ active: false }).eq("id", p).select());
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { project_id: p })))).toBe("23514");
  expect((await rows(w.a.client.from("work_entries").update({ status: "Done" }).eq("id", id).select())).length).toBe(1);
});

test("a sprint, project or ticket that has tasks cannot be deleted", async () => {
  const p = await seedProject(w.team, { name: "Data Pipeline" });
  const t = await seedTicket(w.team, w.mA, "DATA-1");
  await add(w.a, draft(w, { project_id: p, ticket_id: t, sprint_id: w.sprint }));
  expect(await code(w.a.client.from("projects").delete().eq("id", p))).toBe("23503");
  expect(await code(w.a.client.from("tickets").delete().eq("id", t))).toBe("23503");
  const extra = (await rows(w.a.client.from("sprints").insert({ team_id: w.team, track: "qa", name: "Sprint9", start_date: "2027-02-01", end_date: "2027-02-28", default_working_days: 20 }).select("id")))[0].id;
  await add(w.a, draft(w, { sprint_id: extra }));
  expect(await code(w.a.client.from("sprints").delete().eq("id", extra))).toBe("23503");
});

test("tickets: any member adds one, and only people who work on it change it", async () => {
  const t = (await rows(w.b.client.from("tickets").insert({ team_id: w.team, code: "MOB-211", title: "First", created_by: w.mB }).select("id")))[0].id;
  expect(await code(w.b.client.from("tickets").insert({ team_id: w.team, code: "MOB-211", created_by: w.mB }))).toBe("23505");
  expect(await code(w.b.client.from("tickets").insert({ team_id: w.team, code: "MOB-212", created_by: w.mA }))).toBe("42501");
  expect(await code(w.b.client.from("tickets").update({ url: "not a link" }).eq("id", t))).toBe("23514");
  expect(await rows(w.a.client.from("tickets").update({ title: "Changed" }).eq("id", t).select())).toEqual([]);
  await add(w.a, draft(w, { ticket_id: t }));
  expect((await rows(w.a.client.from("tickets").update({ title: "Changed" }).eq("id", t).select())).length).toBe(1);
  expect(await code(w.a.client.from("tickets").update({ code: "MOB-999" }).eq("id", t))).toBe("42501");
});

test("save_inline_edits saves every change or none", async () => {
  const mine1 = await add(w.a, draft(w)), mine2 = await add(w.a, draft(w));
  const theirs = await seedEntry(draft(w, { owner_id: w.mB }));
  const edit = (id: string) => ({ id, status: "Done", actual_hours: 1.5 });
  expect((await w.a.client.rpc("save_inline_edits", { p_edits: [edit(mine1), edit(mine2)] })).data).toBe(2);
  expect(await get(mine1)).toMatchObject({ status: "Done", actual_hours: 1.5 });
  const mine3 = await add(w.a, draft(w));
  expect(await code(w.a.client.rpc("save_inline_edits", { p_edits: [edit(mine3), edit(theirs)] }))).toBe("42501");
  expect((await get(mine3)).status).toBe("To Do");
});

test("updated_at moves on every change", async () => {
  const id = await add(w.a, draft(w)); const before = (await get(id)).updated_at;
  await rows(w.a.client.from("work_entries").update({ notes: "retest" }).eq("id", id).select());
  expect(new Date((await get(id)).updated_at).getTime()).toBeGreaterThan(new Date(before).getTime());
});

test("a removed member, or one who lost member access, can no longer change own tasks", async () => {
  const u = await newUser("bayu"); const m = await seedMember(w.team, { user: u, name: "bayu" });
  const id = await add(u, draft(w, { owner_id: m }));
  await rows(w.a.client.from("team_members").update({ is_admin: true, is_member: false }).eq("id", m).select());
  expect(await rows(u.client.from("work_entries").update({ status: "Done" }).eq("id", id).select())).toEqual([]);
  await rows(w.a.client.from("team_members").update({ active: false }).eq("id", m).select());
  expect(await rows(u.client.from("work_entries").select("id").eq("id", id))).toEqual([]);
  expect((await get(id)).status).toBe("To Do"); // the task stays in the team
});

test("an imported member's tasks belong to the account that links to them", async () => {
  const m = await seedMember(w.team, { name: "Sari" }); const id = await seedEntry(draft(w, { owner_id: m }));
  const u = await newUser("sari"); const other = await newUser("tari");
  const c = await invite(w.a, w.team, { name: "Sari", email: u.email, memberId: m });
  expect((await other.client.rpc("accept_invite", { p_code: c })).data).toBe("wrong_email");
  expect((await u.client.rpc("accept_invite", { p_code: c })).data).toBe("joined");
  expect((await rows(u.client.from("work_entries").update({ status: "Done" }).eq("id", id).select())).length).toBe(1);
  expect((await rows(service.from("team_members").select("id").eq("team_id", w.team).eq("name", "Sari"))).length).toBe(1);
});
```

- [ ] **Step 2: Jalankan dan lihat gagal**

Run: `npm test -- tests/db/work.test.ts`
Expected: FAIL, tabel `work_entries` tidak ditemukan.

- [ ] **Step 3: Tulis `supabase/migrations/20261215000400_work.sql` dan helper `seedTicket`, `seedEntry`, `world`, `draft`**

- [ ] **Step 4: Jalankan ulang**

Run: `npm run db:reset && npm test`
Expected: semua lulus.

- [ ] **Step 5: Commit**

```bash
git status
git add supabase/migrations/20261215000400_work.sql tests/db
git commit -m "feat(db): add tickets and tasks with ownership and closed-sprint rules"
```

---

### Task 6: Kapasitas

**Files:**
- Create: `supabase/migrations/20261215000500_capacity.sql`
- Test: `tests/db/capacity.test.ts`

**Interfaces:**
- Consumes: `world()` dari Task 5, `sprints.capacity_month` dari Task 4.
- Produces, SQL:
  - Tabel `capacity` dengan kolom PRD bagian 5. `month` harus tanggal 1; ketiga angka tidak negatif; `leave_days <= working_days` (semua `23514`).
  - `capacity_month_open(p_team uuid, p_month date) returns boolean` (`stable security definer`): false hanya kalau tim itu punya sprint dengan `capacity_month = p_month` dan semuanya punya `closed_at`.

RLS `capacity`: SELECT kalau `is_team_member(team_id)`. INSERT dan UPDATE (`working_days`, `hours_per_day`, `leave_days`) kalau `member_id = my_member_id(team_id)` dan `can_log_work(team_id)` dan `capacity_month_open(team_id, month)`. Tidak ada DELETE.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tests/db/capacity.test.ts
import { beforeAll, expect, test } from "vitest";
import { code, rows, seedSprint, world, type World } from "./helpers";

let w: World;
const cap = (member: string, month: string, over: object = {}) => ({ team_id: w.team, month, member_id: member, working_days: 23, hours_per_day: 7, leave_days: 1, ...over });
beforeAll(async () => { w = await world(); });

test("a member records own capacity and reads the team's", async () => {
  expect(await code(w.a.client.from("capacity").insert(cap(w.mA, "2026-12-01")))).toBeNull();
  expect((await rows(w.b.client.from("capacity").select("leave_days").eq("team_id", w.team).eq("member_id", w.mA)))[0].leave_days).toBe(1);
  expect((await rows(w.a.client.from("capacity").update({ leave_days: 2 }).eq("team_id", w.team).eq("member_id", w.mA).select())).length).toBe(1);
});

test("nobody writes another person's capacity, and admin-only access writes none", async () => {
  expect(await code(w.b.client.from("capacity").insert(cap(w.mA, "2027-03-01")))).toBe("42501");
  expect(await rows(w.b.client.from("capacity").update({ leave_days: 9 }).eq("team_id", w.team).eq("member_id", w.mA).select())).toEqual([]);
  expect(await code(w.d.client.from("capacity").insert(cap(w.mD, "2026-12-01")))).toBe("42501");
  expect(await rows(w.c.client.from("capacity").select("month").eq("team_id", w.team))).toEqual([]);
});

test("capacity values are checked", async () => {
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2026-12-15")))).toBe("23514");
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2026-12-01", { leave_days: 24 })))).toBe("23514");
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2026-12-01", { hours_per_day: -1 })))).toBe("23514");
});

test("a month is read only once all its sprints are closed", async () => {
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2026-11-01")))).toBe("42501"); // only Sprint6, closed
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2027-03-01")))).toBeNull(); // no sprint in that month
  await seedSprint(w.team, { track: "automation", name: "Sprint5", start: "2026-11-23", end: "2026-11-27" }); // open
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2026-11-01")))).toBeNull();
});

test("the month of a sprint comes from its working days, not its first date", async () => {
  await seedSprint(w.team, { track: "automation", name: "Sprint1", start: "2025-12-29", end: "2026-01-02", closed: true });
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2025-12-01")))).toBe("42501");
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2026-01-01")))).toBeNull();
});
```

- [ ] **Step 2: Jalankan dan lihat gagal**

Run: `npm test -- tests/db/capacity.test.ts`
Expected: FAIL, tabel `capacity` tidak ditemukan.

- [ ] **Step 3: Tulis `supabase/migrations/20261215000500_capacity.sql`**

- [ ] **Step 4: Jalankan ulang**

Run: `npm run db:reset && npm test`
Expected: semua lulus.

- [ ] **Step 5: Commit**

```bash
git status
git add supabase/migrations/20261215000500_capacity.sql tests/db
git commit -m "feat(db): add monthly capacity"
```

---

### Task 7: Sapuan isolasi dan dokumen

**Files:**
- Create: `supabase/migrations/20261215000600_rls_report.sql`
- Test: `tests/db/isolation.test.ts`
- Modify: `README.md`, `AGENTS.md`

**Interfaces:**
- Consumes: `world()`, `draft`, `seedEntry`.
- Produces, SQL: `rls_report() returns table (table_name text, rls_enabled boolean)` (`security definer`), satu baris per tabel di skema `public`. `execute` hanya untuk `service_role`.

Tes ini menjaga tabel yang ditambahkan belakangan: tabel baru tanpa RLS, atau tabel baru yang lupa dimasukkan ke daftar sapuan, membuat tes gagal.

- [ ] **Step 1: Tulis tes yang gagal**

```ts
// tests/db/isolation.test.ts
import { beforeAll, expect, test } from "vitest";
import { anonClient, code, draft, invite, rows, seedEntry, service, world, type World } from "./helpers";

const TEAM_TABLES = ["teams", "team_members", "team_invites", "team_sprint_settings", "projects", "sprints", "tickets", "work_entries", "capacity"];
const ALL_TABLES = [...TEAM_TABLES, "profiles", "invite_attempts"].sort();
let w: World;
beforeAll(async () => {
  w = await world();
  await seedEntry(draft(w));
  await invite(w.a, w.team, { name: "Later", email: `later-${Date.now()}@example.com` });
  await rows(w.a.client.from("capacity").insert({ team_id: w.team, month: "2026-12-01", member_id: w.mA, working_days: 23, hours_per_day: 7, leave_days: 0 }).select());
});

test("every public table has row level security and is covered by this sweep", async () => {
  const report = await rows(service.rpc("rls_report"));
  expect(report.map((r) => r.table_name).sort()).toEqual(ALL_TABLES);
  expect(report.filter((r) => !r.rls_enabled)).toEqual([]);
  expect(await code(w.a.client.rpc("rls_report"))).toBe("42501");
});

test("someone from another team reads no row of this team", async () => {
  for (const t of TEAM_TABLES) {
    const col = t === "teams" ? "id" : "team_id";
    expect(await rows(service.from(t).select("*").eq(col, w.team).limit(1)), t).not.toEqual([]); // the data is there
    expect(await rows(w.c.client.from(t).select("*").eq(col, w.team)), t).toEqual([]);
  }
  expect((await rows(w.c.client.from("profiles").select("id"))).map((p) => p.id)).toEqual([w.c.id]);
});

test("a caller who is not signed in reads nothing and creates nothing", async () => {
  const anon = anonClient();
  for (const t of ALL_TABLES) {
    const r = await anon.from(t).select("*").limit(1);
    expect(r.data ?? [], t).toEqual([]);
  }
  expect(await code(anon.rpc("create_team", { p_name: "Nobody" }))).toBe("42501");
  expect(await code(anon.from("work_entries").insert(draft(w)))).toBe("42501");
  expect(await code(anon.rpc("accept_invite", { p_code: "AAAAAAAAAAAA" }))).toBe("42501");
});
```

- [ ] **Step 2: Jalankan dan lihat gagal**

Run: `npm test -- tests/db/isolation.test.ts`
Expected: FAIL, fungsi `rls_report` tidak ditemukan.

- [ ] **Step 3: Tulis `supabase/migrations/20261215000600_rls_report.sql`**

- [ ] **Step 4: Jalankan seluruh tes dari database kosong**

Run: `npm run db:reset && npm test`
Expected: semua file tes lulus, 0 gagal.

- [ ] **Step 5: Perbarui dokumen**

`README.md`: bagian Status menyebut skema database dan tes RLS sudah ada dan aplikasinya belum; bagian baru "Menjalankan tes database" berisi `npm install`, `npm run db:start`, `npm test`, `npm run db:stop` (perintahnya sama di Bash, Fish dan Zsh) dan menyebut Docker sebagai syarat. `AGENTS.md`: kalimat "There is no application code yet" disesuaikan.

- [ ] **Step 6: Commit**

```bash
git status
git add supabase/migrations/20261215000600_rls_report.sql tests/db README.md AGENTS.md
git commit -m "test(db): sweep every table for cross-team and signed-out access"
```
