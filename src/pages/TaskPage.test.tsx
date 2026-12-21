import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/planning", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/planning")>()),
  listSprints: vi.fn(), listProjects: vi.fn(), workCounts: vi.fn(),
}));
vi.mock("../lib/work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/work")>()),
  listTasks: vi.fn(), listOwners: vi.fn(), listProjectDetails: vi.fn(),
  saveInlineEdits: vi.fn(), saveTask: vi.fn(), deleteTask: vi.fn(), ticketPrefill: vi.fn(),
}));

import { UserError } from "../lib/errors";
import { listProjects, listSprints, workCounts, type Sprint, type Track } from "../lib/planning";
import { OWN_ONLY, listOwners, listProjectDetails, listTasks, saveInlineEdits, ticketPrefill, type Owner, type ProjectDetail, type Task } from "../lib/work";
import { SprintChoiceProvider } from "../team/SprintChoice";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { defaultCriteria } from "../lib/export";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { savedCriteria } from "./export/saved-criteria";
import { task } from "./tasks/fixtures";
import { TaskPage } from "./TaskPage";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const Q2 = sprint({ id: "q2", name: "Sprint2", isActive: true });
const Q1 = sprint({ id: "q1", name: "Sprint1", startDate: "2026-11-01", endDate: "2026-11-30", capacityMonth: "2026-11-01" });
const A1 = sprint({ id: "a1", name: "AutoSprint1", track: "automation", startDate: "2026-11-30", endDate: "2026-12-11", isActive: true });
const SPRINTS = [Q2, A1, Q1];

const owner = (memberId: string, name: string, o: Partial<Owner> = {}): Owner => ({ memberId, name, isYou: false, isMember: true, active: true, ...o });
const OWNERS: Owner[] = [
  owner("m3", "Budi Admin", { isMember: false }),
  owner("m1", "Dina Test", { isYou: true }),
  owner("m2", "Eka Test"),
];
const project = (id: string, name: string, tracks: Track[]): ProjectDetail => ({ id, name, tracks, prefixes: [], active: true });
const PROJECTS = [project("p1", "Billing", ["qa"]), project("pa", "Automation Test", ["automation"]), project("po", "OffDay", ["qa", "automation"])];

// One task of mine and two of Eka's, in two tickets.
const MINE = task({ id: "a", sprintId: "q2", createdAt: "2026-12-03T09:00:00Z" });
const EKA_PROD = task({ id: "b", sprintId: "q2", ownerId: "m2", environment: "Prod", status: "In Progress", createdAt: "2026-12-02T09:00:00Z" });
const EKA_DONE = task({
  id: "c", sprintId: "q2", ownerId: "m2", ticketId: "tk2", ticketCode: "BILL-2146", ticketTitle: "Refund email",
  environment: "Created", status: "Done", createdAt: "2026-12-01T09:00:00Z",
});
const MINE_2 = task({ id: "d", sprintId: "q2", ticketId: "tk2", ticketCode: "BILL-2146", ticketTitle: "Refund email", createdAt: "2026-12-04T09:00:00Z" });

/** Stands in for Export: shows the criteria it was opened with. */
const ExportProbe = () => <output aria-label="criteria">{JSON.stringify((useLocation().state as { criteria?: unknown } | null)?.criteria)}</output>;

function mount(o: { track?: Track; isAdmin?: boolean; isMember?: boolean; state?: unknown } = {}) {
  const track = o.track ?? "qa";
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 3, isAdmin: o.isAdmin ?? true, isMember: o.isMember ?? true, memberId: "m1" };
  const page = (
    <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}>
      <SprintChoiceProvider><TaskPage key={track} track={track} /></SprintChoiceProvider>
    </TeamContext.Provider>
  );
  const router = createMemoryRouter([{
    element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
    children: [
      { path: "/t/t1/qa", element: page },
      { path: "/t/t1/automation", element: page },
      { path: "/t/t1/sprints", element: <p>Sprints page</p> },
      { path: "/t/t1/export", element: <ExportProbe /> },
    ],
  }], { initialEntries: [{ pathname: `/t/t1/${track}`, state: o.state ?? null }] });
  return render(<RouterProvider router={router} />);
}

