import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/save-file", () => ({ saveFile: vi.fn() }));
vi.mock("../lib/planning", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/planning")>()),
  listSprints: vi.fn(), listProjects: vi.fn(), workCounts: vi.fn(),
}));
vi.mock("../lib/work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/work")>()),
  listTasks: vi.fn(), listOwners: vi.fn(), listProjectDetails: vi.fn(),
}));
vi.mock("../lib/capacity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/capacity")>()),
  listCapacityMonths: vi.fn(),
}));

import { listCapacityMonths, type CapacityRow } from "../lib/capacity";
import { criteriaFromList, defaultCriteria, exportRows } from "../lib/export";
import { buildCsv, buildXlsx } from "../lib/export-file";
import { listProjects, listSprints, workCounts, type Sprint } from "../lib/planning";
import { saveFile } from "../lib/save-file";
import { EMPTY_FILTERS } from "../lib/task-list";
import { listOwners, listProjectDetails, listTasks, type Owner, type ProjectDetail, type Task } from "../lib/work";
import { SprintChoiceProvider } from "../team/SprintChoice";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { Export } from "./Export";
import { savedCriteria } from "./export/saved-criteria";
import { task } from "./tasks/fixtures";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const Q7 = sprint({ id: "q7", name: "Sprint7", isActive: true });
const Q6 = sprint({ id: "q6", name: "Sprint6", startDate: "2026-11-02", endDate: "2026-11-30", closed: true, capacityMonth: "2026-11-01" });
const A8 = sprint({ id: "a8", name: "Sprint8", track: "automation", startDate: "2026-12-07", endDate: "2026-12-11", isActive: true });
const SPRINTS = [A8, Q7, Q6];

const owner = (memberId: string, name: string, o: Partial<Owner> = {}): Owner => ({ memberId, name, isYou: false, isMember: true, active: true, ...o });
const OWNERS = [
  owner("m1", "Dina Test", { isYou: true }), owner("m2", "Eka Test"), owner("m3", "Fajar Left", { active: false }),
  owner("m4", "Gita Admin", { isMember: false }),
];
const project = (id: string, name: string, active = true): ProjectDetail => ({ id, name, tracks: ["qa"], prefixes: [], active });
const PROJECTS = [project("p1", "Billing"), project("p2", "Checkout"), project("p3", "Retired", false)];
const TASKS: Task[] = [
  task({ id: "t1", sprintId: "q7", ticketCode: "BILL-1" }),
  task({ id: "t2", sprintId: "q7", ownerId: "m2", ticketCode: "BILL-2", environment: "Prod", status: "Done", projectId: "p2", projectName: "Checkout" }),
  task({ id: "t3", sprintId: "q7", ownerId: "m3", ticketCode: "BILL-3", environment: null, status: null }),
  task({ id: "t5", sprintId: "a8", track: "automation", ticketCode: "AUTO-5" }),
  task({ id: "t6", sprintId: "q6", ownerId: "m2", ticketCode: "BILL-6" }),
];
const CAPACITY: CapacityRow[] = [
  { memberId: "m1", month: "2026-12-01", workingDays: 23, hoursPerDay: 8, leaveDays: 2 },
  { memberId: "m2", month: "2026-12-01", workingDays: 23, hoursPerDay: 8, leaveDays: 0 },
  { memberId: "m1", month: "2026-11-01", workingDays: 21, hoursPerDay: 8, leaveDays: 0 },
];

function mount(state: unknown = null) {
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 4, isAdmin: false, isMember: true, memberId: "m1" };
  const router = createMemoryRouter([{
    element: (
      <ConfirmProvider><ToastProvider><UnsavedProvider>
        <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}>
          <SprintChoiceProvider><Outlet /></SprintChoiceProvider>
        </TeamContext.Provider>
      </UnsavedProvider></ToastProvider></ConfirmProvider>
    ),
    children: [{ path: "/t/t1/export", element: <Export /> }, { path: "/t/t1", element: <p>Dashboard page</p> }],
  }], { initialEntries: [{ pathname: "/t/t1/export", state }] });
  render(<RouterProvider router={router} />);
  return router;
}

