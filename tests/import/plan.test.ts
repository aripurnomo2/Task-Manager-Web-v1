import { describe, expect, test } from "vitest";
import { planImport } from "../../scripts/import/plan.ts";
import { sprintDefs } from "../../scripts/import/sprints.ts";
import type { RawRow } from "../../scripts/import/types.ts";
import { autoRow, book, config, qaRow } from "./rows.ts";

const plan = (rows: RawRow[], c = {}, b = {}) => planImport(book(rows, b), config(c));
const kinds = (p: ReturnType<typeof plan>) => p.notices.map((n) => `${n.kind} @${n.row}`);
const id = "0123456789abcdef0123456789abcdef";

describe("sprints", () => {
  const defs = (qa: string[], automation: string[]) => sprintDefs([
    ...qa.map((name) => ({ track: "qa" as const, name, label: name })),
    ...automation.map((name) => ({ track: "automation" as const, name, label: "Sprint7" })),
  ]).map((s) => [s.track, s.name, s.start, s.end, s.workingDays, s.active ? "active" : s.closed ? "closed" : "open"]);

  test("the sprints of today's workbook", () => {
    expect(defs(["Sprint7", "Sprint1"], ["Sprint6", "Sprint7", "Auto-Sprint2", "Auto-Sprint1"])).toEqual([
      ["qa", "Sprint1", "2026-06-01", "2026-06-30", 22, "closed"],
      ["qa", "Sprint7", "2026-12-01", "2026-12-31", 23, "active"],
      ["automation", "Sprint6", "2026-11-01", "2026-11-30", 21, "closed"],
      ["automation", "Sprint7", "2026-12-01", "2026-12-11", 9, "open"],
      ["automation", "Auto-Sprint1", "2026-12-14", "2026-12-18", 5, "open"],
      ["automation", "Auto-Sprint2", "2026-12-21", "2026-12-25", 5, "active"],
    ]);
  });
  test("a newer workbook needs no change here", () => {
    expect(defs(["Sprint7", "Sprint8"], ["Auto-Sprint2", "Auto-Sprint3"])).toEqual([
      ["qa", "Sprint7", "2026-12-01", "2026-12-31", 23, "closed"],
      ["qa", "Sprint8", "2027-01-01", "2027-01-31", 21, "active"],
      ["automation", "Auto-Sprint2", "2026-12-21", "2026-12-25", 5, "open"],
      ["automation", "Auto-Sprint3", "2026-12-28", "2027-01-01", 5, "active"],
    ]);
  });
  test("a label nobody planned for stops the import with its place", () => {
    expect(() => plan([qaRow({ row: 5, sprint: "Week 3" })])).toThrow(/^Sprint_Backlog row 5: the sprint is not one the import knows$/);
    expect(() => plan([qaRow({ row: 5, sprint: "Sprint 9x" })])).toThrow("Sprint_Backlog row 5: the sprint is not one");
    expect(() => plan([autoRow({ row: 6, weekly: "Sprint A" })])).toThrow("Automation_backlog row 6: the weekly sprint is not one");
    expect(() => plan([autoRow({ row: 6 }), autoRow({ row: 9, sprint: "Sprint8" })]))
      .toThrow('"Auto-Sprint1" is under Sprint7 (Automation_backlog row 6) and Sprint8 (Automation_backlog row 9)');
  });
});

