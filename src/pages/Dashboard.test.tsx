import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/planning", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/planning")>()),
  listSprints: vi.fn(), listProjects: vi.fn(), workCounts: vi.fn(),
}));
vi.mock("../lib/work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/work")>()),
  listTasks: vi.fn(), listOwners: vi.fn(), listProjectDetails: vi.fn(),
}));

import { UserError } from "../lib/errors";
import { listProjects, listSprints, workCounts, type Sprint } from "../lib/planning";
import { EMPTY_FILTERS } from "../lib/task-list";
import { listOwners, listProjectDetails, listTasks, type Owner, type Task } from "../lib/work";
import { SprintChoiceProvider } from "../team/SprintChoice";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { task } from "./tasks/fixtures";
import { Dashboard } from "./Dashboard";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const auto = (o: Partial<Sprint> & Pick<Sprint, "id" | "name" | "startDate" | "endDate">) => sprint({ track: "automation", workingDays: 5, ...o });
const Q2 = sprint({ id: "q2", name: "Sprint2", isActive: true });
const Q1 = sprint({ id: "q1", name: "Sprint1", startDate: "2026-11-02", endDate: "2026-11-30", capacityMonth: "2026-11-01" });
const A1 = auto({ id: "a1", name: "AutoSprint1", startDate: "2026-12-07", endDate: "2026-12-11" });
const A2 = auto({ id: "a2", name: "AutoSprint2", startDate: "2026-12-14", endDate: "2026-12-18", isActive: true });
const AJ = auto({ id: "aj", name: "AutoSprint5", startDate: "2027-01-04", endDate: "2027-01-08", capacityMonth: "2027-01-01" });
const SPRINTS = [AJ, A2, Q2, A1, Q1];
const owner = (memberId: string, name: string, o: Partial<Owner> = {}): Owner => ({ memberId, name, isYou: false, isMember: true, active: true, ...o });
const OWNERS: Owner[] = [owner("m1", "Dina Test", { isYou: true }), owner("m2", "Eka Test")];

const q = (id: string, o: Partial<Task> = {}) => task({ sprintId: "q2", ticketId: `tk-${id}`, ticketCode: `BILL-${id}`, estHours: null, ...o, id });
const a = (id: string, sprintId: string, o: Partial<Task> = {}) =>
  task({ sprintId, track: "automation", ticketId: `tk-${id}`, ticketCode: `AUTO-${id}`, projectName: "Automation Test", estHours: null, ...o, id });
const BLOCKED_QA = q("2146", { status: "Blocked", ownerId: "m1", estHours: 4, ticketTitle: "Refund email", createdAt: "2026-12-05T09:00:00Z" });
const TASKS: Task[] = [
  q("2141", { status: "Done", estHours: 3, actualHours: 2 }),
  q("2142", { status: "Done", estHours: 2, actualHours: null }),
  BLOCKED_QA,
  q("2147", { status: "In Progress", estHours: 1, actualHours: 1 }),
  q("2148", { status: null, ownerId: "m2" }),
  q("off", { isOffDay: true, ticketId: null, ticketCode: null, projectName: "OffDay", status: "Done", estHours: 8, actualHours: null }),
  a("101", "a2", { status: "Pending", ownerId: "m2", ticketTitle: "Payment smoke", createdAt: "2026-12-15T09:00:00Z" }),
  a("100", "a2", { status: "Done", actualHours: null }),
  a("103", "a2", { status: "Done", actualHours: 2 }),
  a("102", "a1", { status: "Blocked", ownerId: "m2", ticketTitle: "Login suite", createdAt: "2026-12-01T09:00:00Z" }),
  a("104", "a1", { status: "Done", actualHours: null }),
  a("900", "aj", { status: "Blocked", ticketTitle: "January work", createdAt: "2027-01-04T09:00:00Z" }),
];

/** listTasks answers with the tasks of the asked sprints, plus a repeat of the blocked QA task to check the page drops duplicates. */
function answer(tasks: Task[]) {
  vi.mocked(listTasks).mockImplementation(async (_db, _team, query) => {
    const list = tasks.filter((t) => query.sprintIds.includes(t.sprintId));
    return list.some((t) => t.id === BLOCKED_QA.id) ? [...list, BLOCKED_QA] : list;
  });
}

