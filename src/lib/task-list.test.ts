import { describe, expect, it } from "vitest";
import type { Owner, Task } from "./work";
import {
  EMPTY_FILTERS, SORTS, STATUS_ORDER, criteriaOf, filterTasks, groupByTicket, hasFilters, matchTasks, moreFilterCount,
  resultText, sortTasks, startsOpen, statusGroups, weekGroups, type Filters, type ListCtx,
} from "./task-list";

const owners = new Map<string, Owner>([
  ["m1", { memberId: "m1", name: "Dina", isYou: true, isMember: true, active: true }],
  ["m2", { memberId: "m2", name: "Eka", isYou: false, isMember: true, active: true }],
]);
const ctx: ListCtx = { myId: "m1", owners, sprintNames: new Map([["s1", "Sprint 12"]]) };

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
const f = (o: Partial<Filters>): Filters => ({ ...EMPTY_FILTERS, ...o });
const ids = (l: Task[]) => l.map((t) => t.id);

describe("filterTasks", () => {
  const a = task({ id: "a", ownerId: "m1", environment: "Prod" });
  const b = task({ id: "b", ownerId: "m2", environment: "Prod" });
  const c = task({ id: "c", ownerId: "m1", environment: "Dev", status: "Done", projectName: "Payments", projectId: "p2" });
  const d = task({ id: "d", ticketId: null, ticketCode: null, ticketTitle: null, projectId: null, projectName: null, environment: null, priority: null, status: null });
  const all = [a, b, c, d];

  it("matches every word across owner and environment", () => {
    expect(ids(filterTasks(all, f({ search: "dina prod" }), ctx))).toEqual(["a"]);
  });
  it("matches project and status", () => {
    expect(ids(filterTasks(all, f({ search: "payments done" }), ctx))).toEqual(["c"]);
  });
  it("finds a task with no status by 'no status' and keeps imported rows", () => {
    expect(ids(filterTasks(all, f({ search: "no status" }), ctx))).toEqual(["d"]);
    expect(filterTasks(all, EMPTY_FILTERS, ctx)).toHaveLength(4);
  });
  it("searches sprint name, title and notes", () => {
    expect(filterTasks(all, f({ search: "sprint 12 invoice" }), ctx)).toHaveLength(3);
    expect(ids(filterTasks([task({ id: "x", notes: "retest after deploy" })], f({ search: "RETEST" }), ctx))).toEqual(["x"]);
  });
  it("filters by member, mine, status, project, env, priority", () => {
    expect(ids(filterTasks(all, f({ memberId: "m2" }), ctx))).toEqual(["b"]);
    expect(ids(filterTasks(all, f({ onlyMine: true, environment: "Dev" }), ctx))).toEqual(["c"]);
    expect(ids(filterTasks(all, f({ status: "Done" }), ctx))).toEqual(["c"]);
    expect(ids(filterTasks(all, f({ projectId: "p2" }), ctx))).toEqual(["c"]);
    expect(ids(filterTasks(all, f({ priority: "Medium" }), ctx))).toEqual(["a", "b", "c"]);
  });
  it("filters by dates and drops tasks without a start", () => {
    const l = [task({ id: "e", startDate: "2026-12-10" }), task({ id: "g", startDate: "2026-12-20" }), task({ id: "h" })];
    expect(ids(filterTasks(l, f({ from: "2026-12-15" }), ctx))).toEqual(["g"]);
    expect(ids(filterTasks(l, f({ to: "2026-12-15" }), ctx))).toEqual(["e"]);
  });
  it("keeps Done without actual hours", () => {
    const l = [task({ id: "i", status: "Done", actualHours: null }), task({ id: "j", status: "Done", actualHours: 0 }), task({ id: "k", actualHours: null })];
    expect(ids(filterTasks(l, f({ doneNoActual: true }), ctx))).toEqual(["i"]);
  });
});

