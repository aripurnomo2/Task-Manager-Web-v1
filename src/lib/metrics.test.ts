import { describe, expect, it } from "vitest";
import type { Sprint } from "./planning";
import type { Task } from "./work";
import {
  countable, pct, statusCounts, sprintsInMonth, sumHours, utilTone, utilization, verdict, weekdaysInMonth,
} from "./metrics";

let n = 0;
function task(o: Partial<Task> = {}): Task {
  n += 1;
  return {
    id: `t${n}`, sprintId: "s1", track: "qa", ownerId: "m1",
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
const tasks = (total: number, done: number) =>
  Array.from({ length: total }, (_, i) => task({ status: i < done ? "Done" : "To Do" }));

describe("countable and sums", () => {
  it("drops OffDay tasks", () => {
    const off = task({ isOffDay: true });
    const real = task();
    expect(countable([off, real])).toEqual([real]);
  });
  it("sums hours with nulls as 0", () => {
    const list = [task({ estHours: 2 }), task({ estHours: null }), task({ estHours: 1.5 })];
    expect(sumHours(list, "estHours")).toBe(3.5);
    expect(sumHours(list, "actualHours")).toBe(0);
  });
});

describe("statusCounts", () => {
  it("counts in status order, skips OffDay and absent statuses", () => {
    const list = [
      task({ status: "Blocked" }), task({ status: "Done" }), task({ status: "Done" }),
      task({ status: null }), task({ status: "Done", isOffDay: true }),
    ];
    expect(statusCounts(list)).toEqual([
      { status: "Blocked", count: 1 }, { status: "Done", count: 2 }, { status: null, count: 1 },
    ]);
  });
});

describe("pct", () => {
  it("rounds to a whole percent", () => {
    expect(pct(0.4348)).toBe("43%");
    expect(pct(1)).toBe("100%");
  });
});

describe("verdict", () => {
  it("is Not started before the start", () => {
    const v = verdict(sprint(), tasks(2, 0), "2026-11-30");
    expect(v.word).toBe("Not started");
    expect(v.sentence).toBe("2 tasks are planned. The sprint starts 1 Dec.");
    expect(v.elapsed).toBe(0);
  });
  it("says one task is planned", () => {
    expect(verdict(sprint(), tasks(1, 0), "2026-11-30").sentence).toBe("1 task is planned. The sprint starts 1 Dec.");
  });
  it("has no tasks yet before and after the start", () => {
    const before = verdict(sprint(), [], "2026-11-30");
    expect([before.word, before.sentence]).toEqual(["No tasks yet", "The sprint starts 1 Dec."]);
    const after = verdict(sprint(), [], "2026-12-02");
    expect([after.word, after.sentence]).toEqual(["No tasks yet", "Add the first task to start tracking."]);
    expect(after.workP).toBe(0);
    expect(after.tone).toBeNull();
  });
  it("does not ask for a first task in a closed sprint", () => {
    const v = verdict(sprint({ closed: true }), [], "2026-12-02");
    expect([v.word, v.sentence]).toEqual(["No tasks yet", "Sprint7 is closed."]);
  });
  it("is On track when work keeps up", () => {
    const v = verdict(sprint(), tasks(4, 2), "2026-12-14");
    expect(v.word).toBe("On track");
    expect(v.tone).toBe("good");
    expect(v.sentence).toBe("50% of tasks are done after 43% of the working days.");
    expect([v.elapsed, v.total, v.done, v.count]).toEqual([10, 23, 2, 4]);
  });
  it("is Behind when work lags", () => {
    const v = verdict(sprint(), tasks(4, 1), "2026-12-14");
    expect(v.word).toBe("Behind");
    expect(v.tone).toBe("behind");
    expect(v.sentence).toBe("43% of the working days are used and 25% of tasks are done.");
  });
  it("is Sprint ended after the end", () => {
    const v = verdict(sprint(), tasks(4, 2), "2027-01-05");
    expect(v.word).toBe("Sprint ended");
    expect(v.sentence).toBe("50% of tasks were done.");
    expect(v.tone).toBeNull();
  });
  it("treats a closed sprint as elapsed and names it", () => {
    const v = verdict(sprint({ closed: true }), tasks(4, 2), "2026-12-02");
    expect(v.elapsed).toBe(23);
    expect(v.word).toBe("Sprint ended");
    expect(v.sentence).toMatch(/ Sprint7 is closed\.$/);
  });
  it("ignores OffDay tasks in the count", () => {
    const list = [...tasks(2, 1), task({ isOffDay: true, status: "Done" })];
    const v = verdict(sprint(), list, "2026-12-14");
    expect([v.count, v.done]).toEqual([2, 1]);
  });
});

describe("utilization", () => {
  it("is 0 when nothing is available", () => {
    expect(utilization(10, 0)).toBe(0);
    expect(utilization(5, 10)).toBe(0.5);
  });
  it("picks the tone at the edges", () => {
    expect(utilTone(1.01)).toEqual({ cls: "blocked", word: "Overloaded" });
    expect(utilTone(1).word).toBe("Optimal");
    expect(utilTone(0.7).word).toBe("Optimal");
    expect(utilTone(0.69)).toEqual({ cls: "progress", word: "Underutilized" });
  });
  it("picks the tone from the rounded percent it prints", () => {
    const cases: Array<[number, string, string]> = [
      [160.5 / 160, "100%", "Optimal"],
      [160.64 / 160, "100%", "Optimal"],
      [160.8 / 160, "101%", "Overloaded"],
      [111.2 / 160, "70%", "Optimal"],
      [111.04 / 160, "69%", "Underutilized"],
    ];
    for (const [u, shown, word] of cases) expect([pct(u), utilTone(u).word]).toEqual([shown, word]);
  });
});

describe("sprintsInMonth", () => {
  const straddle = sprint({ id: "w", track: "automation", startDate: "2026-12-29", endDate: "2027-01-02", capacityMonth: "2026-12-01" });
  const early = sprint({ id: "a", startDate: "2026-12-01" });
  const late = sprint({ id: "b", startDate: "2026-12-15" });
  it("counts a straddling sprint in December only, newest start first", () => {
    expect(sprintsInMonth([early, straddle, late], "2026-12-01").map((s) => s.id)).toEqual(["w", "b", "a"]);
    expect(sprintsInMonth([straddle], "2027-01-01")).toEqual([]);
  });
});

describe("weekdaysInMonth", () => {
  it("counts Monday to Friday days", () => {
    expect(weekdaysInMonth("2026-12-01")).toBe(23);
    expect(weekdaysInMonth("2027-02-01")).toBe(20);
  });
});
