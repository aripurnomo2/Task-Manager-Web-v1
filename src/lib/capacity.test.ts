import { describe, expect, it } from "vitest";
import type { Sprint } from "./planning";
import type { Task, Owner } from "./work";
import {
  capacityMonths, capacityTable, draftNumbers, monthOpen, readCapacityDraft, sprintsNote, type CapacityRow,
} from "./capacity";

let n = 0;
function task(o: Partial<Task> = {}): Task {
  n += 1;
  return {
    id: `t${n}`, sprintId: "s1", track: "qa", ownerId: "mA",
    ticketId: "k1", ticketCode: "BILL-2145", ticketTitle: "Invoice total", ticketUrl: null,
    projectId: "p1", projectName: "Billing", isOffDay: false,
    environment: "Dev", priority: "Medium", status: "To Do",
    startDate: null, endDate: null, estHours: null, actualHours: null,
    links: [], notes: null, createdAt: `2026-12-01T10:00:${String(n).padStart(2, "0")}Z`, ...o,
  };
}
function sprint(o: Partial<Sprint> = {}): Sprint {
  return {
    id: "s1", track: "qa", name: "Sprint7", startDate: "2026-12-01", endDate: "2026-12-31",
    workingDays: 23, isActive: true, closed: false, capacityMonth: "2026-12-01", ...o,
  };
}
const owners: Owner[] = [
  { memberId: "mA", name: "Ayu", isYou: true, isMember: true, active: true },
  { memberId: "mB", name: "Budi", isYou: false, isMember: true, active: true },
  { memberId: "mC", name: "Citra", isYou: false, isMember: true, active: true },
];
const row = (memberId: string, workingDays: number, hoursPerDay: number, leaveDays: number): CapacityRow =>
  ({ memberId, month: "2026-12-01", workingDays, hoursPerDay, leaveDays });

describe("capacityMonths and monthOpen", () => {
  it("lists distinct months plus today's, newest first", () => {
    const list = [
      sprint({ id: "a", capacityMonth: "2026-11-01" }), sprint({ id: "b", capacityMonth: "2026-12-01" }),
      sprint({ id: "c", capacityMonth: "2026-12-01", track: "automation" }),
    ];
    expect(capacityMonths(list, "2027-01-05")).toEqual(["2027-01-01", "2026-12-01", "2026-11-01"]);
    expect(capacityMonths(list, "2026-12-20")).toEqual(["2026-12-01", "2026-11-01"]);
  });
  it("mirrors capacity_month_open", () => {
    const closed = [sprint({ closed: true }), sprint({ id: "b", closed: true })];
    expect(monthOpen(closed, "2026-12-01")).toBe(false);
    expect(monthOpen([...closed, sprint({ id: "c", closed: false })], "2026-12-01")).toBe(true);
    expect(monthOpen(closed, "2027-02-01")).toBe(true);
  });
});

describe("readCapacityDraft and draftNumbers", () => {
  const ok = { workingDays: false, hoursPerDay: false, leaveDays: false };
  const fill = "Fill in working days, hours per day and leave days with numbers of 0 or more.";
  it("reads valid numbers", () => {
    expect(readCapacityDraft({ workingDays: "20", hoursPerDay: "8", leaveDays: "2" }, ok))
      .toEqual({ workingDays: 20, hoursPerDay: 8, leaveDays: 2 });
  });
  it("refuses empty, negative, unreadable and flagged fields", () => {
    const base = { workingDays: "20", hoursPerDay: "8", leaveDays: "2" };
    expect(readCapacityDraft({ ...base, leaveDays: "" }, ok)).toEqual({ error: fill });
    expect(readCapacityDraft({ ...base, hoursPerDay: "-1" }, ok)).toEqual({ error: fill });
    expect(readCapacityDraft({ ...base, workingDays: "abc" }, ok)).toEqual({ error: fill });
    expect(readCapacityDraft({ ...base, hoursPerDay: "" }, { ...ok, hoursPerDay: true })).toEqual({ error: fill });
  });
  it("refuses leave above working days", () => {
    expect(readCapacityDraft({ workingDays: "20", hoursPerDay: "8", leaveDays: "21" }, ok))
      .toEqual({ error: "Leave days cannot be more than working days." });
  });
  it("reads unreadable fields as 0 for live totals", () => {
    expect(draftNumbers({ workingDays: "abc", hoursPerDay: "7.5", leaveDays: "" }))
      .toEqual({ workingDays: 0, hoursPerDay: 7.5, leaveDays: 0 });
  });
});