function Here() {
  const location = useLocation();
  return <p>Page {location.pathname}</p>;
}

function mount(o: { isAdmin?: boolean } = {}) {
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 3, isAdmin: o.isAdmin ?? true, isMember: true, memberId: "m1" };
  const router = createMemoryRouter([{
    element: (
      <ConfirmProvider><ToastProvider><UnsavedProvider>
        <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}>
          <SprintChoiceProvider><Outlet /></SprintChoiceProvider>
        </TeamContext.Provider>
      </UnsavedProvider></ToastProvider></ConfirmProvider>
    ),
    children: [
      { path: "/t/t1", element: <Dashboard /> },
      { path: "/t/t1/qa", element: <Here /> },
      { path: "/t/t1/automation", element: <Here /> },
      { path: "/t/t1/sprints", element: <Here /> },
      { path: "/t/t1/ticket/:code", element: <Here /> },
    ],
  }], { initialEntries: ["/t/t1"] });
  render(<RouterProvider router={router} />);
  return router;
}

const panel = (name: string | RegExp) => screen.getByRole("region", { name });
const attention = () => screen.getByRole("heading", { level: 2, name: "Needs attention" }).closest("section")!;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.scrollTo = vi.fn();
  // Wednesday 16 December 2026, local time: only Date is faked, timers stay real.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
  vi.mocked(listSprints).mockReset().mockResolvedValue(SPRINTS);
  vi.mocked(listProjects).mockReset().mockResolvedValue([]);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
  vi.mocked(listTasks).mockReset();
  answer(TASKS);
  vi.mocked(listOwners).mockReset().mockResolvedValue(OWNERS);
  vi.mocked(listProjectDetails).mockReset().mockResolvedValue([]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Dashboard", () => {
  it("shows the header and loading while the tasks load", async () => {
    vi.mocked(listTasks).mockReturnValue(new Promise(() => {}));
    mount();
    expect(screen.getByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByText("Progress of the whole team, for each type of work in its own sprint.")).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "Billing QA" })).toHaveAttribute("href", "/t/t1");
    expect(await screen.findByLabelText("Sprint", { selector: "select" })).toHaveValue("q2");
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(document.title).toBe("Dashboard - Billing QA - QA Task Manager");
  });

  it("shows a failed first load with Try again, which loads again", async () => {
    vi.mocked(listTasks).mockRejectedValueOnce(new UserError("The tasks could not be loaded."));
    mount();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The tasks could not be loaded.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Needs attention" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a failed sprint load with Try again, which reloads the sprints", async () => {
    vi.mocked(listSprints).mockRejectedValueOnce(new UserError("The sprints could not be loaded."));
    mount();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The sprints could not be loaded.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("region", { name: "QA tasks in Sprint2" })).toBeInTheDocument();
    expect(listSprints).toHaveBeenCalledTimes(2);
  });

  it("shows the task pages' no-sprint state when the team has no sprint at all", async () => {
    vi.mocked(listSprints).mockResolvedValue([]);
    mount();
    expect(await screen.findByRole("heading", { level: 2, name: "This team has no sprint yet" })).toBeInTheDocument();
    expect(screen.getByText("Create the first sprint, then everyone can add tasks to it.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create sprint" })).toHaveAttribute("href", "/t/t1/sprints");
    expect(screen.queryByRole("heading", { level: 2, name: "Needs attention" })).not.toBeInTheDocument();
    expect(listTasks).not.toHaveBeenCalled();
  });

  it("says a type has no sprint yet, with the Sprints link for admins only", async () => {
    vi.mocked(listSprints).mockResolvedValue([Q2, Q1]);
    mount();
    const empty = await screen.findByRole("region", { name: "Automation" });
    expect(empty).toHaveTextContent("No automation sprint yet. Create one on Sprints.");
    expect(within(empty).getByRole("link", { name: "Create one on Sprints" })).toHaveAttribute("href", "/t/t1/sprints");
    expect(await screen.findByText(/^Blocked and pending tasks in the sprints selected above and in every automation sprint of December 2026\./)).toBeInTheDocument();
    cleanup();

    mount({ isAdmin: false });
    const memberView = await screen.findByRole("region", { name: "Automation" });
    expect(memberView).toHaveTextContent("No automation sprint yet.");
    expect(within(memberView).queryByRole("link")).not.toBeInTheDocument();
  });

  it("covers only the automation sprint when the team has no QA task sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([A2, A1]);
    mount({ isAdmin: false });
    expect(await screen.findByRole("region", { name: "QA tasks" })).toHaveTextContent("No sprint yet.");
    expect(await screen.findByText(/^Blocked and pending tasks in the automation sprint selected above\./)).toBeInTheDocument();
    expect(listTasks).toHaveBeenCalledWith({}, "t1", { sprintIds: ["a2"] });
  });

  it("shows each panel's verdict, bars, status counts and hours for its own sprint", async () => {
    mount();
    const qa = await screen.findByRole("region", { name: "QA tasks in Sprint2" });
    // 12 of 23 working days by Wednesday 16 Dec; 2 of 5 tasks done (the off day does not count).
    expect(await within(qa).findByText("Behind")).toHaveClass("verdict-word", "is-behind");
    expect(within(qa).getByText("52% of the working days are used and 40% of tasks are done.")).toBeInTheDocument();
    expect(within(qa).getByText("12 / 23")).toBeInTheDocument();
    expect(within(qa).getByText("2 / 5")).toBeInTheDocument();
    expect(within(qa).getByRole("img", { name: "52% of working days used" })).toBeInTheDocument();
    expect(within(qa).getByRole("img", { name: "40% of tasks done" })).toBeInTheDocument();
    expect(within(qa).getByRole("img", { name: "Blocked 1, In Progress 1, Done 2, No status 1" })).toBeInTheDocument();
    expect(within(qa).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Blocked 1", "In Progress 1", "Done 2", "No status 1"]);
    expect(within(qa).getByText("10 h estimated, 3 h actual")).toBeInTheDocument();
    expect(within(qa).getByRole("link", { name: "Open list" })).toHaveAttribute("href", "/t/t1/qa");

    const au = panel("Automation in AutoSprint2");
    expect(within(au).getByText("On track")).toHaveClass("verdict-word", "is-good");
    expect(within(au).getByText("67% of tasks are done after 60% of the working days.")).toBeInTheDocument();
    expect(within(au).getByText("3 / 5")).toBeInTheDocument();
    expect(within(au).getByText("2 / 3")).toBeInTheDocument();
    expect(within(au).getByRole("img", { name: "Pending 1, Done 2" })).toBeInTheDocument();
    expect(within(au).getByText("0 h estimated, 2 h actual")).toBeInTheDocument();
    expect(within(au).getByRole("link", { name: "Open list" })).toHaveAttribute("href", "/t/t1/automation");
    expect(listTasks).toHaveBeenCalledTimes(1);
    expect(listTasks).toHaveBeenCalledWith({}, "t1", { sprintIds: ["q2", "a2", "a1"] });
  });

  it("names a closed sprint in the sentence and shows no status bar for a sprint without tasks", async () => {
    vi.mocked(listSprints).mockResolvedValue([{ ...A2, closed: true }, Q2, A1]);
    answer(TASKS.filter((t) => t.sprintId !== "q2"));
    mount();
    const au = await screen.findByRole("region", { name: "Automation in AutoSprint2" });
    expect(await within(au).findByText("Sprint ended")).toBeInTheDocument();
    expect(within(au).getByText("67% of tasks were done. AutoSprint2 is closed.")).toBeInTheDocument();
    const qa = panel("QA tasks in Sprint2");
    expect(within(qa).getByText("No tasks yet")).toBeInTheDocument();
    expect(within(qa).getByText("Add the first task to start tracking.")).toBeInTheDocument();
    expect(within(qa).getByText("0 / 0")).toBeInTheDocument();
    expect(within(qa).queryByRole("img", { name: /No status|Done/ })).not.toBeInTheDocument();
    expect(within(qa).getByText("0 h estimated, 0 h actual")).toBeInTheDocument();
  });

  it("changing the QA sprint on a panel changes the chosen QA sprint and reloads for its month", async () => {
    mount();
    await screen.findByRole("region", { name: "QA tasks in Sprint2" });
    await userEvent.selectOptions(screen.getByLabelText("Sprint", { selector: "select" }), "q1");
    expect(await screen.findByRole("region", { name: "QA tasks in Sprint1" })).toBeInTheDocument();
    expect(sessionStorage.getItem("qa-sprint:t1:qa")).toBe("q1");
    await waitFor(() => expect(listTasks).toHaveBeenLastCalledWith({}, "t1", { sprintIds: ["q1", "a2"] }));
    expect(await screen.findByText(/every automation sprint of November 2026\./)).toBeInTheDocument();
  });

  it("lists blocked and pending tasks of the month's automation sprints, once each, newest first, read only", async () => {
    mount();
    const section = await waitFor(() => {
      const s = attention();
      expect(within(s).getAllByRole("article")).toHaveLength(3);
      return s;
    });
    expect(within(section).getByText(
      "Blocked and pending tasks in the sprints selected above and in every automation sprint of December 2026.", { exact: false },
    )).toBeInTheDocument();
    // AUTO-102 sits in AutoSprint1, the month's other automation sprint; AUTO-900 is in January.
    expect(within(section).getAllByRole("link", { name: /^(BILL|AUTO)-/ }).map((l) => l.textContent)).toEqual(["AUTO-101", "BILL-2146", "AUTO-102"]);
    expect(within(section).queryByText("AUTO-900")).not.toBeInTheDocument();
    expect(within(section).getByText("Owner")).toBeInTheDocument();
    expect(within(section).getAllByText("Eka Test").length).toBeGreaterThan(0);
    expect(screen.queryAllByRole("button", { name: /^Edit/ })).toHaveLength(0);
    expect(within(section).queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add new task" })).not.toBeInTheDocument();
  });

  it("opens a ticket from Needs attention with the dashboard as where it came from", async () => {
    const router = mount();
    await waitFor(() => expect(within(attention()).getAllByRole("article")).toHaveLength(3));
    await userEvent.click(within(attention()).getByRole("link", { name: "BILL-2146" }));
    expect(await screen.findByText("Page /t/t1/ticket/BILL-2146")).toBeInTheDocument();
    expect(router.state.location.state).toMatchObject({ from: "dashboard" });
  });

  it("shows the empty state when nothing is blocked or pending", async () => {
    answer(TASKS.filter((t) => t.status !== "Blocked" && t.status !== "Pending"));
    mount();
    expect(await screen.findByRole("heading", { level: 2, name: "Nothing blocked or pending" })).toBeInTheDocument();
    expect(screen.getByText("No task in these sprints is Blocked or Pending.")).toBeInTheDocument();
  });

  it("counts done tasks without actual hours per type in the chosen sprints, each link opening its list filtered", async () => {
    const router = mount();
    const note = await screen.findByText(/no actual hours yet/);
    // AutoSprint1's done task without actual hours is not counted: its link would open AutoSprint2.
    expect(note).toHaveTextContent(
      "Blocked and pending tasks in the sprints selected above and in every automation sprint of December 2026. 2 done tasks have no actual hours yet: 1 in QA tasks, 1 in Automation.",
    );
    expect(within(note).getByRole("link", { name: "1 in QA tasks" })).toHaveAttribute("href", "/t/t1/qa");
    await userEvent.click(within(note).getByRole("link", { name: "1 in Automation" }));
    expect(await screen.findByText("Page /t/t1/automation")).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem("qa-filters:t1:automation")!)).toEqual({ ...EMPTY_FILTERS, doneNoActual: true });
    expect(sessionStorage.getItem("qa-filters:t1:qa")).toBeNull();
    expect(router.state.location.pathname).toBe("/t/t1/automation");
  });

  it("names only the type that has done tasks without actual hours", async () => {
    answer(TASKS.filter((t) => t.id !== "100"));
    mount();
    const note = await screen.findByText(/no actual hours yet/);
    expect(note).toHaveTextContent("1 done task has no actual hours yet: 1 in QA tasks.");
    expect(within(note).getAllByRole("link")).toHaveLength(1);
  });

  it("leaves the count out when every done task has actual hours", async () => {
    answer(TASKS.filter((t) => t.id !== "100" && t.id !== "2142"));
    mount();
    await screen.findByRole("heading", { level: 2, name: "Needs attention" });
    await waitFor(() => expect(within(attention()).getAllByRole("article")).toHaveLength(3));
    expect(screen.queryByText(/no actual hours yet/)).not.toBeInTheDocument();
  });
});
