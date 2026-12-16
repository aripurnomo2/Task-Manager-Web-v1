import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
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
import { listOwners, listProjectDetails, listTasks, saveInlineEdits, saveTask, ticketPrefill, type Owner, type ProjectDetail } from "../lib/work";
import { SprintChoiceProvider } from "../team/SprintChoice";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { task } from "./tasks/fixtures";
import { MyWork } from "./MyWork";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const Q2 = sprint({ id: "q2", name: "Sprint2", isActive: true });
const Q1 = sprint({ id: "q1", name: "Sprint1", startDate: "2026-11-01", endDate: "2026-11-30", capacityMonth: "2026-11-01" });
const A1 = sprint({ id: "a1", name: "AutoSprint1", track: "automation", startDate: "2026-11-30", endDate: "2026-12-11", isActive: true });
const SPRINTS = [Q2, A1, Q1];
const owner = (memberId: string, name: string, o: Partial<Owner> = {}): Owner => ({ memberId, name, isYou: false, isMember: true, active: true, ...o });
const OWNERS: Owner[] = [owner("m1", "Dina Test", { isYou: true })];
const project = (id: string, name: string, tracks: Track[]): ProjectDetail => ({ id, name, tracks, prefixes: [], active: true });
const PROJECTS = [project("p1", "Billing", ["qa"]), project("pa", "Automation Test", ["automation"])];

const t = (id: string, o: Partial<Parameters<typeof task>[0]> = {}) => task({ sprintId: "q2", ...o, id });
const TASKS = [
  t("a", { status: "Done", ticketId: "tk1", ticketCode: "BILL-2145", createdAt: "2026-12-01T09:00:00Z" }),
  t("b", { status: "Blocked", ticketId: "tk2", ticketCode: "BILL-2146", ticketTitle: "Refund email", createdAt: "2026-12-02T09:00:00Z" }),
  t("c", { status: "To Do", ticketId: "tk3", ticketCode: "BILL-2147", ticketTitle: "Coupon", createdAt: "2026-12-03T09:00:00Z" }),
  t("d", { status: null, ticketId: "tk4", ticketCode: "BILL-2148", ticketTitle: "Imported", createdAt: "2026-12-04T09:00:00Z" }),
  t("e", { status: "Blocked", ticketId: "tk3", ticketCode: "BILL-2147", ticketTitle: "Coupon", createdAt: "2026-12-05T09:00:00Z" }),
  t("x", { sprintId: "a1", track: "automation", status: "In Progress", ticketId: "au1", ticketCode: "AUTO-100", ticketTitle: "Login suite", projectName: "Automation Test" }),
];

function mount(o: { isAdmin?: boolean; isMember?: boolean; state?: unknown } = {}) {
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 3, isAdmin: o.isAdmin ?? true, isMember: o.isMember ?? true, memberId: "m1" };
  const page = (
    <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}>
      <SprintChoiceProvider><MyWork /></SprintChoiceProvider>
    </TeamContext.Provider>
  );
  const router = createMemoryRouter([{
    element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
    children: [
      { path: "/t/t1/my-work", element: page },
      { path: "/t/t1/team", element: <p>Team page</p> },
      { path: "/t/t1/sprints", element: <p>Sprints page</p> },
    ],
  }], { initialEntries: [{ pathname: "/t/t1/my-work", state: o.state ?? null }] });
  return render(<RouterProvider router={router} />);
}

const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(listSprints).mockReset().mockResolvedValue(SPRINTS);
  vi.mocked(listProjects).mockReset().mockResolvedValue(PROJECTS);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
  vi.mocked(listTasks).mockReset().mockResolvedValue(TASKS);
  vi.mocked(listOwners).mockReset().mockResolvedValue(OWNERS);
  vi.mocked(listProjectDetails).mockReset().mockResolvedValue(PROJECTS);
  vi.mocked(saveInlineEdits).mockReset().mockResolvedValue(1);
  vi.mocked(saveTask).mockReset().mockResolvedValue("new");
  // The form looks up a typed ticket, and waits for that lookup before saving.
  vi.mocked(ticketPrefill).mockReset().mockResolvedValue(null);
});

