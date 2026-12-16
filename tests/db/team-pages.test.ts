// tests/db/team-pages.test.ts
import { beforeAll, expect, test } from "vitest";
import { anonClient, code, uniqueEmail, invite, rows, seedEntry, seedMember, seedProject, service, world, type World } from "./helpers";

let w: World;
beforeAll(async () => { w = await world(); });

test("team_work_counts gives totals and not-done counts per owner, sprint, project and track", async () => {
  const x = await world();
  const e = (o: object) => seedEntry({ team_id: x.team, ticket_id: x.ticket, sprint_id: x.sprint, owner_id: x.mB, track: "qa", project_id: x.general, environment: "Dev", ...o });
  await e({ status: "Done" }); await e({ status: "To Do" }); await e({ status: null });
  await e({ sprint_id: x.autoSprint, track: "automation", project_id: x.autoTest, status: "Done" });
  const got = await rows(x.b.client.rpc("team_work_counts", { p_team: x.team }));
  const norm = (r: any) => ({ ...r, total: Number(r.total), not_done: Number(r.not_done) });
  expect(got.map(norm).sort((p, q) => p.track.localeCompare(q.track))).toEqual([
    { owner_id: x.mB, sprint_id: x.autoSprint, project_id: x.autoTest, track: "automation", total: 1, not_done: 0 },
    { owner_id: x.mB, sprint_id: x.sprint, project_id: x.general, track: "qa", total: 3, not_done: 2 },
  ]);
});

test("team_work_counts shows nothing of another team and is closed to anon", async () => {
  const x = await world();
  await seedEntry({ team_id: x.team, ticket_id: x.ticket, sprint_id: x.sprint, owner_id: x.mB, track: "qa", project_id: x.general, environment: "Dev", status: "To Do" });
  expect(await rows(x.c.client.rpc("team_work_counts", { p_team: x.team }))).toEqual([]);
  const { error } = await anonClient().rpc("team_work_counts", { p_team: x.team });
  expect(error?.code).toBe("42501");
});

test("a removed person can be invited again and gets the old row, access and tasks back", async () => {
  const x = await world();
  const before = await rows(service.from("team_members").select("id").eq("team_id", x.team));
  const t = await seedEntry({ team_id: x.team, ticket_id: x.ticket, sprint_id: x.sprint, owner_id: x.mB, track: "qa", project_id: x.general, environment: "Dev", status: "To Do" });
  expect(await code(x.a.client.from("team_members").update({ active: false }).eq("id", x.mB))).toBeNull();
  const c = await invite(x.a, x.team, { name: "Budi again", email: x.b.email, admin: true, member: true });
  expect((await x.b.client.rpc("accept_invite", { p_code: c })).data).toBe("joined");
  const after = await rows(service.from("team_members").select("id,active,is_admin,is_member,name").eq("team_id", x.team));
  expect(after.length).toBe(before.length);
  expect(after.find((m) => m.id === x.mB)).toEqual({ id: x.mB, active: true, is_admin: true, is_member: true, name: "Budi" });
  expect(await rows(service.from("team_invites").select("email").eq("team_id", x.team).eq("email", x.b.email))).toEqual([]);
  expect((await rows(x.b.client.from("work_entries").update({ notes: "back" }).eq("id", t).select("id"))).length).toBe(1);
});

test("an active member still cannot be invited, and an inactive row with a member invite stays already_member", async () => {
  const x = await world();
  await expect(invite(x.a, x.team, { name: "Budi", email: x.b.email })).rejects.toThrow(/23514/);
  await x.a.client.from("team_members").update({ active: false }).eq("id", x.mB);
  // create_invite refuses this pair, so the invite is written directly to check accept_invite on its own.
  const nameless = await seedMember(x.team, { name: "No Account" });
  const c = crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  expect(await code(service.from("team_invites").insert({ team_id: x.team, email: x.b.email, code: c, name: "No Account", member_id: nameless, is_admin: false, is_member: true }))).toBeNull();
  expect((await x.b.client.rpc("accept_invite", { p_code: c })).data).toBe("already_member");
  expect(await rows(service.from("team_members").select("id").eq("id", x.mB).eq("active", false))).toHaveLength(1);
});

test("a Link email invite cannot use the email of a removed member's account", async () => {
  const x = await world();
  await x.a.client.from("team_members").update({ active: false }).eq("id", x.mB);
  const nameless = await seedMember(x.team, { name: "No Account" });
  const { error } = await x.a.client.rpc("create_invite", { p_team: x.team, p_name: "No Account", p_email: ` ${x.b.email.toUpperCase()} `, p_member: nameless });
  expect(error?.code).toBe("23514");
  expect(error?.message).toBe("This email belongs to someone who was removed from the team. Invite them again with Invite someone.");
  expect(await rows(service.from("team_invites").select("email").eq("member_id", nameless))).toEqual([]);
  // The same email can still be invited back without a link.
  await invite(x.a, x.team, { name: "Budi", email: x.b.email });
});

