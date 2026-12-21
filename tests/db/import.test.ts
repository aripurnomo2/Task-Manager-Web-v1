import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { planImport } from "../../scripts/import/plan.ts";
import { expectedTotals } from "../../scripts/import/proof.ts";
import { importSql, inviteCode, proofSql } from "../../scripts/import/sql.ts";
import type { RawRow } from "../../scripts/import/types.ts";
import { autoRow, book, config, qaRow } from "../import/rows.ts";
import { newUser, rows, service, uniqueEmail } from "./helpers";

// Every run starts the Supabase CLI, which takes seconds on a busy machine.
vi.setConfig({ testTimeout: 90_000 });

const env = { ...process.env, DO_NOT_TRACK: "1", SUPABASE_TELEMETRY_DISABLED: "1" };

/** Runs a generated file the way the README says, and returns the rows, or throws what the CLI printed. */
function run(sql: string): any[] {
  const file = join(mkdtempSync(join(tmpdir(), "qa-import-sql-")), "file.sql");
  writeFileSync(file, sql);
  try {
    const out = execFileSync("npx", ["--silent", "supabase", "db", "query", "-f", file, "-o", "json"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const parsed = out.includes("{") ? JSON.parse(out.slice(out.search(/[[{]/))) : [];
    return Array.isArray(parsed) ? parsed : (parsed.rows ?? []);
  } catch (e) {
    const { stdout = "", stderr = "", message } = e as { stdout?: string; stderr?: string; message: string };
    throw new Error(`${stdout}${stderr}` || message, { cause: e });
  }
}

const nasty = "O'Brien $$ $data$ $import$ \\ \"q\" 😀\nsecond line";
const sheet: RawRow[] = [
  qaRow({ sprint: "Sprint6", start: "2026-11-02", end: null }),
  qaRow({ ticket: "BILL-2", notes: `${nasty}\u0000`, linkText: "Refund's \"email\"", linkUrl: "https://example.com/2" }),
  qaRow({ member: "Eka Test", project: "OffDay", ticket: "", est: 8, actual: 8, environment: "" }),
  qaRow({ member: "Eka Test", project: "", ticket: "", environment: "", priority: "", est: null, actual: 0.1 }),
  qaRow({ member: "Eka Test", project: "Automation Test", ticket: "AUTO-5", start: "2026-12-04", end: null, actual: 0.2 }),
  autoRow(),
];

function setup(name: string) {
  const team = `${name} ${uniqueEmail("t")}`, adminEmail = uniqueEmail("dina"), code = inviteCode();
  const raw = book(sheet, { capacity: [{ row: 2, member: "Dina Test", workingDays: 23, hoursPerDay: 6.4, leaveDays: null }] });
  const plan = planImport(raw, config({ adminEmail })), expected = expectedTotals(raw, plan, {});
  const options = { teamName: team, adminEmail, inviteCode: code };
  return { team, adminEmail, code, plan, expected, options, sql: importSql(plan, expected, options) };
}
const teamId = async (name: string) => (await rows(service.from("teams").select("id").eq("name", name)))[0]?.id as string | undefined;

test("the workbook arrives as planned, and the proof agrees", async () => {
  const s = setup("Arrives");
  run(s.sql);
  const team = await teamId(s.team);
  const of = (table: string, columns: string) => rows(service.from(table).select(columns).eq("team_id", team));

  expect((await of("team_members", "name, is_admin, is_member, active, profile_id")).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: "Dina Test", is_admin: true, is_member: true, active: true, profile_id: null },
    { name: "Eka Test", is_admin: false, is_member: true, active: true, profile_id: null },
  ]);
  const sprints = (await of("sprints", "track, name, start_date, end_date, default_working_days, is_active, closed_at, capacity_month")).sort((a, b) => (a.track + a.start_date).localeCompare(b.track + b.start_date));
  expect(sprints.map((x) => [x.track, x.name, x.start_date, x.end_date, x.default_working_days, x.is_active, x.closed_at !== null, x.capacity_month])).toEqual([
    ["automation", "Sprint7", "2026-12-01", "2026-12-11", 9, false, false, "2026-12-01"],
    ["automation", "Auto-Sprint1", "2026-12-14", "2026-12-18", 5, true, false, "2026-12-01"],
    ["qa", "Sprint6", "2026-11-01", "2026-11-30", 21, false, true, "2026-11-01"],
    ["qa", "Sprint7", "2026-12-01", "2026-12-31", 23, true, false, "2026-12-01"],
  ]);
  expect((await of("team_sprint_settings", "track, length_count, length_unit")).sort((a, b) => a.track.localeCompare(b.track)))
    .toEqual([{ track: "automation", length_count: 1, length_unit: "weeks" }, { track: "qa", length_count: 1, length_unit: "months" }]);
  expect((await of("projects", "name, tracks, ticket_prefixes")).sort((a, b) => a.name.localeCompare(b.name))).toEqual([
    { name: "Automation Test", tracks: ["automation"], ticket_prefixes: ["AUTO"] },
    { name: "Billing", tracks: ["qa"], ticket_prefixes: ["BILL"] },
    { name: "OffDay", tracks: ["qa", "automation"], ticket_prefixes: [] },
  ]);
  expect(await of("capacity", "month, working_days, hours_per_day, leave_days")).toEqual([{ month: "2026-12-01", working_days: 23, hours_per_day: 6.4, leave_days: 0 }]);

  const tasks = (await of("work_entries", "track, environment, priority, status, est_hours, actual_hours, notes, links, created_at, updated_at, tickets(code, title, url), projects(name), team_members(name), sprints(name)"))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  expect(tasks.map((t) => [t.sprints.name, t.team_members.name, t.tickets?.code ?? null, t.projects?.name ?? null, t.priority, t.est_hours, t.actual_hours])).toEqual([
    ["Sprint6", "Dina Test", "BILL-1", "Billing", "High", 4, 3],
    ["Sprint7", "Dina Test", "BILL-2", "Billing", "High", 4, 3],
    ["Sprint7", "Eka Test", null, "OffDay", "High", 0, 0],
    ["Sprint7", "Eka Test", null, null, null, null, 0.1],
    ["Sprint7", "Eka Test", "AUTO-5", "Automation Test", "High", 4, 0.2],
    ["Auto-Sprint1", "Eka Test", "AUTO-5", "Automation Test", "High", 4, 3],
  ]);
  expect(tasks[1]).toMatchObject({ notes: nasty, tickets: { title: "Refund's \"email\"", url: "https://example.com/2" } });
  expect(new Set(tasks.map((t) => t.created_at)).size).toBe(6);
  expect(tasks.every((t) => new Date(t.created_at) < new Date() && t.updated_at === t.created_at)).toBe(true);

  expect(run(proofSql(s.plan, s.expected, s.team))).toEqual([
    { sprint: "Sprint6", person: "Dina Test", sheet_tasks: 1, app_tasks: 1, sheet_estimate: 4, app_estimate: 4, sheet_actual: 3, app_actual: 3, ok: true },
    { sprint: "Sprint7", person: "Dina Test", sheet_tasks: 1, app_tasks: 1, sheet_estimate: 4, app_estimate: 4, sheet_actual: 3, app_actual: 3, ok: true },
    { sprint: "Sprint7", person: "Eka Test", sheet_tasks: 3, app_tasks: 3, sheet_estimate: 8, app_estimate: 8, sheet_actual: 3.3, app_actual: 3.3, ok: true },
  ].map((r) => expect.objectContaining(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "number" ? expect.toSatisfy((x) => Number(x) === v) : v])))));
});