describe("who and what", () => {
  test("a row goes to its type of work, sprint and owner", () => {
    const p = plan([
      qaRow(), qaRow({ project: "automation test", ticket: "AUTO-1" }), qaRow({ project: "OffDay", ticket: "", est: 8, actual: null }), autoRow(), autoRow({ weekly: "" }),
    ]);
    expect(p.tasks.map((t) => [t.n, t.track, t.sprint, t.member, t.ticket, t.project])).toEqual([
      [0, "qa", "Sprint7", "Dina Test", "BILL-1", "Billing"],
      [1, "automation", "Sprint7", "Dina Test", "AUTO-1", "Automation Test"],
      [2, "qa", "Sprint7", "Dina Test", null, "OffDay"],
      [3, "automation", "Auto-Sprint1", "Eka Test", "AUTO-5", "Automation Test"],
      [4, "automation", "Sprint7", "Eka Test", "AUTO-5", "Automation Test"],
    ]);
    expect(p.projects).toEqual([
      { name: "Automation Test", tracks: ["automation"], prefixes: ["AUTO"] },
      { name: "Billing", tracks: ["qa"], prefixes: ["BILL"] },
      { name: "OffDay", tracks: ["qa", "automation"], prefixes: [] },
    ]);
  });
  test("other case and spaces are the same person, project and ticket", () => {
    const p = plan([qaRow(), qaRow({ member: "dina  test", project: "BILLING", ticket: "bill-1" })]);
    expect(p.members).toEqual([{ name: "Dina Test", admin: true, active: true }]);
    expect(p.tasks[1]).toMatchObject({ member: "Dina Test", project: "Billing", ticket: "BILL-1" });
    expect(p.tickets).toHaveLength(1);
  });
  test("two spellings of a project are merged as configured", () => {
    const p = plan([qaRow(), qaRow({ project: "Biling Portal", ticket: "BILL-2" })], { projectMerges: { "Biling Portal": "Billing" } });
    expect(p.projects.map((x) => x.name)).toEqual(["Billing", "OffDay"]);
    expect(kinds(p)).toEqual(["project merged @3"]);
  });
  test("a merge into Automation Test or OffDay brings the rules of that project", () => {
    const p = plan([qaRow({ project: "Automate" }), qaRow({ project: "Leave", ticket: "", est: 8, actual: 8 }), qaRow({ project: "Off-Day", ticket: "", est: null, actual: null })],
      { projectMerges: { Automate: "Automation Test", leave: "OffDay" } });
    expect(p.tasks.map((t) => [t.track, t.project, t.est])).toEqual([["automation", "Automation Test", 4], ["qa", "OffDay", 0], ["qa", "OffDay", 0]]);
    expect(kinds(p)).toEqual(["project merged @2", "project merged @3", "off day hours @3"]);
  });
  test("a config that does not fit the workbook stops the import without naming anyone", () => {
    expect(() => plan([qaRow()], { adminName: "Nobody" })).toThrow("config.json: adminName is not a person in the workbook");
    expect(() => plan([qaRow()], { inactive: ["Nobody"] })).toThrow("config.json: inactive has a name that is not in the workbook");
    expect(() => plan([qaRow()], { inactive: ["Dina Test"] })).toThrow("config.json: the admin cannot be inactive");
    for (const projectMerges of [{ Nothing: "Billing" }, { Billing: "Biling" }])
      expect(() => plan([qaRow()], { projectMerges })).toThrow("config.json: projectMerges has a project that is not in the workbook");
  });
  test("inactive people keep their tasks, and people with only a capacity row are added", () => {
    const p = plan([qaRow(), qaRow({ member: "Eka Test" })], { inactive: ["eka test"] },
      { capacity: [{ row: 2, member: "Dina Test", workingDays: 23, hoursPerDay: 6.4, leaveDays: null }, { row: 3, member: "Fajar Test", workingDays: 21, hoursPerDay: 7, leaveDays: 2 }] });
    expect(p.members).toEqual([{ name: "Dina Test", admin: true, active: true }, { name: "Eka Test", admin: false, active: false }, { name: "Fajar Test", admin: false, active: true }]);
    expect(p.capacity).toEqual([
      { month: "2026-12-01", member: "Dina Test", workingDays: 23, hoursPerDay: 6.4, leaveDays: 0 },
      { month: "2026-12-01", member: "Fajar Test", workingDays: 21, hoursPerDay: 7, leaveDays: 2 },
    ]);
  });
  test("a capacity row without numbers stops the import", () => {
    expect(() => plan([qaRow()], {}, { capacity: [{ row: 4, member: "Dina Test", workingDays: null, hoursPerDay: 7, leaveDays: 0 }] }))
      .toThrow("Capacity_Planning row 4: working days and hours per day must be numbers");
  });
});