describe("capacityTable", () => {
  const qa = sprint({ id: "q", name: "Sprint7" });
  const auto = sprint({ id: "au", track: "automation", name: "Sprint9", startDate: "2026-12-29", endDate: "2027-01-02", capacityMonth: "2026-12-01" });
  const jan = sprint({ id: "jn", name: "Sprint8", startDate: "2027-01-05", endDate: "2027-01-30", capacityMonth: "2027-01-01" });
  const sprints = [qa, auto, jan];
  const tasks = [
    task({ ownerId: "mA", sprintId: "q", status: "Done", estHours: 10, actualHours: 12 }),
    task({ ownerId: "mA", sprintId: "q", status: "To Do", estHours: 5 }),
    task({ ownerId: "mA", sprintId: "au", track: "automation", status: "Done", estHours: 4, actualHours: 6 }),
    task({ ownerId: "mA", sprintId: "q", status: "Done", isOffDay: true, estHours: 8, actualHours: 8 }),
    task({ ownerId: "mA", sprintId: "jn", status: "Done", estHours: 99, actualHours: 99 }),
    task({ ownerId: "mB", sprintId: "q", status: "Done", estHours: 3, actualHours: 3 }),
    task({ ownerId: "mC", sprintId: "q", status: "To Do", estHours: 2, actualHours: 1 }),
  ];
  const rows = [row("mA", 20, 8, 2), row("mB", 20, 8, 0)];
  const t = capacityTable("2026-12-01", sprints, tasks, rows, owners);

  it("counts only the sprints of the month", () => {
    expect(t.counted.map((s) => s.id).sort()).toEqual(["au", "q"]);
  });
  it("computes each line", () => {
    const a = t.lines[0];
    expect(a).toMatchObject({ memberId: "mA", name: "Ayu", isYou: true, available: 144, estimate: 19, actual: 18, remaining: 126, qaDone: "1 / 2", autoDone: "1 / 1" });
    expect(a.utilization).toBeCloseTo(18 / 144);
    expect(t.lines.map((l) => l.name)).toEqual(["Ayu", "Budi"]);
  });
  it("sums the team", () => {
    expect(t.team).toMatchObject({ available: 304, estimate: 22, actual: 21, remaining: 283, qaDone: "2 / 3", autoDone: "1 / 1" });
    expect(t.team.utilization).toBeCloseTo(21 / 304);
  });
  it("counts people", () => {
    expect(t.recorded).toBe(2);
    expect(t.people).toBe(3);
    expect(t.missing).toEqual(["Citra"]);
  });
  it("clamps available hours at 0 while leave days exceed working days", () => {
    const c = capacityTable("2026-12-01", sprints, tasks, [row("mA", 2, 8, 5), row("mB", 20, 8, 0)], owners);
    expect(c.lines[0]).toMatchObject({ memberId: "mA", available: 0, actual: 18, remaining: -18, utilization: 0 });
    expect(c.team).toMatchObject({ available: 160, actual: 21, remaining: 139 });
    expect(c.team.utilization).toBeCloseTo(21 / 160);
  });
  it("names an unknown member", () => {
    const u = capacityTable("2026-12-01", sprints, [], [row("zz", 20, 8, 0)], owners);
    expect(u.lines[0].name).toBe("Unknown person");
    expect(u.lines[0]).toMatchObject({ qaDone: "0 / 0", utilization: 0 });
  });
});

describe("sprintsNote", () => {
  it("names the sprints by type, oldest first", () => {
    const list = [
      sprint({ id: "1", name: "Sprint7" }),
      sprint({ id: "2", track: "automation", name: "Sprint8", startDate: "2026-12-14", endDate: "2026-12-18" }),
      sprint({ id: "3", track: "automation", name: "Sprint7", startDate: "2026-12-07", endDate: "2026-12-11" }),
    ];
    expect(sprintsNote(list, "2026-12-01"))
      .toBe("Estimate and actual count every task in the sprints of December 2026: QA task Sprint7 and automation Sprint7, Sprint8.");
  });
  it("says so when no sprint falls in the month", () => {
    expect(sprintsNote([], "2026-12-01")).toBe("No sprint falls in December 2026 yet, so there are no hours to count.");
  });
});
