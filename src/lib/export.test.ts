import { describe, expect, it } from "vitest";
import { task } from "../pages/tasks/fixtures";
import { capacityTable, type CapacityRow } from "./capacity";
import {
  CAPACITY_COLUMNS, TASK_COLUMNS, criteriaFromList, defaultCriteria, exportFileName, exportRows, exportSummary, sprintsToRead,
  type ExportCriteria, type ExportData,
} from "./export";
import type { Sprint } from "./planning";
import { EMPTY_FILTERS, filterTasks, type Filters } from "./task-list";
import type { Owner } from "./work";

const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const Q7 = sprint({ id: "q7", name: "Sprint7" });
const Q6 = sprint({ id: "q6", name: "Sprint6", startDate: "2026-11-02", endDate: "2026-11-30", capacityMonth: "2026-11-01" });
const A8 = sprint({ id: "a8", name: "Sprint8", track: "automation", startDate: "2026-12-07", endDate: "2026-12-11" });
const SPRINTS = [A8, Q7, Q6];

const owner = (memberId: string, name: string, o: Partial<Owner> = {}): Owner => ({ memberId, name, isYou: false, isMember: true, active: true, ...o });
const OWNERS = [owner("m1", "Dina Test", { isYou: true }), owner("m2", "Eka Test"), owner("m3", "Fajar Test", { active: false })];

const TASKS = [
  task({
    id: "t1", sprintId: "q7", ticketCode: "BILL-1", ticketUrl: "https://example.com/1", links: ["https://example.com/a", "https://example.com/b"],
    notes: "Checked twice", estHours: 4, actualHours: 3.5, status: "Done", createdAt: "2026-12-03T09:00:00Z",
  }),
  task({ id: "t2", sprintId: "q7", ownerId: "m2", ticketCode: "BILL-2", environment: "Prod", status: "Done", actualHours: null, createdAt: "2026-12-02T09:00:00Z" }),
  task({ id: "t3", sprintId: "q7", ownerId: "m3", ticketCode: "BILL-3", environment: null, priority: null, status: null, createdAt: "2026-12-04T09:00:00Z" }),
  task({ id: "t4", sprintId: "q7", ownerId: "m2", isOffDay: true, ticketId: null, ticketCode: null, ticketTitle: null, projectName: "OffDay", environment: null, estHours: 0, actualHours: 0, createdAt: "2026-12-05T09:00:00Z" }),
  task({ id: "t5", sprintId: "a8", track: "automation", ticketCode: "AUTO-5", createdAt: "2026-12-01T09:00:00Z" }),
  task({ id: "t6", sprintId: "q6", ownerId: "m2", ticketCode: "BILL-6", createdAt: "2026-12-09T09:00:00Z" }),
];
const row = (memberId: string, month: string, workingDays: number, hoursPerDay: number, leaveDays: number): CapacityRow =>
  ({ memberId, month, workingDays, hoursPerDay, leaveDays });
const DATA: ExportData = {
  tasks: TASKS, owners: OWNERS,
  capacity: [row("m2", "2026-12-01", 23, 8, 0), row("m1", "2026-12-01", 23, 8, 2), row("m1", "2026-11-01", 0, 8, 0)],
};

const BASE = defaultCriteria(Q7, A8, "2026-12-21");
const c = (o: Partial<ExportCriteria> = {}): ExportCriteria => ({ ...BASE, sprintIds: ["q7", "q6", "a8"], ...o });
const cap = (o: Partial<ExportCriteria> = {}) => c({ what: "capacity", months: ["2026-12-01", "2026-11-01"], ...o });
const tickets = (x: ExportCriteria) => exportRows(x, SPRINTS, DATA).slice(1).map((r) => r[TASK_COLUMNS.indexOf("Ticket")]);

describe("defaultCriteria", () => {
  it("starts with both current sprints, everyone and every value", () => {
    expect(BASE).toEqual({
      what: "tasks", format: "csv", sprintIds: ["q7", "a8"], months: ["2026-12-01"], tracks: ["qa", "automation"],
      memberIds: null, statuses: null, environments: null, priorities: null,
      projectId: "", from: "", to: "", search: "", offDays: true, doneNoActual: false,
    });
  });
  it("takes the month from the QA sprint, else the automation sprint, else today", () => {
    expect(defaultCriteria(Q6, A8, "2026-12-21").months).toEqual(["2026-11-01"]);
    expect(defaultCriteria(null, A8, "2027-02-03")).toMatchObject({ months: ["2026-12-01"], sprintIds: ["a8"] });
    expect(defaultCriteria(null, null, "2027-02-03")).toMatchObject({ months: ["2027-02-01"], sprintIds: [] });
  });
});

