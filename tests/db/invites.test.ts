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
