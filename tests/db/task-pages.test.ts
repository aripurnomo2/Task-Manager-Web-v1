// tests/db/task-pages.test.ts
import { randomBytes } from "node:crypto";
import { expect, test } from "vitest";
import { anonClient, rows, seedEntry, service, world, type World } from "./helpers";

// Codes are unique per run so the file can be rerun without a reset.
const uc = (prefix: string) => `${prefix}-${randomBytes(3).toString("hex").toUpperCase()}`;

const task = (w: World, over: object = {}) => ({
  ticket_code: "BILL-2145", title: null, url: null, sprint_id: w.sprint, track: "qa", project_id: w.general,
  environment: "Dev", priority: "Medium", status: "To Do", start_date: null, end_date: null,
  est_hours: null, actual_hours: null, links: [], notes: null, ...over,
});

const save = (u: World["a"], w: World, id: string | null, over: object = {}) =>
  u.client.rpc("save_task", { p_team: w.team, p_id: id, p_task: task(w, over) });

const ticketsOf = (w: World, c: string) =>
  rows(service.from("tickets").select("id,code,created_by,title,url").eq("team_id", w.team).ilike("code", c));

test("adds a task with a new ticket", async () => {
  const x = await world();
  const c = uc("BILL");
  const { data, error } = await save(x.a, x, null, { ticket_code: c });
  expect(error).toBeNull();
  const t = await ticketsOf(x, c);
  expect(t).toHaveLength(1);
  expect(t[0].created_by).toBe(x.mA);
  const e = await rows(service.from("work_entries").select("ticket_id,owner_id").eq("id", data));
  expect(e).toEqual([{ ticket_id: t[0].id, owner_id: x.mA }]);
});

test("reuses a ticket typed in another case", async () => {
  const x = await world();
  const c = uc("BILL");
  expect((await save(x.a, x, null, { ticket_code: c })).error).toBeNull();
  expect((await save(x.b, x, null, { ticket_code: ` ${c.toLowerCase()} ` })).error).toBeNull();
  const t = await ticketsOf(x, c);
  expect(t).toHaveLength(1);
  expect(t[0].code).toBe(c);
  expect(await rows(service.from("work_entries").select("id").eq("ticket_id", t[0].id))).toHaveLength(2);
});

test("two people adding the same new ticket at once get one ticket", async () => {
  const x = await world();
  const c = uc("AUTO");
  const [r1, r2] = await Promise.all([save(x.a, x, null, { ticket_code: c }), save(x.b, x, null, { ticket_code: c })]);
  expect(r1.error).toBeNull();
  expect(r2.error).toBeNull();
  const t = await ticketsOf(x, c);
  expect(t).toHaveLength(1);
  expect(await rows(service.from("work_entries").select("id").eq("ticket_id", t[0].id))).toHaveLength(2);
});

test("a refused task leaves no ticket", async () => {
  const x = await world();
  const c = uc("BILL");
  const { error } = await save(x.a, x, null, { ticket_code: c, sprint_id: x.closedSprint });
  expect(error).not.toBeNull();
  expect(await ticketsOf(x, c)).toEqual([]);
});

test("admin-only and other-team callers are refused", async () => {
  const x = await world();
  const c = uc("BILL");
  for (const u of [x.d, x.c]) {
    const { error } = await save(u, x, null, { ticket_code: c });
    expect(error?.code).toBe("42501");
  }
  expect(await ticketsOf(x, c)).toEqual([]);
  expect(await rows(service.from("work_entries").select("id").eq("team_id", x.team))).toEqual([]);
});

test("B cannot change A's task", async () => {
  const x = await world();
  const id = await seedEntry({ team_id: x.team, ticket_id: x.ticket, sprint_id: x.sprint, owner_id: x.mA, track: "qa", project_id: x.general, environment: "Dev", status: "To Do", notes: "mine" });
  const { error } = await save(x.b, x, id, { notes: "hijacked" });
  expect(error?.code).toBe("42501");
  expect(error?.message).toBe("A task could not be saved.");
  expect((await rows(service.from("work_entries").select("notes,owner_id").eq("id", id)))[0]).toEqual({ notes: "mine", owner_id: x.mA });
});

test("a saved task keeps its ticket", async () => {
  const x = await world();
  const id = await seedEntry({ team_id: x.team, ticket_id: x.ticket, sprint_id: x.sprint, owner_id: x.mA, track: "qa", project_id: x.general, environment: "Dev", status: "To Do" });
  const other = uc("BILL");
  const bad = await save(x.a, x, id, { ticket_code: other });
  expect(bad.error?.code).toBe("23514");
  expect(bad.error?.message).toBe("A saved task keeps its ticket.");
  expect(await ticketsOf(x, other)).toEqual([]);
  expect((await save(x.a, x, id, { ticket_code: "bill-2145", notes: "ok" })).error).toBeNull();
  expect((await rows(service.from("work_entries").select("ticket_id,notes").eq("id", id)))[0]).toEqual({ ticket_id: x.ticket, notes: "ok" });
});

test("an imported task without a ticket gets one on edit", async () => {
  const x = await world();
  const id = await seedEntry({ team_id: x.team, ticket_id: null, sprint_id: x.sprint, owner_id: x.mA, track: "qa", project_id: x.general, environment: "Dev", status: "To Do" });
  const c = uc("BILL");
  expect((await save(x.a, x, id, { ticket_code: c })).error).toBeNull();
  const t = await ticketsOf(x, c);
  expect(t).toHaveLength(1);
  expect((await rows(service.from("work_entries").select("ticket_id").eq("id", id)))[0].ticket_id).toBe(t[0].id);
});

test("title and link go to the ticket", async () => {
  const x = await world();
  const { error } = await save(x.b, x, null, { ticket_code: "BILL-2145", title: "Refund page", url: "https://example.com/BILL-2145" });
  expect(error).toBeNull();
  expect((await rows(service.from("tickets").select("title,url").eq("id", x.ticket)))[0]).toEqual({ title: "Refund page", url: "https://example.com/BILL-2145" });
});

test("an off day has no ticket", async () => {
  const x = await world();
  const off = { project_id: x.offDay, environment: null, status: "Done", est_hours: 0, actual_hours: 0 };
  const ok = await save(x.a, x, null, { ...off, ticket_code: null });
  expect(ok.error).toBeNull();
  const c = uc("BILL");
  const bad = await save(x.a, x, null, { ...off, ticket_code: c });
  expect(bad.error?.code).toBe("23514");
  expect(bad.error?.message).toBe("An off day has no ticket.");
  expect(await ticketsOf(x, c)).toEqual([]);
});

test("anon cannot call it", async () => {
  const x = await world();
  const { error } = await anonClient().rpc("save_task", { p_team: x.team, p_id: null, p_task: task(x) });
  expect(error?.code).toBe("42501");
});
