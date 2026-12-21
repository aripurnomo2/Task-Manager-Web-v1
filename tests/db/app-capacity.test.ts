import { beforeAll, describe, expect, it } from "vitest";
import { UserError } from "../../src/lib/errors";
import { latestHoursPerDay, listCapacity, listCapacityMonths, saveMyCapacity } from "../../src/lib/capacity";
import { rows, service, world, type World } from "./helpers";

const STALE = "This was changed by someone else, and the page now shows the latest version. Check it and try again.";
const OPEN = "2026-12-01";
const CLOSED = "2026-11-01";
let w: World;
beforeAll(async () => { w = await world(); });
const stored = (member: string, month: string) =>
  rows(service.from("capacity").select("working_days, hours_per_day, leave_days").eq("team_id", w.team).eq("member_id", member).eq("month", month));

describe("capacity module", () => {
  it("creates the row, then updates it in place, readable by a teammate", async () => {
    await saveMyCapacity(w.a.client, w.team, w.mA, OPEN, { workingDays: 20, hoursPerDay: 8, leaveDays: 2 });
    await saveMyCapacity(w.a.client, w.team, w.mA, OPEN, { workingDays: 21, hoursPerDay: 7.5, leaveDays: 1 });
    expect(await stored(w.mA, OPEN)).toEqual([{ working_days: 21, hours_per_day: 7.5, leave_days: 1 }]);
    expect(await listCapacity(w.b.client, w.team, OPEN)).toEqual([
      { memberId: w.mA, month: OPEN, workingDays: 21, hoursPerDay: 7.5, leaveDays: 1 },
    ]);
  });

  it("returns only the asked month and the latest hours per day", async () => {
    await saveMyCapacity(w.a.client, w.team, w.mA, "2027-01-01", { workingDays: 20, hoursPerDay: 6, leaveDays: 0 });
    expect((await listCapacity(w.b.client, w.team, "2027-01-01")).map((r) => r.month)).toEqual(["2027-01-01"]);
    expect(await latestHoursPerDay(w.a.client, w.team, w.mA)).toBe(6);
    expect(await latestHoursPerDay(w.b.client, w.team, w.mB)).toBeNull();
  });

  it("returns the rows of several months, by month", async () => {
    await saveMyCapacity(w.a.client, w.team, w.mA, "2027-02-01", { workingDays: 20, hoursPerDay: 8, leaveDays: 0 });
    await saveMyCapacity(w.a.client, w.team, w.mA, "2027-01-01", { workingDays: 20, hoursPerDay: 6, leaveDays: 0 });
    const rows = await listCapacityMonths(w.b.client, w.team, ["2027-02-01", "2027-01-01"]);
    expect(rows.map((r) => [r.month, r.hoursPerDay])).toEqual([["2027-01-01", 6], ["2027-02-01", 8]]);
    expect(await listCapacityMonths(w.b.client, w.team, [])).toEqual([]);
  });

  it("refuses Admin-only access with the stale message and writes nothing", async () => {
    await expect(saveMyCapacity(w.d.client, w.team, w.mD, OPEN, { workingDays: 20, hoursPerDay: 8, leaveDays: 0 }))
      .rejects.toThrow(new UserError(STALE));
    expect(await stored(w.mD, OPEN)).toEqual([]);
  });

  it("refuses a closed month, for a new row and for an existing one", async () => {
    await expect(saveMyCapacity(w.b.client, w.team, w.mB, CLOSED, { workingDays: 20, hoursPerDay: 8, leaveDays: 0 }))
      .rejects.toThrow(new UserError(STALE));
    expect(await stored(w.mB, CLOSED)).toEqual([]);
    await service.from("capacity").insert({ team_id: w.team, month: CLOSED, member_id: w.mB, working_days: 20, hours_per_day: 8, leave_days: 0 });
    await expect(saveMyCapacity(w.b.client, w.team, w.mB, CLOSED, { workingDays: 10, hoursPerDay: 5, leaveDays: 0 }))
      .rejects.toThrow(new UserError(STALE));
    expect(await stored(w.mB, CLOSED)).toEqual([{ working_days: 20, hours_per_day: 8, leave_days: 0 }]);
  });

  it("refuses leave above working days through friendlyError text", async () => {
    await expect(saveMyCapacity(w.b.client, w.team, w.mB, OPEN, { workingDays: 5, hoursPerDay: 8, leaveDays: 9 }))
      .rejects.toBeTruthy();
    expect(await stored(w.mB, OPEN)).toEqual([]);
  });
});