describe("MyWork", () => {
  it("returns to the scroll position in the history state once the list is on screen, and only once", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    mount({ state: { scrollY: 300 } });
    await screen.findByRole("radio", { name: "QA tasks (5)" });
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 300));
    await userEvent.click(screen.getByRole("radio", { name: "Automation (1)" }));
    expect(await screen.findByRole("heading", { level: 2, name: "In Progress 1" })).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("shows the header, the segment counts and the status groups in order, leaving empty ones out", async () => {
    mount();
    expect(screen.getByRole("heading", { level: 1, name: "My work" })).toBeInTheDocument();
    expect(screen.getByText("Your own tasks. Change status or actual hours, then save once.")).toBeInTheDocument();
    expect(await screen.findByRole("radio", { name: "QA tasks (5)" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Automation (1)" })).not.toBeChecked();
    expect(screen.getByRole("group", { name: "Type of work" })).toBeInTheDocument();
    expect(headings()).toEqual(["Blocked 2", "To Do 1", "Done 1", "No status 1"]);
    expect(listTasks).toHaveBeenCalledWith({}, "t1", { sprintIds: ["q2", "a1"], ownerId: "m1" });
    expect(screen.queryByText("Owner")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Expand all" })).toHaveLength(1);
  });

  it("switches type, remembers it and shows that type's sprint", async () => {
    const first = mount();
    await userEvent.click(await screen.findByRole("radio", { name: "Automation (1)" }));
    expect(await screen.findByLabelText("Automation sprint")).toHaveValue("a1");
    expect(await screen.findByRole("heading", { level: 2, name: "In Progress 1" })).toBeInTheDocument();
    expect(sessionStorage.getItem("qa-mine-track:t1")).toBe("automation");
    first.unmount();
    mount();
    expect(await screen.findByRole("radio", { name: "Automation (1)" })).toBeChecked();
  });

  it("asks before switching type with unsaved edits", async () => {
    mount();
    await screen.findByRole("radio", { name: "QA tasks (5)" });
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" }), "Blocked");
    await userEvent.click(screen.getByRole("radio", { name: "Automation (1)" }));
    const dialog = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    expect(dialog).toHaveTextContent("You have 1 unsaved change. They will be lost.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("radio", { name: "QA tasks (5)" })).toBeChecked();
    expect(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" })).toHaveValue("Blocked");
    await userEvent.click(screen.getByRole("radio", { name: "Automation (1)" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", { name: "Discard changes" }));
    expect(await screen.findByRole("radio", { name: "Automation (1)" })).toBeChecked();
  });

  it("says there are no QA tasks, with Add new task in an open sprint", async () => {
    vi.mocked(listTasks).mockResolvedValue([]);
    mount();
    expect(await screen.findByRole("heading", { name: "You have no QA tasks in Sprint2" })).toBeInTheDocument();
    expect(screen.getByText("Add what you work on this sprint and it shows up here.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "QA tasks (0)" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add new task" }));
    expect(await screen.findByRole("dialog", { name: "New task" })).toBeInTheDocument();
  });

  it("says there are no automation tasks, and that a closed sprint is closed", async () => {
    vi.mocked(listTasks).mockResolvedValue([]);
    vi.mocked(listSprints).mockResolvedValue([Q2, { ...A1, closed: true }, Q1]);
    sessionStorage.setItem("qa-mine-track:t1", "automation");
    mount();
    expect(await screen.findByRole("heading", { name: "You have no automation tasks in AutoSprint1" })).toBeInTheDocument();
    expect(screen.getByText("This sprint is closed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add new task" })).not.toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("AutoSprint1 is closed.");
  });

  it("shows the Admin only state with a link to Team", async () => {
    mount({ isMember: false });
    expect(await screen.findByRole("heading", { name: "You have Admin access only" })).toBeInTheDocument();
    expect(screen.getByText("Logging tasks needs Member access. An admin can add it on the Team page.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Team" })).toHaveAttribute("href", "/t/t1/team");
    expect(screen.queryByText("Your own tasks. Change status or actual hours, then save once.")).not.toBeInTheDocument();
    expect(listTasks).not.toHaveBeenCalled();
  });

  it("shows a failed sprint load with Try again, and a failed task load too", async () => {
    vi.mocked(listSprints).mockRejectedValueOnce(new UserError("Sprints could not be loaded."));
    mount();
    expect(await screen.findByText("Sprints could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText(/has no sprint yet/)).not.toBeInTheDocument();
    vi.mocked(listTasks).mockRejectedValueOnce(new UserError("The list could not be loaded."));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("The list could not be loaded.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("radio", { name: "QA tasks (5)" })).toBeInTheDocument();
  });

  it("shows the no sprint state for a type without a sprint, keeping the segment", async () => {
    vi.mocked(listSprints).mockResolvedValue([Q2]);
    sessionStorage.setItem("qa-mine-track:t1", "automation");
    mount();
    expect(await screen.findByRole("heading", { name: "This team has no automation sprint yet" })).toBeInTheDocument();
    expect(await screen.findByRole("radio", { name: "QA tasks (5)" })).toBeInTheDocument();
  });

  it("saves several inline edits with Save all, then reloads the list and the sprints", async () => {
    mount();
    await screen.findByRole("radio", { name: "QA tasks (5)" });
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" }), "Blocked");
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2148 Dev", { selector: "select" }), "Done");
    expect(screen.getByText("2 unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save all" }));
    await waitFor(() => expect(saveInlineEdits).toHaveBeenCalledWith({}, [{ id: "a", status: "Blocked" }, { id: "d", status: "Done" }]));
    await waitFor(() => expect(listTasks).toHaveBeenCalledTimes(2));
    expect(listSprints).toHaveBeenCalledTimes(2);
  });

  it("reloads after a refused save and shows the closed banner", async () => {
    vi.mocked(saveInlineEdits).mockRejectedValue(new UserError("You can only edit your own tasks in open sprints."));
    mount();
    await screen.findByRole("radio", { name: "QA tasks (5)" });
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" }), "Blocked");
    vi.mocked(listSprints).mockResolvedValue([{ ...Q2, closed: true }, A1, Q1]);
    await userEvent.click(screen.getByRole("button", { name: "Save BILL-2145 Dev" }));
    expect(await screen.findByText("You can only edit your own tasks in open sprints.")).toBeInTheDocument();
    expect(await screen.findByRole("note")).toHaveTextContent("Sprint2 is closed.");
    expect(listTasks).toHaveBeenCalledTimes(2);
  });

  it("keeps focus on the chosen segment radio after switching type", async () => {
    mount();
    await screen.findByRole("radio", { name: "QA tasks (5)" });
    await userEvent.click(screen.getByRole("radio", { name: "Automation (1)" }));
    expect(await screen.findByRole("heading", { level: 2, name: "In Progress 1" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Automation (1)" })).toHaveFocus();
  });

  it("asks before a task saved into another sprint of the other type moves the view, and Cancel keeps the edits and the view", async () => {
    const A0 = sprint({ id: "a0", name: "AutoSprint0", track: "automation", startDate: "2026-11-02", endDate: "2026-11-13", capacityMonth: "2026-11-01" });
    vi.mocked(listSprints).mockResolvedValue([Q2, A1, A0, Q1]);
    mount();
    await screen.findByRole("radio", { name: "QA tasks (5)" });
    await userEvent.selectOptions(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" }), "Blocked");
    await userEvent.click(screen.getByRole("button", { name: "Add new task" }));
    const form = await screen.findByRole("dialog", { name: "New task" });
    await userEvent.click(within(form).getByRole("radio", { name: "Automation" }));
    await userEvent.type(within(form).getByLabelText("Ticket", { exact: true }), "AUTO-100");
    await userEvent.selectOptions(within(form).getByLabelText("Project"), "Automation Test");
    await userEvent.click(within(form).getByText("Links, notes and sprint"));
    await userEvent.selectOptions(within(form).getByLabelText("Sprint"), "a0");
    await userEvent.click(within(form).getByRole("button", { name: "Add task" }));
    const ask = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    expect(saveTask).toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("radio", { name: /^QA tasks/ })).toBeChecked();
    expect(screen.getByLabelText("Status of BILL-2145 Dev", { selector: "select" })).toHaveValue("Blocked");
  });
});