describe("criteriaFromList", () => {
  const f = (o: Partial<Filters>): Filters => ({ ...EMPTY_FILTERS, ...o });
  it("takes the page's sprint and type and every filter", () => {
    expect(criteriaFromList(A8, f({
      memberId: "m2", status: "Done", environment: "Prod", priority: "High", projectId: "p1", from: "2026-12-01", to: "2026-12-09",
      search: "eka", doneNoActual: true,
    }), "m1")).toEqual({
      what: "tasks", format: "csv", sprintIds: ["a8"], months: ["2026-12-01"], tracks: ["automation"],
      memberIds: ["m2"], statuses: ["Done"], environments: ["Prod"], priorities: ["High"],
      projectId: "p1", from: "2026-12-01", to: "2026-12-09", search: "eka", offDays: true, doneNoActual: true,
    });
    expect(criteriaFromList(Q7, f({ onlyMine: true }), "m1").memberIds).toEqual(["m1"]);
  });
  it.each<[string, Partial<Filters>]>([
    ["no filter", {}], ["Prod only", { environment: "Prod" }], ["High only", { priority: "High" }], ["two search words", { search: "eka done" }],
    ["only mine", { onlyMine: true }], ["done without actual", { doneNoActual: true }],
  ])("exports the tasks the list shows: %s", (_, filters) => {
    const inSprint = TASKS.filter((t) => t.sprintId === "q7");
    const ctx = { myId: "m1", owners: new Map(OWNERS.map((o) => [o.memberId, o])), sprintNames: new Map(SPRINTS.map((s) => [s.id, s.name])) };
    const listed = filterTasks(inSprint, f(filters), ctx).map((t) => t.ticketCode).sort();
    expect(listed.length).toBeGreaterThan(0);
    expect(tickets(criteriaFromList(Q7, f(filters), "m1")).sort()).toEqual(listed);
  });
});

describe("sprintsToRead", () => {
  const read = (x: ExportCriteria) => sprintsToRead(x, SPRINTS).map((s) => s.id).sort();
  it("reads the chosen sprints of the chosen types", () => {
    expect(read(c())).toEqual(["a8", "q6", "q7"]);
    expect(read(c({ tracks: ["qa"] }))).toEqual(["q6", "q7"]);
    expect(read(c({ sprintIds: ["gone", "q7"] }))).toEqual(["q7"]);
  });
  it("reads every sprint of the chosen months for capacity", () => {
    expect(read(cap({ months: ["2026-12-01"], sprintIds: ["q6"], tracks: [] }))).toEqual(["a8", "q7"]);
  });
});

describe("exportRows for tasks", () => {
  it("has the columns and one full row", () => {
    const rows = exportRows(c({ search: "BILL-1" }), SPRINTS, DATA);
    expect(rows).toEqual([
      ["Sprint", "Type", "Ticket", "Title", "Project", "Owner", "Environment", "Status", "Priority", "Start date", "End date",
        "Estimate (h)", "Actual (h)", "Ticket link", "Other links", "Notes"],
      ["Sprint7", "QA task", "BILL-1", "Invoice rounding", "Billing", "Dina Test", "Dev", "Done", "High", "2026-12-01", "2026-12-04",
        4, 3.5, "https://example.com/1", "https://example.com/a https://example.com/b", "Checked twice"],
    ]);
  });
  it("orders by sprint start, then oldest added, and leaves the ticket of an off day empty", () => {
    expect(tickets(c())).toEqual(["BILL-6", "BILL-2", "BILL-1", "BILL-3", null, "AUTO-5"]);
  });
  it("names the type, people who left, and unknown people", () => {
    const col = (name: string, data = DATA) => exportRows(c(), SPRINTS, data).slice(1).map((r) => r[TASK_COLUMNS.indexOf(name)]);
    expect(col("Type")).toEqual(["QA task", "QA task", "QA task", "QA task", "QA task", "Automation"]);
    expect(col("Owner")).toContain("Fajar Test");
    expect(col("Owner", { ...DATA, owners: OWNERS.slice(0, 2) })).toContain("Unknown person");
  });
  it("leaves out rows of sprints that are not chosen", () => {
    expect(tickets(c({ sprintIds: ["a8"] }))).toEqual(["AUTO-5"]);
  });
});