describe("rows that need a rule", () => {
  test("no member: left out and listed", () => {
    const p = plan([qaRow(), qaRow({ member: "", est: null, actual: null }), qaRow({ member: "", est: 2, actual: null })]);
    expect([p.tasks.length, p.skipped.map((r) => r.row), kinds(p)]).toEqual([1, [3, 4], ["no member @3", "no member @4"]]);
    expect(p.notices.map((n) => n.detail)).toEqual(["estimate empty, actual empty", "estimate 2, actual empty"]);
  });
  test("no sprint: placed by its start date, or left out", () => {
    const p = plan([qaRow({ sprint: "Sprint2", start: "2026-07-02", end: null }), qaRow({ sprint: "", start: "2026-07-06", end: null, ticket: "BILL-2" }),
      qaRow({ sprint: "", start: null, end: null, ticket: "BILL-3" }), qaRow({ sprint: "", start: "2026-10-06", end: null, ticket: "BILL-4" })]);
    expect(p.tasks.map((t) => [t.ticket, t.sprint])).toEqual([["BILL-1", "Sprint2"], ["BILL-2", "Sprint2"]]);
    expect(kinds(p)).toEqual(["sprint from date @3", "no sprint @4", "no sprint @5"]);
  });
  test("no sprint but a weekly name: the weekly sprint counts", () => {
    const p = plan([autoRow({ member: "Dina Test" }), autoRow({ sprint: "", start: null, end: null, ticket: "AUTO-6" }), autoRow({ sprint: "", weekly: "Auto-Sprint9", start: null, ticket: "AUTO-7" })]);
    expect(p.tasks.map((t) => [t.ticket, t.sprint])).toEqual([["AUTO-5", "Auto-Sprint1"], ["AUTO-6", "Auto-Sprint1"]]);
    expect(p.notices).toEqual([
      { kind: "sprint from date", sheet: "Automation_backlog", row: 3, detail: "Sprint7" },
      { kind: "no sprint", sheet: "Automation_backlog", row: 4, detail: "estimate 4, actual 3" },
    ]);
  });
  test("empty columns stay empty and are listed", () => {
    const p = plan([qaRow({ priority: "-", environment: "", status: "", project: "" }), qaRow({ priority: "" })]);
    expect(p.tasks[0]).toMatchObject({ priority: null, environment: null, status: null, project: null });
    expect(kinds(p)).toEqual(["missing value @2", "no priority @2", "no priority @3"]);
    expect(p.notices[0].detail).toBe("project, environment, status");
  });
  test("a value or hours the app does not know stop the import", () => {
    expect(() => plan([qaRow({ status: "Finished" })])).toThrow(/^Sprint_Backlog row 2: the status is not one the import knows$/);
    expect(() => plan([qaRow({ est: "four" })])).toThrow("Sprint_Backlog row 2: hours must be a number of 0 or more");
    expect(() => plan([qaRow({ actual: -1 })])).toThrow("Sprint_Backlog row 2: hours must be a number of 0 or more");
  });
  test("an off day loses its hours and ticket", () => {
    const p = plan([qaRow(), qaRow({ project: "Off Day", ticket: "", est: 8, actual: 8, environment: "" }), qaRow({ project: "OffDay", ticket: "", est: null, actual: 0, row: 9 })]);
    expect(p.tasks[1]).toMatchObject({ project: "OffDay", ticket: null, est: 0, actual: 0 });
    expect(kinds(p)).toEqual(["off day hours @3"]);
    const named = plan([qaRow({ project: "OffDay", ticket: "Annual leave", est: 0, actual: 0, notes: "Two days" })]);
    expect(named.tasks[0]).toMatchObject({ ticket: null, notes: "Ticket cell: Annual leave. Two days" });
    expect(kinds(named)).toEqual(["text beside ticket @2"]);
  });
  test("dates are fixed against the sprint and listed", () => {
    const p = plan([qaRow({ sprint: "Sprint1", start: "2026-09-06", end: "2026-06-10" }), qaRow({ start: "2026-11-30" })]);
    expect(p.tasks.map((t) => t.start)).toEqual(["2026-06-09", "2026-11-30"]);
    expect(kinds(p)).toEqual(["start swapped @2", "start kept outside sprint @3"]);
  });
  test("possible doubles are all imported and listed", () => {
    const p = plan([qaRow({ project: "Automation Test", ticket: "AUTO-5", member: "Eka Test" }), qaRow({ row: 7 }), qaRow({ row: 8 }), autoRow()], { adminName: "Eka Test" });
    expect(p.tasks).toHaveLength(4);
    expect(p.notices).toEqual([
      { kind: "possible double", sheet: "Sprint_Backlog", row: 2, detail: "same person and ticket as Automation_backlog row 2" },
      { kind: "possible double", sheet: "Sprint_Backlog", row: 8, detail: "same as Sprint_Backlog row 7" },
    ]);
  });
});

