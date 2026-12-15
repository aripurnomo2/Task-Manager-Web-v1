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
  expect(await code(w.b.client.from("capacity").insert(cap(w.mB, "2026-12-01", { hours_per_day: "NaN" })))).toBe("23514");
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