describe("exportRows for capacity", () => {
  it("has the columns and the numbers of the Capacity page, by month and name", () => {
    const rows = exportRows(cap(), SPRINTS, DATA);
    expect(rows[0]).toEqual(["Month", "Member", "Working days", "Hours per day", "Leave days", "Available (h)", "Estimate (h)", "Actual (h)", "Remaining (h)", "Utilization (%)"]);
    expect(rows.slice(1).map((r) => [r[0], r[1]])).toEqual([["November 2026", "Dina Test"], ["December 2026", "Dina Test"], ["December 2026", "Eka Test"]]);
    const line = capacityTable("2026-12-01", SPRINTS, TASKS, DATA.capacity.filter((r) => r.month === "2026-12-01"), OWNERS).lines[0];
    expect(rows[2]).toEqual(["December 2026", "Dina Test", 23, 8, 2, 168, 8, 3.5, 164.5, 2]);
    expect(rows[2].slice(5, 9)).toEqual([line.available, line.estimate, line.actual, line.remaining]);
  });
  it("gives 0% when nothing is available and follows People", () => {
    expect(exportRows(cap({ months: ["2026-11-01"] }), SPRINTS, DATA)[1][CAPACITY_COLUMNS.indexOf("Utilization (%)")]).toBe(0);
    expect(exportRows(cap({ memberIds: ["m2"] }), SPRINTS, DATA).slice(1).map((r) => r[1])).toEqual(["Eka Test"]);
  });
});

describe("exportSummary", () => {
  const sum = (x: ExportCriteria) => exportSummary(x, SPRINTS, DATA);
  it("counts tasks, sprints and people", () => {
    expect(sum(c())).toEqual({ count: 6, text: "6 tasks from 3 sprints, 3 people." });
    expect(sum(c({ search: "BILL-1" }))).toEqual({ count: 1, text: "1 task from 1 sprint, 1 person." });
  });
  it("counts capacity rows", () => {
    expect(sum(cap())).toEqual({ count: 3, text: "3 capacity rows from 2 months." });
    expect(sum(cap({ months: ["2026-11-01"] }))).toEqual({ count: 1, text: "1 capacity row from 1 month." });
  });
  it.each<[string, ExportCriteria]>([
    ["Choose at least one month.", cap({ months: [], memberIds: [] })],
    ["Choose at least one person.", cap({ memberIds: [] })],
    ["No capacity rows match. Capacity is only recorded for some months.", cap({ months: ["2027-01-01"] })],
    ["Choose QA tasks, Automation, or both.", c({ tracks: [], sprintIds: [] })],
    ["Choose at least one sprint.", c({ sprintIds: [], memberIds: [] })],
    ["Choose at least one sprint.", c({ sprintIds: ["a8"], tracks: ["qa"] })],
    ["Choose at least one person.", c({ memberIds: [], statuses: [] })],
    ["Choose at least one status.", c({ statuses: [], environments: [] })],
    ["Choose at least one environment.", c({ environments: [], priorities: [] })],
    ["Choose at least one priority.", c({ priorities: [] })],
    ["No tasks match these criteria. Choose more sprints, people or statuses.", c({ search: "nothing like this" })],
  ])("says what to choose: %s", (text, criteria) => {
    expect(sum(criteria)).toEqual({ count: 0, text });
  });
});

describe("exportFileName", () => {
  const name = (x: ExportCriteria, team = "Billing QA", sprints = SPRINTS) => exportFileName(team, x, sprints, "2026-12-21");
  it("names the team, the sprint or month, and the day", () => {
    expect(name(c({ sprintIds: ["q7"] }))).toBe("billing-qa-tasks-sprint7-2026-12-21.csv");
    expect(name(c({ sprintIds: ["q7", "a8"], format: "xlsx" }))).toBe("billing-qa-tasks-2-sprints-2026-12-21.xlsx");
    expect(name(c({ sprintIds: ["q7", "a8"], tracks: ["automation"] }))).toBe("billing-qa-tasks-sprint8-2026-12-21.csv");
    expect(name(cap({ months: ["2026-12-01"] }))).toBe("billing-qa-capacity-2026-12-2026-12-21.csv");
    expect(name(cap())).toBe("billing-qa-capacity-2-months-2026-12-21.csv");
  });
  it("stays a valid file name for any team or sprint name", () => {
    expect(name(c({ sprintIds: ["q7"] }), "Équipe QA/2")).toBe("equipe-qa-2-tasks-sprint7-2026-12-21.csv");
    expect(name(c({ sprintIds: ["q7"] }), "品質", [{ ...Q7, name: "第七" }])).toBe("team-tasks-sprint-2026-12-21.csv");
  });
});