test("one wrong total, or a person too many or too few, cancels everything", async () => {
  const s = setup("Cancelled");
  const wrong = s.expected.map((t, i) => (i === 0 ? { ...t, actual: t.actual + 1 } : t));
  expect(() => run(importSql(s.plan, wrong, s.options))).toThrow("Import cancelled: 1 of 3 totals differ (Sprint6)");
  expect(() => run(importSql(s.plan, s.expected.slice(1), s.options))).toThrow("Import cancelled: 1 of 3 totals differ (Sprint6)");
  expect(() => run(importSql(s.plan, [...s.expected, { label: "Sprint7", member: "Fajar Test", tasks: 1, est: 0, actual: 0 }], s.options))).toThrow("Import cancelled: 1 of 4 totals differ (Sprint7)");
  expect(await teamId(s.team)).toBeUndefined();
});

test("a task that would lose its ticket on the way cancels everything", async () => {
  const s = setup("Lost");
  const plan = { ...s.plan, tickets: s.plan.tickets.slice(1) };
  expect(() => run(importSql(plan, s.expected, s.options))).toThrow("Import cancelled: some rows did not arrive as planned");
  expect(await teamId(s.team)).toBeUndefined();
});

test("a second run changes nothing", async () => {
  const s = setup("Twice");
  run(s.sql);
  expect(() => run(s.sql)).toThrow("already exists");
  expect(await rows(service.from("teams").select("id").eq("name", s.team))).toHaveLength(1);
  expect(await rows(service.from("work_entries").select("id").eq("team_id", await teamId(s.team)))).toHaveLength(6);
});

test("the invited admin signs in, sees every task and links the next person", async () => {
  const s = setup("Admin");
  run(s.sql);
  expect(s.code).toMatch(/^[A-Z0-9]{12}$/);
  const dina = await newUser("dina", { email: s.adminEmail });
  const accepted = await dina.client.rpc("accept_invite", { p_code: s.code });
  expect(accepted.error).toBeNull();
  const team = await teamId(s.team);
  expect(await rows(dina.client.from("work_entries").select("id").eq("team_id", team))).toHaveLength(6);
  const own = (await rows(dina.client.from("work_entries").select("id, tickets!inner(code)").eq("team_id", team).eq("tickets.code", "BILL-2")))[0];
  expect(await rows(dina.client.from("work_entries").update({ actual_hours: 5 }).eq("id", own.id).select("id"))).toHaveLength(1);
  const eka = (await rows(dina.client.from("team_members").select("id").eq("team_id", team).eq("name", "Eka Test")))[0];
  const linked = await dina.client.rpc("create_invite", { p_team: team, p_name: "Eka Test", p_email: uniqueEmail("eka"), p_member: eka.id });
  expect(linked.error).toBeNull();
});