describe("matchTasks", () => {
  const ANY = criteriaOf(EMPTY_FILTERS, "m1");
  const dev = task({ id: "dev" });
  const prod = task({ id: "prod", environment: "Prod", ownerId: "m2", status: "Done" });
  const bare = task({ id: "bare", environment: null, priority: null, status: null });
  const off = task({ id: "off", isOffDay: true, environment: null });
  const all = [dev, prod, bare, off];

  it("keeps everything by default, off days included", () => {
    expect(ids(matchTasks(all, ANY, ctx))).toEqual(["dev", "prod", "bare", "off"]);
  });
  it("matches any of several values, and '' matches a missing one", () => {
    expect(ids(matchTasks(all, { ...ANY, environments: ["Prod", ""] }, ctx))).toEqual(["prod", "bare", "off"]);
    expect(ids(matchTasks(all, { ...ANY, statuses: ["Done", ""] }, ctx))).toEqual(["prod", "bare"]);
    expect(ids(matchTasks(all, { ...ANY, priorities: [""] }, ctx))).toEqual(["bare"]);
    expect(matchTasks(all, { ...ANY, memberIds: [] }, ctx)).toEqual([]);
  });
  it("drops off days when they are not wanted", () => {
    expect(ids(matchTasks(all, { ...ANY, offDays: false }, ctx))).toEqual(["dev", "prod", "bare"]);
  });
  it("turns list filters into criteria", () => {
    expect(criteriaOf(f({ memberId: "m2", status: "Done", environment: "Prod", priority: "High" }), "m1"))
      .toMatchObject({ memberIds: ["m2"], statuses: ["Done"], environments: ["Prod"], priorities: ["High"] });
    expect(criteriaOf(f({ onlyMine: true }), "m1").memberIds).toEqual(["m1"]);
    expect(criteriaOf(f({ onlyMine: true, memberId: "m2" }), "m1").memberIds).toEqual([]);
  });
});

describe("filter counts", () => {
  it("counts More filters only", () => {
    expect(moreFilterCount(EMPTY_FILTERS)).toBe(0);
    expect(moreFilterCount(f({ search: "x", memberId: "m1", status: "Done", projectId: "p", environment: "Dev", priority: "Low", from: "a", to: "b", onlyMine: true, doneNoActual: true }))).toBe(7);
  });
  it("hasFilters ignores sort", () => {
    expect(hasFilters(f({ sort: "oldest" }))).toBe(false);
    expect(hasFilters(f({ search: "x" }))).toBe(true);
    expect(hasFilters(f({ memberId: "m1" }))).toBe(true);
    expect(hasFilters(f({ status: "Done" }))).toBe(true);
    expect(hasFilters(f({ onlyMine: true }))).toBe(true);
  });
});

describe("sortTasks", () => {
  it("has the exact labels", () => {
    expect(SORTS.map((s) => s.label)).toEqual([
      "Newest added", "Oldest added", "Start date, latest first", "Priority, high first",
      "Status, blocked first", "Owner, A to Z", "Ticket, A to Z",
    ]);
  });
  const a = task({ id: "a", startDate: "2026-12-01", priority: "Low", status: "Done", ownerId: "m2", ticketCode: "BILL-9" });
  const b = task({ id: "b", startDate: "2026-12-09", priority: "High", status: "Blocked", ownerId: "m1", ticketCode: "AUTO-100" });
  const c = task({ id: "c", startDate: null, priority: null, status: null, ownerId: "m1", ticketCode: null });
  const l = [a, b, c];
  it("sorts by each key", () => {
    expect(ids(sortTasks(l, "newest", ctx))).toEqual(["c", "b", "a"]);
    expect(ids(sortTasks(l, "oldest", ctx))).toEqual(["a", "b", "c"]);
    expect(ids(sortTasks(l, "start", ctx))).toEqual(["b", "a", "c"]);
    expect(ids(sortTasks(l, "priority", ctx))).toEqual(["b", "a", "c"]);
    expect(ids(sortTasks(l, "status", ctx))).toEqual(["b", "a", "c"]);
    expect(ids(sortTasks(l, "owner", ctx))).toEqual(["c", "b", "a"]);
    expect(ids(sortTasks(l, "ticket", ctx))).toEqual(["b", "a", "c"]);
  });
  it("does not mutate the input", () => {
    const copy = [...l];
    sortTasks(l, "oldest", ctx);
    expect(l).toEqual(copy);
  });
});

describe("groupByTicket", () => {
  it("groups by ticket at the first task, with off-day and no-ticket blocks", () => {
    const l = [
      task({ id: "a", ticketId: "k1", projectName: "Billing", ticketUrl: "https://example.com/1", links: ["https://example.com/1", "https://example.com/2"] }),
      task({ id: "o", ticketId: null, ticketCode: null, ticketTitle: null, isOffDay: true, projectName: "OffDay" }),
      task({ id: "b", ticketId: "k2", ticketCode: "AUTO-100", ticketTitle: "Nightly run", projectName: "Auto" }),
      task({ id: "c", ticketId: "k1", projectName: "Payments" }),
      task({ id: "n", ticketId: null, ticketCode: null, ticketTitle: null, projectName: null }),
      task({ id: "o2", ticketId: null, ticketCode: null, ticketTitle: null, isOffDay: true, projectName: "OffDay" }),
    ];
    const blocks = groupByTicket(l);
    expect(blocks.map((b) => [b.kind, ids(b.tasks)])).toEqual([
      ["ticket", ["a", "c"]], ["offday", ["o", "o2"]], ["ticket", ["b"]], ["noticket", ["n"]],
    ]);
    expect(blocks[0]).toMatchObject({ code: "BILL-2145", title: "Invoice total", projects: ["Billing", "Payments"], links: ["https://example.com/1", "https://example.com/2"] });
  });
});