// The toast region is a status too.
const summary = () => screen.getAllByRole("status").find((s) => s.closest("form"))!;
const dropdown = (row: string) => within(screen.getByRole("group", { name: row })).getByRole("button", { name: new RegExp(`^${row}`) });
const download = () => screen.getByRole("button", { name: /^Download/ });
const saved = () => vi.mocked(saveFile).mock.calls;
const shows = (text: string) => waitFor(() => expect(summary()).toHaveTextContent(text));
/** Opens a row's dropdown, clicks each named choice, and closes it. */
async function pick(row: string, ...names: Array<string | RegExp>) {
  await userEvent.click(dropdown(row));
  for (const name of names) {
    const group = within(screen.getByRole("group", { name: row }));
    await userEvent.click(group.queryByRole("checkbox", { name }) ?? group.getByRole("button", { name }));
  }
  await userEvent.keyboard("{Escape}");
}
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  savedCriteria.clear();
  // Monday 21 December 2026, local time: only Date is faked, timers stay real.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 21, 12, 0, 0));
  vi.mocked(saveFile).mockReset();
  vi.mocked(listSprints).mockReset().mockResolvedValue(SPRINTS);
  vi.mocked(listProjects).mockReset().mockResolvedValue([]);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
  vi.mocked(listOwners).mockReset().mockResolvedValue(OWNERS);
  vi.mocked(listProjectDetails).mockReset().mockResolvedValue(PROJECTS);
  vi.mocked(listTasks).mockReset().mockImplementation(async (_db, _team, q) => TASKS.filter((t) => q.sprintIds.includes(t.sprintId)));
  vi.mocked(listCapacityMonths).mockReset().mockImplementation(async (_db, _team, months) => CAPACITY.filter((r) => months.includes(r.month)));
});
afterEach(() => { vi.useRealTimers(); });