const results = () => screen.findByText(/tasks? in \d+ tickets?/);
const moreFilters = () => screen.getByRole("button", { name: /^More filters/ });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(listSprints).mockReset().mockResolvedValue(SPRINTS);
  vi.mocked(listProjects).mockReset().mockResolvedValue(PROJECTS);
  // The form looks up a typed ticket, and waits for that lookup before saving.
  vi.mocked(ticketPrefill).mockReset().mockResolvedValue(null);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
  vi.mocked(listTasks).mockReset().mockResolvedValue([MINE, EKA_PROD, EKA_DONE]);
  vi.mocked(listOwners).mockReset().mockResolvedValue(OWNERS);
  vi.mocked(listProjectDetails).mockReset().mockResolvedValue(PROJECTS);
  vi.mocked(saveInlineEdits).mockReset().mockResolvedValue(1);
});

describe("TaskPage states", () => {
  it("shows the header and a loading state while the sprints load", async () => {
    vi.mocked(listSprints).mockReturnValue(new Promise(() => {}));
    mount();
    expect(screen.getByRole("heading", { level: 1, name: "QA tasks" })).toBeInTheDocument();
    expect(screen.getByText("Testing, bug finding and support work. You can update your own rows here.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Billing QA" })).toHaveAttribute("href", "/t/t1");
    expect(await screen.findByText("Loading...")).toBeInTheDocument();
  });

  it("shows a loading state while the tasks load", async () => {
    vi.mocked(listTasks).mockReturnValue(new Promise(() => {}));
    mount();
    expect(await screen.findByLabelText("Sprint")).toHaveValue("q2");
    expect(screen.getByText("Loading...")).toBeInTheDocument();
  });

  it("shows a failed task load with Try again", async () => {
    vi.mocked(listTasks).mockRejectedValueOnce(new UserError("The list could not be loaded."));
    mount();
    expect(await screen.findByText("The list could not be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await results()).toHaveTextContent("3 tasks in 2 tickets");
  });

  it("shows a failed sprint load with Try again, not the no sprint state", async () => {
    vi.mocked(listSprints).mockRejectedValueOnce(new UserError("Sprints could not be loaded."));
    mount();
    expect(await screen.findByText("Sprints could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText(/has no sprint yet/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await results()).toHaveTextContent("3 tasks in 2 tickets");
    expect(listSprints).toHaveBeenCalledTimes(2);
  });

  it("tells an admin to create the first sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([]);
    mount();
    expect(await screen.findByRole("heading", { name: "This team has no sprint yet" })).toBeInTheDocument();
    expect(screen.getByText("Create the first sprint, then everyone can add tasks to it.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create sprint" })).toHaveAttribute("href", "/t/t1/sprints");
  });

  it("tells an admin to create the first automation sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([Q2]);
    mount({ track: "automation" });
    expect(await screen.findByRole("heading", { name: "This team has no automation sprint yet" })).toBeInTheDocument();
    expect(screen.getByText("Create the first automation sprint, then everyone can add tasks to it.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create automation sprint" })).toHaveAttribute("href", "/t/t1/sprints");
    expect(screen.getByRole("heading", { level: 1, name: "Automation" })).toBeInTheDocument();
  });

  it("tells a member to ask an admin", async () => {
    vi.mocked(listSprints).mockResolvedValue([]);
    mount({ isAdmin: false });
    expect(await screen.findByRole("heading", { name: "This team has no sprint yet" })).toBeInTheDocument();
    expect(screen.getByText("Ask a team admin to create the first sprint.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create sprint" })).not.toBeInTheDocument();
  });

  it("shows an empty sprint with Add new task", async () => {
    vi.mocked(listTasks).mockResolvedValue([]);
    mount();
    expect(await screen.findByRole("heading", { name: "No QA tasks in Sprint2 yet" })).toBeInTheDocument();
    expect(screen.getByText("Tasks from the whole team will be listed here.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add new task" }));
    expect(await screen.findByRole("dialog", { name: "New task" })).toBeInTheDocument();
  });

  it("names an empty automation sprint and hides Add new task without Member access", async () => {
    vi.mocked(listTasks).mockResolvedValue([]);
    mount({ track: "automation", isMember: false });
    expect(await screen.findByRole("heading", { name: "No automation tasks in AutoSprint1 yet" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add new task" })).not.toBeInTheDocument();
  });
});

describe("TaskPage filters", () => {
  it("narrows the list and reads the result line", async () => {
    mount();
    const line = await results();
    expect(line).toHaveTextContent("3 tasks in 2 tickets");
    expect(line).toHaveAttribute("role", "status");
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();

    const member = screen.getByLabelText("Member");
    expect(within(member).getAllByRole("option").map((o) => o.textContent)).toEqual(["Everyone", "Dina Test", "Eka Test"]);
    await userEvent.selectOptions(member, "Dina Test");
    expect(line).toHaveTextContent("1 task in 1 ticket, all by you, filtered from 3");
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(line).toHaveTextContent("3 tasks in 2 tickets");
    expect(screen.getByLabelText("Member")).toHaveValue("");
  });

  it("filters as you type in Search and shows no match with Clear filters", async () => {
    mount();
    await results();
    const search = screen.getByRole("searchbox", { name: "Search" });
    expect(search).toHaveAttribute("placeholder", "Ticket, title, person, status, project, env, priority");
    await userEvent.type(search, "refund");
    expect(await results()).toHaveTextContent("1 task in 1 ticket, all by Eka Test, filtered from 3");
    await userEvent.type(search, " nothing");
    expect(screen.getByRole("heading", { name: "No tasks match these filters" })).toBeInTheDocument();
    expect(screen.getByText("Try another member or status, or clear the filters.")).toBeInTheDocument();
    const state = screen.getByRole("heading", { name: "No tasks match these filters" }).closest("section") as HTMLElement;
    await userEvent.click(within(state).getByRole("button", { name: "Clear filters" }));
    expect(await results()).toHaveTextContent("3 tasks in 2 tickets");
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("");
  });

  it("counts More filters in a badge hidden at 0", async () => {
    mount();
    await results();
    const button = moreFilters();
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button.querySelector(".badge-count")).not.toBeVisible();
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Project")).toHaveFocus();
    expect(within(screen.getByLabelText("Project")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Any project", "Billing", "OffDay"]);
    expect(within(screen.getByLabelText("Environment")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Any environment", "Created", "Dev", "Prod"]);
    expect(within(screen.getByLabelText("Priority")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Any priority", "High", "Medium", "Low"]);
    expect(screen.getByLabelText("Started from")).toHaveAttribute("type", "date");
    expect(screen.getByLabelText("Started until")).toHaveAttribute("type", "date");
    await userEvent.selectOptions(screen.getByLabelText("Environment"), "Prod");
    await userEvent.click(screen.getByRole("checkbox", { name: "Done without actual hours" }));
    expect(button.querySelector(".badge-count")).toBeVisible();
    expect(button.querySelector(".badge-count")).toHaveTextContent("2");
    expect(screen.getByRole("heading", { name: "No tasks match these filters" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Done without actual hours" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Only my tasks" }));
    expect(button.querySelector(".badge-count")).toHaveTextContent("2");
  });

  it("keeps a chosen member and project that have no option in this sprint selected, by name", async () => {
    // Budi has no Member access and no task here; Automation Test is not a QA task project.
    sessionStorage.setItem("qa-filters:t1:qa", JSON.stringify({ memberId: "m3", projectId: "pa" }));
    mount();
    await screen.findByRole("heading", { name: "No tasks match these filters" });
    const member = screen.getByLabelText("Member") as HTMLSelectElement;
    expect(member).toHaveValue("m3");
    expect(member.selectedOptions[0]).toHaveTextContent("Budi Admin");
    const project = screen.getByLabelText("Project") as HTMLSelectElement;
    expect(project).toHaveValue("pa");
    expect(project.selectedOptions[0]).toHaveTextContent("Automation Test");
  });

  it("names a kept member and project that are not known at all", async () => {
    sessionStorage.setItem("qa-filters:t1:qa", JSON.stringify({ memberId: "gone", projectId: "gone-project" }));
    mount();
    await screen.findByRole("heading", { name: "No tasks match these filters" });
    expect((screen.getByLabelText("Member") as HTMLSelectElement).selectedOptions[0]).toHaveTextContent("Unknown person");
    expect((screen.getByLabelText("Project") as HTMLSelectElement).selectedOptions[0]).toHaveTextContent("Unknown project");
  });

  it("lists the five statuses and the seven sorts", async () => {
    mount();
    await results();
    expect(within(screen.getByLabelText("Status")).getAllByRole("option").map((o) => o.textContent))
      .toEqual(["Any status", "To Do", "In Progress", "Done", "Blocked", "Pending"]);
    expect(within(screen.getByLabelText("Sort by")).getAllByRole("option")).toHaveLength(7);
  });

  it("keeps the filters per team and track for the session", async () => {
    const first = mount();
    await results();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "refund");
    expect(JSON.parse(sessionStorage.getItem("qa-filters:t1:qa") ?? "{}")).toMatchObject({ search: "refund" });
    first.unmount();
    mount();
    expect(await results()).toHaveTextContent("filtered from 3");
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("refund");
  });

  it("returns to the scroll position in the history state once the list is on screen, and only once", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    let resolve: (v: Task[]) => void = () => {};
    vi.mocked(listTasks).mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    mount({ state: { scrollY: 480 } });
    await screen.findByLabelText("Sprint");
    expect(scrollTo).not.toHaveBeenCalled();
    resolve([MINE, EKA_PROD, EKA_DONE]);
    await results();
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 480));
    await userEvent.selectOptions(screen.getByLabelText("Sprint"), "q1");
    await screen.findByLabelText("Sprint");
    await results();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("does not scroll without a position in the history state", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    mount();
    await results();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("TaskPage list", () => {
  it("hides the Owner column when every shown task has one owner", async () => {
    vi.mocked(listTasks).mockResolvedValue([MINE, MINE_2]);
    mount();
    expect(await results()).toHaveTextContent("2 tasks in 2 tickets, all by you");
    expect(screen.queryByText("Owner")).not.toBeInTheDocument();
  });

  it("shows the Owner column with two owners", async () => {
    mount();
    await results();
    expect(screen.getByText("Owner")).toBeInTheDocument();
  });

  it("shows the closed banner and no controls in a closed sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([{ ...Q2, closed: true }, A1, Q1]);
    mount();
    await results();
    expect(screen.getByRole("note")).toHaveTextContent("Sprint2 is closed. Tasks and capacity are read only.");
    expect(screen.queryByRole("button", { name: "Add new task" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Status of/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Actual hours for/)).not.toBeInTheDocument();
  });

  it("swaps Add new task for the unsaved count with two changes", async () => {
    vi.mocked(listTasks).mockResolvedValue([MINE, MINE_2, EKA_PROD]);
    mount();
    await results();
    expect(screen.getByRole("button", { name: "Add new task" })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" }), "Done");
    expect(screen.getByRole("button", { name: "Add new task" })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2146 Dev", { selector: "select" }), "Blocked");
    expect(screen.getByText("2 unsaved changes")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add new task" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard all" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save all" }));
    await waitFor(() => expect(saveInlineEdits).toHaveBeenCalledWith({}, [{ id: "a", status: "Done" }, { id: "d", status: "Blocked" }]));
    await waitFor(() => expect(listTasks).toHaveBeenCalledTimes(2));
    expect(listSprints).toHaveBeenCalledTimes(2);
  });

  it("reloads the list and the sprints after a refused save and keeps the message", async () => {
    vi.mocked(saveInlineEdits).mockRejectedValue(new UserError(OWN_ONLY));
    mount();
    await results();
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" }), "Done");
    vi.mocked(listSprints).mockResolvedValue([{ ...Q2, closed: true }, A1, Q1]);
    await userEvent.click(screen.getByRole("button", { name: "Save BILL-2145 Dev" }));
    expect(await screen.findByText(OWN_ONLY)).toBeInTheDocument();
    expect(await screen.findByRole("note")).toHaveTextContent("Sprint2 is closed.");
    expect(listTasks).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText(/^Status of/)).not.toBeInTheDocument();
  });

  it("asks before changing the sprint with edits, and Cancel keeps the sprint", async () => {
    mount();
    await results();
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" }), "Done");
    await userEvent.selectOptions(screen.getByLabelText("Sprint"), "q1");
    const dialog = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    expect(dialog).toHaveTextContent("You have 1 unsaved change. They will be lost.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("Sprint")).toHaveValue("q2");
    expect(listTasks).toHaveBeenCalledTimes(1);

    await userEvent.selectOptions(screen.getByLabelText("Sprint"), "q1");
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(listTasks).toHaveBeenLastCalledWith({}, "t1", { sprintIds: ["q1"], track: "qa" }));
    expect(screen.getByLabelText("Sprint")).toHaveValue("q1");
  });

  it("groups a two-week automation sprint by week", async () => {
    vi.mocked(listTasks).mockResolvedValue([
      task({ id: "w1", sprintId: "a1", track: "automation", ticketId: "au1", ticketCode: "AUTO-100", startDate: "2026-12-01", endDate: "2026-12-02" }),
      task({ id: "w2", sprintId: "a1", track: "automation", ticketId: "au2", ticketCode: "AUTO-101", startDate: "2026-12-08", endDate: "2026-12-09" }),
      task({ id: "w3", sprintId: "a1", track: "automation", ticketId: "au3", ticketCode: "AUTO-102", startDate: null, endDate: null }),
    ]);
    mount({ track: "automation" });
    await results();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Week of 7 Dec to 11 Dec 1", "Week of 30 Nov to 4 Dec 1", "No start date 1",
    ]);
  });

  it("does not group a one-week automation sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([Q2, { ...A1, endDate: "2026-12-04" }]);
    vi.mocked(listTasks).mockResolvedValue([task({ id: "w1", sprintId: "a1", track: "automation", ticketCode: "AUTO-100", startDate: "2026-12-01" })]);
    mount({ track: "automation" });
    await results();
    expect(screen.queryByText(/^Week of/)).not.toBeInTheDocument();
  });

  it("reopens the form as a Prod task from Copy as Prod task", async () => {
    mount();
    await results();
    await userEvent.click(screen.getByRole("button", { name: "Edit BILL-2145 Dev" }));
    const edit = await screen.findByRole("dialog", { name: "Edit BILL-2145 Dev" });
    await userEvent.click(within(edit).getByRole("button", { name: "Copy as Prod task" }));
    const copy = await screen.findByRole("dialog", { name: "New task from BILL-2145" });
    expect(within(copy).getByLabelText("Environment")).toHaveValue("Prod");
    expect(within(copy).getByLabelText("Ticket")).toHaveValue("BILL-2145");
  });
});

describe("Export these", () => {
  const button = () => screen.getByRole("button", { name: "Export these" });

  it("opens Export with the sprint, the type and every filter of the list", async () => {
    mount();
    await results();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "eka");
    await userEvent.click(moreFilters());
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Environment" }), "Prod");
    await userEvent.click(button());
    const criteria: unknown = JSON.parse((await screen.findByLabelText("criteria")).textContent!);
    expect(criteria).toMatchObject({
      what: "tasks", sprintIds: ["q2"], tracks: ["qa"], environments: ["Prod"], search: "eka", memberIds: null, statuses: null, priorities: null,
    });
  });

  it("is not offered when no task matches", async () => {
    mount();
    await results();
    expect(button()).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "nothing like this");
    expect(await screen.findByText("No tasks match these filters")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Export these" })).not.toBeInTheDocument();
  });

  it("asks before leaving unsaved edits, and Cancel changes nothing", async () => {
    const earlier = defaultCriteria(Q1, null, "2026-12-21");
    savedCriteria.set("u1:t1", earlier);
    mount();
    await results();
    const status = screen.getAllByRole("combobox", { name: /^Status/ }).find((s) => s.closest(".task-list"))!;
    await userEvent.selectOptions(status, "Blocked");
    await userEvent.click(button());
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("criteria")).not.toBeInTheDocument();
    expect(status).toHaveValue("Blocked");
    expect(savedCriteria.get("u1:t1")).toBe(earlier);
    savedCriteria.clear();
  });
});