describe("weekGroups", () => {
  // 15 Dec 2025 is a Monday.
  const l = [
    task({ id: "a", startDate: "2025-12-09" }), task({ id: "b", startDate: "2025-12-17" }),
    task({ id: "c" }), task({ id: "d", startDate: "2025-12-15" }), task({ id: "e", startDate: "2025-12-12" }),
  ];
  it("groups by Monday, newest first, no start last", () => {
    const g = weekGroups(l, "newest");
    expect(g.map((x) => x.label)).toEqual(["Week of 15 Dec to 19 Dec", "Week of 8 Dec to 12 Dec", "No start date"]);
    expect(g.map((x) => ids(x.tasks))).toEqual([["b", "d"], ["a", "e"], ["c"]]);
  });
  it("puts a Sunday in the week before", () => {
    expect(weekGroups([task({ startDate: "2025-12-14" })], "newest")[0].label).toBe("Week of 8 Dec to 12 Dec");
  });
  it("reverses for oldest, keeping no start last", () => {
    expect(weekGroups(l, "oldest").map((x) => x.label)).toEqual(["Week of 8 Dec to 12 Dec", "Week of 15 Dec to 19 Dec", "No start date"]);
  });
});

describe("statusGroups", () => {
  it("orders groups, omits empty, newest first inside", () => {
    expect(STATUS_ORDER).toEqual(["Blocked", "In Progress", "To Do", "Pending", "Done", null]);
    const l = [task({ id: "a", status: "Done" }), task({ id: "b", status: null }), task({ id: "c", status: "Done" }), task({ id: "d", status: "Blocked" })];
    const g = statusGroups(l);
    expect(g.map((x) => x.status)).toEqual(["Blocked", "Done", null]);
    expect(ids(g[1].tasks)).toEqual(["c", "a"]);
  });
});

describe("resultText", () => {
  const mine = (id: string) => task({ id, ownerId: "m1" });
  it("counts tasks and tickets", () => {
    expect(resultText([task({ ownerId: "m1" })], 1, false, { ...ctx, myId: "zz" })).toBe("1 task in 1 ticket, all by Dina");
    const many = Array.from({ length: 12 }, (_, i) => task({ ownerId: i % 2 ? "m1" : "m2", ticketId: `k${i % 5}`, ticketCode: `BILL-${i % 5}` }));
    expect(resultText(many, 12, false, ctx)).toBe("12 tasks in 5 tickets");
  });
  it("adds all by you and filtered from", () => {
    const l = [task({ id: "a", ticketId: "k1" }), task({ id: "b", ticketId: "k1" }), task({ id: "c", ticketId: "k2", ticketCode: "AUTO-100" })];
    expect(resultText(l, 40, true, ctx)).toBe("3 tasks in 2 tickets, all by you, filtered from 40");
  });
  it("names another single owner and counts off-day and no-ticket blocks", () => {
    const l = [
      task({ ownerId: "m2" }),
      task({ ownerId: "m2", ticketId: null, ticketCode: null, isOffDay: true }),
      task({ ownerId: "m2", ticketId: null, ticketCode: null }),
      task({ ownerId: "m2", ticketId: null, ticketCode: null }),
    ];
    expect(resultText(l, 4, false, ctx)).toBe("4 tasks in 3 tickets, all by Eka");
    expect(mine("x").ownerId).toBe("m1");
  });
});

describe("startsOpen", () => {
  const done = task({ id: "d1", status: "Done" });
  const todo = task({ id: "t1", status: "To Do" });
  const block = (tasks: Task[]) => groupByTicket(tasks)[0];
  it("follows the preference", () => {
    expect(startsOpen(block([done]), "all", new Set())).toBe(true);
    expect(startsOpen(block([todo]), "none", new Set())).toBe(false);
    expect(startsOpen(block([done]), "smart", new Set())).toBe(false);
    expect(startsOpen(block([done, todo]), "smart", new Set())).toBe(true);
    expect(startsOpen(block([task({ status: null })]), "smart", new Set())).toBe(true);
  });
  it("opens a block with a changed task", () => {
    expect(startsOpen(block([done]), "none", new Set(["d1"]))).toBe(true);
  });
});
