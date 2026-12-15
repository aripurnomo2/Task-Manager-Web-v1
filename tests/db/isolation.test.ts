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
