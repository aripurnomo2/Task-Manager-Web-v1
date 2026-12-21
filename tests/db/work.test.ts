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

test("ticket, project, environment, priority and status are required when a person saves", async () => {
  for (const col of ["ticket_id", "project_id", "environment", "priority", "status"])
    expect(await code(w.a.client.from("work_entries").insert(draft(w, { [col]: null })))).toBe("23514");
});

test("an imported row with blanks stays editable inline, but filled columns cannot be cleared", async () => {
  const id = await seedEntry(draft(w, { ticket_id: null, project_id: null, environment: null, status: null }));
  expect((await rows(w.a.client.from("work_entries").update({ status: "Done", actual_hours: 2 }).eq("id", id).select())).length).toBe(1);
  expect(await code(w.a.client.from("work_entries").update({ status: null }).eq("id", id))).toBe("23514");
});

test("an imported task may have no priority, and a person can fill it but not clear it", async () => {
  const id = await seedEntry(draft(w, { priority: null }));
  expect((await get(id)).priority).toBeNull();
  expect((await rows(w.a.client.from("work_entries").update({ actual_hours: 3 }).eq("id", id).select())).length).toBe(1);
  expect((await rows(w.a.client.from("work_entries").update({ priority: "High" }).eq("id", id).select())).length).toBe(1);
  expect(await code(w.a.client.from("work_entries").update({ priority: null }).eq("id", id))).toBe("23514");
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
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { actual_hours: "NaN" })))).toBe("23514");
  expect(await code(w.a.client.from("work_entries").insert(draft(w, { est_hours: "Infinity" })))).toBe("23514");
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
  expect(await code(w.b.client.from("tickets").insert({ team_id: w.team, code: "mob-211", created_by: w.mB }))).toBe("23505");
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

test("save_inline_edits changes only the columns that are sent, and refuses bad values and duplicates", async () => {
  const id = await add(w.a, draft(w, { actual_hours: 2 }));
  await w.a.client.rpc("save_inline_edits", { p_edits: [{ id, status: "Done" }] });
  expect(await get(id)).toMatchObject({ status: "Done", actual_hours: 2 });
  await w.a.client.rpc("save_inline_edits", { p_edits: [{ id, actual_hours: 3 }] });
  expect(await get(id)).toMatchObject({ status: "Done", actual_hours: 3 });
  expect(await code(w.a.client.rpc("save_inline_edits", { p_edits: [{ id, actual_hours: 4 }, { id, status: "Blocked" }] }))).toBe("23514");
  expect(await get(id)).toMatchObject({ status: "Done", actual_hours: 3 });
  expect(await code(w.a.client.rpc("save_inline_edits", { p_edits: [{ id, actual_hours: "NaN" }] }))).toBe("23514");
  expect((await get(id)).actual_hours).toBe(3);
});

test("a member who neither made a ticket nor works on it cannot delete it", async () => {
  const t = await seedTicket(w.team, w.mA, "DEL-1");
  expect(await rows(w.b.client.from("tickets").delete().eq("id", t).select())).toEqual([]);
  expect((await rows(service.from("tickets").select("id").eq("id", t))).length).toBe(1);
});

test("a removed member who is still signed in cannot add a task", async () => {
  const u = await newUser("hana"); const m = await seedMember(w.team, { user: u, name: "hana", active: false });
  expect(await code(u.client.from("work_entries").insert(draft(w, { owner_id: m })))).toBe("42501");
  expect(await code(w.c.client.from("work_entries").insert(draft(w)))).toBe("42501");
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