describe("Export", () => {
  it("starts with both current sprints, everyone and every value", async () => {
    mount();
    expect(await screen.findByText("4 tasks from 2 sprints, 3 people.")).toBeInTheDocument();
    expect(dropdown("QA task sprints")).toHaveAccessibleName("QA task sprints Sprint7");
    expect(dropdown("Automation sprints")).toHaveAccessibleName("Automation sprints Sprint8");
    expect(dropdown("People")).toHaveAccessibleName("People Everyone");
    expect(dropdown("Type")).toHaveAccessibleName("Type QA tasks and automation");
    expect(dropdown("Status")).toHaveAccessibleName("Status Any status");
    expect(dropdown("Environment")).toHaveAccessibleName("Environment Any environment");
    expect(dropdown("Priority")).toHaveAccessibleName("Priority Any priority");
    expect(screen.getByRole("checkbox", { name: "Include off days" })).toBeChecked();
    expect(screen.getByText(/^Columns: Sprint, Type, Ticket, .*Other links, Notes$/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Months" })).not.toBeInTheDocument();
  });

  it("downloads the counted rows as CSV", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    const c = defaultCriteria(Q7, A8, "2026-12-21");
    const csv = buildCsv(exportRows(c, SPRINTS, { tasks: TASKS, owners: OWNERS, capacity: [] }));
    expect(csv.split("\r\n")).toHaveLength(6);
    expect(saved()).toEqual([["billing-qa-tasks-2-sprints-2026-12-21.csv", csv, "text/csv;charset=utf-8"]]);
    expect(screen.getByText("Downloaded billing-qa-tasks-2-sprints-2026-12-21.csv (4 tasks).")).toBeInTheDocument();
  });

  it("downloads capacity as an Excel file", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    await userEvent.click(screen.getByRole("radio", { name: "Capacity" }));
    await userEvent.click(screen.getByRole("radio", { name: "Excel (.xlsx)" }));
    await shows("2 capacity rows from 1 month.");
    for (const row of ["QA task sprints", "Automation sprints", "Type", "Status", "Environment", "Priority", "More criteria"]) {
      expect(screen.queryByRole("group", { name: row })).not.toBeInTheDocument();
    }
    await pick("Months", "November 2026");
    await shows("3 capacity rows from 2 months.");
    expect(listCapacityMonths).toHaveBeenLastCalledWith({}, "t1", ["2026-11-01", "2026-12-01"]);
    await userEvent.click(screen.getByRole("button", { name: "Download Excel file" }));
    const c = { ...defaultCriteria(Q7, A8, "2026-12-21"), what: "capacity" as const, months: ["2026-12-01", "2026-11-01"] };
    expect(saved()).toEqual([[
      "billing-qa-capacity-2-months-2026-12-21.xlsx", buildXlsx(exportRows(c, SPRINTS, { tasks: TASKS, owners: OWNERS, capacity: CAPACITY }), "Capacity"),
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ]]);
    expect(screen.getByText("Downloaded billing-qa-capacity-2-months-2026-12-21.xlsx (3 rows).")).toBeInTheDocument();
  });

  it("filters at once and reads tasks again only for other sprints", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    const calls = vi.mocked(listTasks).mock.calls.length;
    await pick("Environment", "Prod");
    await shows("3 tasks from 2 sprints, 2 people.");
    await pick("Environment", "Prod", "Dev");
    await shows("2 tasks from 1 sprint, 2 people.");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "eka done");
    await shows("1 task from 1 sprint, 1 person.");
    expect(listTasks).toHaveBeenCalledTimes(calls);
    await userEvent.clear(screen.getByRole("searchbox", { name: "Search" }));
    await pick("QA task sprints", /^Sprint6/);
    await waitFor(() => expect(listTasks).toHaveBeenCalledTimes(calls + 1));
    expect([...vi.mocked(listTasks).mock.lastCall![2].sprintIds].sort()).toEqual(["a8", "q6", "q7"]);
  });

  it("filters by project, dates and the two checkboxes", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    const project = screen.getByRole("combobox", { name: "Project" });
    expect(within(project).getAllByRole("option").map((o) => o.textContent)).toEqual(["Any project", "Billing", "Checkout"]);
    await userEvent.selectOptions(project, "Checkout");
    await shows("1 task from 1 sprint, 1 person.");
    await userEvent.click(screen.getByRole("checkbox", { name: "Only done tasks without actual hours" }));
    await shows("1 task from 1 sprint, 1 person.");
    await userEvent.selectOptions(project, "Any project");
    await shows("1 task from 1 sprint, 1 person.");
    await userEvent.type(screen.getByLabelText("Started from"), "2026-12-02");
    await shows("No tasks match these criteria. Choose more sprints, people or statuses.");
  });

  it("says what to choose instead of downloading nothing", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    await pick("People", "Clear");
    await shows("Choose at least one person.");
    await userEvent.click(download());
    expect(screen.getByRole("alert")).toHaveTextContent("Choose at least one person.");
    expect(saved()).toEqual([]);
    await pick("People", /^Dina Test/);
    await shows("2 tasks from 2 sprints, 1 person.");
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
  });

  it("lists people who left and keeps them in Everyone, but not admins without work", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    await userEvent.click(dropdown("People"));
    const names = within(screen.getByRole("group", { name: "People" })).getAllByRole("checkbox").map((c) => c.closest("label")!.textContent!.trim());
    expect(names).toEqual(["Dina Test (you)", "Eka Test", "Fajar Left"]);
    // Everyone, ticked one by one, is Everyone again.
    await userEvent.click(screen.getByRole("checkbox", { name: "Fajar Left" }));
    await shows("3 tasks from 2 sprints, 2 people.");
    await userEvent.click(screen.getByRole("checkbox", { name: "Fajar Left" }));
    expect(savedCriteria.get("u1:t1")?.memberIds).toBeNull();
  });

  it("keeps the criteria while moving between pages", async () => {
    const router = mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    await pick("Type", "Automation");
    await shows("3 tasks from 1 sprint, 3 people.");
    await act(() => router.navigate("/t/t1"));
    expect(screen.getByText("Dashboard page")).toBeInTheDocument();
    await act(() => router.navigate("/t/t1/export"));
    await shows("3 tasks from 1 sprint, 3 people.");
    expect(dropdown("Type")).toHaveAccessibleName("Type QA tasks");
  });

  it("opens with the criteria of a task list once", async () => {
    savedCriteria.set("u1:t1", { ...defaultCriteria(Q7, A8, "2026-12-21"), search: "older" });
    const criteria = criteriaFromList(Q7, { ...EMPTY_FILTERS, memberId: "m2", environment: "Prod" }, "m1");
    const router = mount({ criteria });
    await screen.findByText("1 task from 1 sprint, 1 person.");
    expect(dropdown("People")).toHaveAccessibleName("People Eka Test");
    expect(dropdown("Environment")).toHaveAccessibleName("Environment Prod");
    expect(dropdown("Automation sprints")).toHaveAccessibleName("Automation sprints None selected");
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("");
    await waitFor(() => expect(router.state.location.state).toBeNull());
    expect(savedCriteria.get("u1:t1")).toEqual(criteria);
  });

  it("shows the count of the last choice when answers arrive out of order", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    const [withQ6, without] = [deferred<Task[]>(), deferred<Task[]>()];
    vi.mocked(listTasks).mockReturnValueOnce(withQ6.promise).mockReturnValueOnce(without.promise);
    await pick("QA task sprints", /^Sprint6/, /^Sprint7/);
    expect(summary()).toHaveTextContent("Counting...");
    expect(download()).toBeDisabled();
    await act(async () => without.resolve(TASKS.filter((t) => ["q6", "a8"].includes(t.sprintId))));
    await shows("2 tasks from 2 sprints, 2 people.");
    await act(async () => withQ6.resolve(TASKS));
    expect(summary()).toHaveTextContent("2 tasks from 2 sprints, 2 people.");
    expect(download()).toBeEnabled();
  });

  it("never downloads old rows after a failed reload, and recovers with Try again", async () => {
    mount();
    await screen.findByText("4 tasks from 2 sprints, 3 people.");
    vi.mocked(listTasks).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await pick("QA task sprints", /^Sprint6/);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Could not reach the server"));
    expect(download()).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await shows("5 tasks from 3 sprints, 3 people.");
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    expect(download()).toBeEnabled();
  });

  it("shows the error state when the first load fails", async () => {
    vi.mocked(listTasks).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("4 tasks from 2 sprints, 3 people.")).toBeInTheDocument();
  });

  it("works for a team with only automation sprints", async () => {
    vi.mocked(listSprints).mockResolvedValue([A8]);
    mount();
    expect(await screen.findByText("1 task from 1 sprint, 1 person.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "QA task sprints" })).not.toBeInTheDocument();
  });

  it("points a team without sprints to its admin", async () => {
    vi.mocked(listSprints).mockResolvedValue([]);
    mount();
    expect(await screen.findByText("This team has no sprint yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Download/ })).not.toBeInTheDocument();
  });
});