test("an active account accepting an invite is already_member", async () => {
  const x = await world();
  const c = await invite(x.a, x.team, { name: "Dewi", email: uniqueEmail("someone-else") });
  await service.from("team_invites").update({ email: x.b.email }).eq("code", c);
  expect((await x.b.client.rpc("accept_invite", { p_code: c })).data).toBe("already_member");
});

test("removing a member cancels their Link email invite", async () => {
  const x = await world();
  const noAcc = await seedMember(x.team, { name: "Nama Saja" });
  await invite(x.a, x.team, { name: "Nama Saja", email: uniqueEmail("nama-saja"), memberId: noAcc });
  const other = await seedMember(x.team, { name: "Lain" });
  await invite(x.a, x.team, { name: "Lain", email: uniqueEmail("lain"), memberId: other });
  const plain = uniqueEmail("plain");
  await invite(x.a, x.team, { name: "Plain", email: plain });
  expect(await rows(service.from("team_invites").select("email").eq("member_id", noAcc))).toHaveLength(1);
  expect(await code(x.a.client.from("team_members").update({ active: false }).eq("id", noAcc))).toBeNull();
  expect(await rows(service.from("team_invites").select("email").eq("member_id", noAcc))).toEqual([]);
  expect(await rows(service.from("team_invites").select("email").eq("member_id", other))).toHaveLength(1);
  expect(await rows(service.from("team_invites").select("email").eq("email", plain))).toHaveLength(1);
});

test("a Link email invite cannot be made for a removed member", async () => {
  const x = await world();
  const noAcc = await seedMember(x.team, { name: "Sudah Keluar", active: false });
  await expect(invite(x.a, x.team, { name: "Sudah Keluar", email: uniqueEmail("gone"), memberId: noAcc })).rejects.toThrow(/23514/);
});

test("the OffDay project cannot be removed, but deleting the team still works", async () => {
  const x = await world();
  const { error } = await x.a.client.from("projects").delete().eq("id", x.offDay);
  expect(error?.code).toBe("23514");
  expect(error?.message).toBe("The OffDay project cannot be removed.");
  expect(await rows(service.from("projects").select("id").eq("id", x.offDay))).toHaveLength(1);
  expect((await service.from("teams").delete().eq("id", x.team)).error).toBeNull();
  expect(await rows(service.from("projects").select("id").eq("team_id", x.team))).toEqual([]);
});

test("the OffDay project must keep both types of work", async () => {
  const { error } = await w.a.client.from("projects").update({ tracks: ["qa"] }).eq("id", w.offDay);
  expect(error?.code).toBe("23514");
  expect(error?.message).toBe("The OffDay project is used for both QA tasks and automation.");
  expect(await code(w.a.client.from("projects").update({ ticket_prefixes: ["OFF"] }).eq("id", w.offDay))).toBeNull();
});

test("the OffDay rules match the name in any letter case", async () => {
  const x = await world();
  // A team made directly has no seeded OffDay, so a lower-case variant can exist.
  const t = await rows(service.from("teams").insert({ name: "Case Team" }).select("id"));
  const team = t[0].id as string;
  await seedMember(team, { user: x.a, name: "Dina", admin: true });
  const p = await seedProject(team, { name: "offday", tracks: ["qa", "automation"] });
  const del = await x.a.client.from("projects").delete().eq("id", p);
  expect(del.error?.message).toBe("The OffDay project cannot be removed.");
  const upd = await x.a.client.from("projects").update({ tracks: ["automation"] }).eq("id", p);
  expect(upd.error?.message).toBe("The OffDay project is used for both QA tasks and automation.");
  expect(await rows(service.from("projects").select("id").eq("id", p))).toHaveLength(1);
});

test("a type of work still used by a task cannot be taken off a project", async () => {
  const x = await world();
  const p = await seedProject(x.team, { name: "Both", tracks: ["qa", "automation"] });
  await seedEntry({ team_id: x.team, ticket_id: x.ticket, sprint_id: x.sprint, owner_id: x.mA, track: "qa", project_id: p, environment: "Dev", status: "To Do" });
  const { error } = await x.a.client.from("projects").update({ tracks: ["automation"] }).eq("id", p);
  expect(error?.code).toBe("23514");
  expect(error?.message).toBe("This project still has tasks for that type of work.");
  expect(await code(x.a.client.from("projects").update({ tracks: ["qa"] }).eq("id", p))).toBeNull();
  expect(await code(x.a.client.from("projects").update({ tracks: ["qa", "automation"] }).eq("id", p))).toBeNull();
  const q = await seedProject(x.team, { name: "Unused", tracks: ["qa", "automation"] });
  expect(await code(x.a.client.from("projects").update({ tracks: ["automation"] }).eq("id", q))).toBeNull();
});