describe("tickets, links and notes", () => {
  const page = `https://www.notion.so/Refund-email-${id}`;
  test("a ticket keeps the first title and link; other links stay with the task", () => {
    const p = plan([qaRow({ linkText: page }), qaRow({ linkText: `${page}?pvs=4` }), qaRow({ linkText: "https://example.com/other" }),
      qaRow({ linkText: "Another title", linkUrl: page })]);
    expect(p.tickets).toEqual([{ code: "BILL-1", title: "Refund email", url: page, createdBy: "Dina Test" }]);
    expect(p.tasks.map((t) => t.links)).toEqual([[], [], ["https://example.com/other"], []]);
    expect(kinds(p)).toEqual(["link text to title @5", "other title @5"]);
  });
  test("several tickets in one cell stay one task", () => {
    const p = plan([qaRow({ ticket: "MOB-210 (web) / MOB-211", notes: "Retest" }), qaRow({ ticket: "MOB-1\nMOB-2\nMOB-3" })]);
    expect(p.tasks.map((t) => [t.ticket, t.notes])).toEqual([
      ["MOB-210", "Also covers MOB-211. Ticket cell: MOB-210 (web) / MOB-211. Retest"],
      ["MOB-1", "Also covers MOB-2, MOB-3."],
    ]);
    expect(kinds(p)).toEqual(["several tickets @2", "text beside ticket @2", "several tickets @3"]);
    expect(kinds(plan([qaRow({ ticket: "BILL-9 (Point 3)" })]))).toEqual(["text beside ticket @2"]);
  });
  test("a link behind the notes is kept", () => {
    const p = plan([qaRow({ notes: "test sheet", notesUrl: "https://example.com/s" }), qaRow({ notes: "https://example.com/s", notesUrl: "https://example.com/s" }), qaRow({ notes: "-" })]);
    expect(p.tasks.map((t) => [t.notes, t.links])).toEqual([["test sheet", ["https://example.com/s"]], ["https://example.com/s", []], [null, []]]);
  });
  test("a page that several tickets link to does not decide, and a number beats a name", () => {
    const shared = `https://www.notion.so/Release-notes-${id}`, named = `https://www.notion.so/BILL-7-Login-${"f".repeat(32)}`;
    const p = plan([qaRow({ linkText: shared }), qaRow({ ticket: "BILL-2", linkText: shared }), qaRow({ ticket: "", linkText: shared }),
      qaRow({ ticket: "Regression", linkText: named }), qaRow({ ticket: "", linkText: named })]);
    expect(p.tasks.map((t) => t.ticket)).toEqual(["BILL-1", "BILL-2", "Release notes", "Regression", "BILL-7"]);
  });
  test("a row without a number finds its ticket through the Notion page", () => {
    const other = "f".repeat(32), third = "e".repeat(32);
    const p = plan([
      qaRow({ ticket: "-", linkText: page }), qaRow({ linkText: page }),
      qaRow({ ticket: "", linkText: `https://www.notion.so/BILL-7-Login-${other}` }),
      qaRow({ ticket: "", linkText: `https://www.notion.so/Release-check-${third}` }),
      qaRow({ ticket: "Payment Gateway" }),
      qaRow({ ticket: "", linkText: "Smoke test", linkUrl: "https://example.com/x" }),
    ]);
    expect(p.tasks.map((t) => t.ticket)).toEqual(["BILL-1", "BILL-1", "BILL-7", "Release check", "Payment Gateway", null]);
    expect(p.tasks[5]).toMatchObject({ notes: "Smoke test", links: ["https://example.com/x"] });
    expect(kinds(p).filter((k) => !k.startsWith("possible"))).toEqual([
      "ticket from link @2", "ticket from link @4", "ticket from link @5", "ticket from name @6", "link text to title @7", "no ticket @7"]);
  });
});
