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

test("an admin without an account does not count as the last admin", async () => {
  const d = await newUser("tika"); const t = await seedTeam(d, "Team Three");
  await seedMember(t, { name: "ghost", admin: true });
  const own = (await rows(service.from("team_members").select("id").eq("team_id", t).eq("profile_id", d.id)))[0].id;
  expect(await code(d.client.from("team_members").update({ is_admin: false }).eq("id", own))).toBe("23514");
  expect(await code(d.client.from("team_members").update({ active: false }).eq("id", own))).toBe("23514");
});
