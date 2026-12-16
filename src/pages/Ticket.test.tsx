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
  getTicket: vi.fn(), listOwners: vi.fn(), listProjectDetails: vi.fn(), saveTask: vi.fn(), deleteTask: vi.fn(), ticketPrefill: vi.fn(),
}));

import { UserError } from "../lib/errors";
import { listProjects, listSprints, workCounts, type Sprint, type Track } from "../lib/planning";
import { OWN_ONLY, getTicket, listOwners, listProjectDetails, saveTask, ticketPrefill, type Owner, type ProjectDetail, type Task } from "../lib/work";
import { SprintChoiceProvider } from "../team/SprintChoice";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { task } from "./tasks/fixtures";
import { Ticket } from "./Ticket";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const Q2 = sprint({ id: "q2", name: "Sprint2", isActive: true });
const Q1 = sprint({ id: "q1", name: "Sprint1", startDate: "2026-11-01", endDate: "2026-11-30", capacityMonth: "2026-11-01", closed: true });
const A1 = sprint({ id: "a1", name: "AutoSprint1", track: "automation", startDate: "2026-11-30", endDate: "2026-12-11", isActive: true });
const SPRINTS = [Q2, A1, Q1];
const owner = (memberId: string, name: string, o: Partial<Owner> = {}): Owner => ({ memberId, name, isYou: false, isMember: true, active: true, ...o });
const OWNERS: Owner[] = [owner("m1", "Dina Test", { isYou: true }), owner("m2", "Eka Test")];
const project = (id: string, name: string, tracks: Track[]): ProjectDetail => ({ id, name, tracks, prefixes: [], active: true });
const PROJECTS = [project("p1", "Billing", ["qa"]), project("p2", "Checkout", ["qa"]), project("pa", "Automation Test", ["automation"])];

const t = (id: string, o: Partial<Task> = {}) => task({ id, ticketUrl: "https://example.atlassian.net/browse/BILL-2145", ...o });
// Newest first, as getTicket returns them.
const MINE_OPEN = t("open", {
  sprintId: "q2", environment: "Dev", status: "In Progress", startDate: "2026-12-02", endDate: "2026-12-04", estHours: 4, actualHours: 2,
  priority: "High", links: ["https://docs.google.com/spreadsheets/d/1abc/edit"], notes: "Retest after the fix.", createdAt: "2026-12-02T09:00:00Z",
});
const EKA_NO_START = t("eka", {
  sprintId: "q2", ownerId: "m2", environment: "Prod", status: "To Do", startDate: null, endDate: null, estHours: 2, actualHours: null,
  projectId: "p2", projectName: "Checkout", createdAt: "2026-12-03T09:00:00Z",
});
const MINE_CLOSED = t("closed", {
  sprintId: "q1", environment: "Dev", status: "Done", startDate: "2026-11-10", endDate: null, estHours: 3, actualHours: 3, createdAt: "2026-11-10T09:00:00Z",
});
const TASKS = [EKA_NO_START, MINE_OPEN, MINE_CLOSED];
const TICKET = { id: "tk1", code: "BILL-2145", title: "Invoice rounding", url: "https://example.atlassian.net/browse/BILL-2145", tasks: TASKS };

function Here() {
  const location = useLocation();
  return <p>Page {location.pathname}</p>;
}

type Entry = string | { pathname: string; state: unknown };
function mount(o: { entries?: Entry[]; isMember?: boolean } = {}) {
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 3, isAdmin: true, isMember: o.isMember ?? true, memberId: "m1" };
  const entries = o.entries ?? ["/t/t1/ticket/BILL-2145"];
  const router = createMemoryRouter([{
    element: (
      <ConfirmProvider><ToastProvider><UnsavedProvider>
        <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}>
          <SprintChoiceProvider><Outlet /></SprintChoiceProvider>
        </TeamContext.Provider>
      </UnsavedProvider></ToastProvider></ConfirmProvider>
    ),
    children: [
      { path: "/t/t1/ticket/:code", element: <Ticket /> },
      { path: "/t/t1/qa", element: <Here /> },
      { path: "/t/t1/automation", element: <Here /> },
      { path: "/t/t1/my-work", element: <Here /> },
      { path: "/t/t1", element: <Here /> },
    ],
  }], { initialEntries: entries, initialIndex: entries.length - 1 });
  render(<RouterProvider router={router} />);
  return router;
}

const facts = () => Object.fromEntries(
  within(screen.getByRole("banner")).getAllByRole("term").map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]),
);
const rows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) => within(row).getAllByRole("cell");

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  window.scrollTo = vi.fn();
  vi.mocked(listSprints).mockReset().mockResolvedValue(SPRINTS);
  vi.mocked(listProjects).mockReset().mockResolvedValue(PROJECTS);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
  vi.mocked(getTicket).mockReset().mockResolvedValue(TICKET);
  vi.mocked(listOwners).mockReset().mockResolvedValue(OWNERS);
  vi.mocked(listProjectDetails).mockReset().mockResolvedValue(PROJECTS);
  vi.mocked(saveTask).mockReset().mockResolvedValue("new");
  vi.mocked(ticketPrefill).mockReset().mockResolvedValue(null);
});

describe("Ticket", () => {
  it("shows a loading state first", async () => {
    mount();
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("BILL-2145 Invoice rounding");
  });

  it("shows the title, crumbs and facts with summed hours", async () => {
    mount();
    expect(await screen.findByRole("heading", { level: 1, name: "BILL-2145 Invoice rounding" })).toBeInTheDocument();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Billing QA" })).toHaveAttribute("href", "/t/t1");
    expect(within(crumbs).getByRole("link", { name: "QA tasks" })).toHaveAttribute("href", "/t/t1/qa");
    expect(within(crumbs).getByText("BILL-2145")).toHaveAttribute("aria-current", "page");
    expect(facts()).toEqual({
      People: "Dina Test, Eka Test",
      Project: "Billing, Checkout",
      Type: "QA task",
      Hours: "9 est, 5 actual",
      Links: expect.stringContaining("Jira"),
    });
    const links = within(screen.getByRole("banner")).getAllByRole("link", { name: /opens in a new tab/ });
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "https://example.atlassian.net/browse/BILL-2145", "https://docs.google.com/spreadsheets/d/1abc/edit",
    ]);
    expect(document.title).toBe("BILL-2145 - Billing QA - QA Task Manager");
  });

  it("says No title, No project and leaves out Links when there are none", async () => {
    vi.mocked(getTicket).mockResolvedValue({
      ...TICKET, title: null, url: null, tasks: [t("x", { ticketUrl: null, ticketTitle: null, projectId: null, projectName: null, estHours: null })],
    });
    mount();
    const h1 = await screen.findByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("BILL-2145 No title");
    expect(within(h1).getByText("No title")).toHaveClass("muted");
    expect(facts()).toEqual({ People: "Dina Test", Project: "No project", Type: "QA task", Hours: "0 est, 0 actual" });
  });

  it("lists the history oldest first with no start date last, and the description", async () => {
    mount();
    await screen.findByRole("heading", { level: 2, name: "History" });
    expect(screen.getByText("Every task on this ticket across sprints and people, oldest first.")).toBeInTheDocument();
    const head = within(screen.getByRole("table")).getAllByRole("columnheader").map((th) => th.textContent);
    expect(head).toEqual(["Sprint", "Person", "Environment", "Status", "Priority", "Dates", "Est / actual (h)", "Notes", "Actions"]);
    expect(rows().map((r) => cells(r)[0].textContent)).toEqual(["Sprint1", "Sprint2", "Sprint2"]);
    expect(rows().map((r) => cells(r)[1].textContent)).toEqual(["Dina Test You", "Dina Test You", "Eka Test"]);
    const open = cells(rows()[1]);
    expect(open.map((c) => c.getAttribute("data-label"))).toEqual([
      "Sprint", "Person", "Environment", "Status", "Priority", "Dates", "Est / actual (h)", "Notes", "",
    ]);
    expect(open[2]).toHaveTextContent("Dev");
    expect(open[3]).toHaveTextContent("In Progress");
    expect(open[5]).toHaveTextContent("2 Dec – 4 Dec");
    expect(open[6]).toHaveTextContent("4 / 2");
    expect(open[7]).toHaveTextContent("Retest after the fix.");
    expect(cells(rows()[2])[6]).toHaveTextContent("2 / –");
  });

  it("orders tasks with the same start by created time and leaves off days out", async () => {
    vi.mocked(getTicket).mockResolvedValue({
      ...TICKET,
      tasks: [
        t("late", { startDate: "2026-12-02", sprintId: "q2", createdAt: "2026-12-05T09:00:00Z", environment: "Prod" }),
        t("off", { isOffDay: true, startDate: "2026-11-01", sprintId: "q1" }),
        t("early", { startDate: "2026-12-02", sprintId: "q2", createdAt: "2026-12-01T09:00:00Z", environment: "Created" }),
      ],
    });
    mount();
    await screen.findByRole("table");
    expect(rows().map((r) => cells(r)[2].textContent)).toEqual(["Created", "Prod"]);
  });

  it("shows the Type column only for a ticket with both types", async () => {
    vi.mocked(getTicket).mockResolvedValue({
      ...TICKET, tasks: [t("au", { track: "automation", sprintId: "a1", projectId: "pa", projectName: "Automation Test", createdAt: "2026-12-05T09:00:00Z" }), ...TASKS],
    });
    mount();
    await screen.findByRole("table");
    const head = within(screen.getByRole("table")).getAllByRole("columnheader").map((th) => th.textContent);
    expect(head.slice(0, 3)).toEqual(["Sprint", "Type", "Person"]);
    expect(facts().Type).toBe("QA task, Automation");
    expect(rows().map((r) => cells(r)[1].textContent)).toContain("Automation");
  });

  it("offers Edit only on my rows in open sprints", async () => {
    mount();
    await screen.findByRole("table");
    expect(screen.getAllByRole("button", { name: /^Edit/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Edit BILL-2145 Dev"]);
    expect(within(rows()[1]).getByRole("button", { name: "Edit BILL-2145 Dev" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit BILL-2145 Dev" }));
    expect(await screen.findByRole("dialog", { name: "Edit BILL-2145 Dev" })).toBeInTheDocument();
  });

  it("offers no Edit and no Add new task without Member access", async () => {
    mount({ isMember: false });
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: /^Edit/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add new task" })).not.toBeInTheDocument();
  });

  it("opens Add new task with the ticket, its newest task and the chosen sprint, then reloads after the save", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Add new task" }));
    const form = await screen.findByRole("dialog", { name: "New task from BILL-2145" });
    expect(within(form).getByLabelText("Ticket")).toHaveValue("BILL-2145");
    expect(within(form).getByLabelText("Title")).toHaveValue("Invoice rounding");
    expect(within(form).getByLabelText("Project")).toHaveValue("p2");
    expect(within(form).getByLabelText("Status")).toHaveValue("To Do");
    expect(within(form).getByLabelText("Priority")).toHaveValue("High");
    expect(within(form).getByLabelText("Sprint")).toHaveValue("q2");
    expect(within(form).getByLabelText("Ticket link")).toHaveValue("https://example.atlassian.net/browse/BILL-2145");
    vi.mocked(getTicket).mockClear();
    vi.mocked(listSprints).mockClear();
    await userEvent.click(within(form).getByRole("button", { name: "Add task" }));
    expect(saveTask).toHaveBeenCalledWith({}, "t1", null, expect.objectContaining({ ticketCode: "BILL-2145", sprintId: "q2", projectId: "p2", status: "To Do" }));
    await waitFor(() => expect(getTicket).toHaveBeenCalledTimes(1));
    expect(listSprints).toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "New task from BILL-2145" })).not.toBeInTheDocument();
  });

  it("reloads the ticket and the sprints when a save is refused, keeping the form open", async () => {
    vi.mocked(saveTask).mockRejectedValue(new UserError(OWN_ONLY));
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Add new task" }));
    const form = await screen.findByRole("dialog", { name: "New task from BILL-2145" });
    vi.mocked(getTicket).mockClear();
    vi.mocked(listSprints).mockClear();
    await userEvent.click(within(form).getByRole("button", { name: "Add task" }));
    expect(await within(form).findByText(OWN_ONLY)).toBeInTheDocument();
    await waitFor(() => expect(getTicket).toHaveBeenCalledTimes(1));
    expect(listSprints).toHaveBeenCalled();
    expect(form).toBeInTheDocument();
  });

  it("hides Add new task when the newest task's type has no open chosen sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([{ ...Q2, closed: true }, A1, Q1]);
    mount();
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: "Add new task" })).not.toBeInTheDocument();
  });

  it("Back goes back in history when opened from a list in the app", async () => {
    const router = mount({ entries: ["/t/t1/my-work", { pathname: "/t/t1/ticket/BILL-2145", state: { from: "my-work", scrollY: 240 } }] });
    const back = await screen.findByRole("button", { name: "Back to My work" });
    expect(back.querySelector(".vh")).toHaveTextContent(/^to My work$/);
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "My work" })).toHaveAttribute("href", "/t/t1/my-work");
    await userEvent.click(back);
    expect(await screen.findByText("Page /t/t1/my-work")).toBeInTheDocument();
    expect(router.state.historyAction).toBe("POP");
  });

  it("Back returns to the Dashboard when opened from it", async () => {
    const router = mount({ entries: ["/t/t1", { pathname: "/t/t1/ticket/BILL-2145", state: { from: "dashboard", scrollY: 120 } }] });
    const back = await screen.findByRole("button", { name: "Back to Dashboard" });
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/t/t1");
    await userEvent.click(back);
    expect(await screen.findByText("Page /t/t1")).toBeInTheDocument();
    expect(router.state.historyAction).toBe("POP");
  });

  it("Back opens the parent list when the page was opened directly, Automation for an automation ticket", async () => {
    vi.mocked(getTicket).mockResolvedValue({
      ...TICKET, code: "AUTO-100", tasks: [t("au", { track: "automation", sprintId: "a1", ticketCode: "AUTO-100", createdAt: "2026-12-05T09:00:00Z" }), ...TASKS],
    });
    const router = mount({ entries: ["/t/t1/ticket/AUTO-100"] });
    const back = await screen.findByRole("button", { name: "Back to Automation" });
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "Automation" })).toHaveAttribute("href", "/t/t1/automation");
    await userEvent.click(back);
    expect(await screen.findByText("Page /t/t1/automation")).toBeInTheDocument();
    expect(router.state.historyAction).toBe("PUSH");
  });

  it("opens BILL-2145 from bill-2145 in the URL", async () => {
    mount({ entries: ["/t/t1/ticket/bill-2145"] });
    expect(await screen.findByRole("heading", { level: 1, name: "BILL-2145 Invoice rounding" })).toBeInTheDocument();
    expect(getTicket).toHaveBeenCalledWith({}, "t1", "bill-2145");
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText("BILL-2145")).toHaveAttribute("aria-current", "page");
  });

  it("decodes an encoded code in the URL", async () => {
    mount({ entries: ["/t/t1/ticket/BILL%202145"] });
    await screen.findByRole("heading", { level: 1 });
    expect(getTicket).toHaveBeenCalledWith({}, "t1", "BILL 2145");
  });

  it("says an unknown ticket is not in this team, with Back to QA tasks", async () => {
    vi.mocked(getTicket).mockResolvedValue(null);
    mount({ entries: ["/t/t1/ticket/NOPE-1"] });
    expect(await screen.findByRole("heading", { level: 2, name: "Ticket NOPE-1 is not in this team" })).toBeInTheDocument();
    expect(screen.getByText("It may belong to another team, or it was typed wrong.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "NOPE-1" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Back to QA tasks" }));
    expect(await screen.findByText("Page /t/t1/qa")).toBeInTheDocument();
  });

  it("shows a failed load with Try again", async () => {
    vi.mocked(getTicket).mockRejectedValueOnce(new Error("network down"));
    mount();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Something went wrong");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "BILL-2145 Invoice rounding" })).toBeInTheDocument();
  });

  it("shows a failed sprint load with Try again", async () => {
    vi.mocked(listSprints).mockRejectedValueOnce(new Error("network down"));
    mount();
    const alert = await screen.findByRole("alert");
    vi.mocked(listSprints).mockClear();
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(listSprints).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("heading", { level: 1, name: "BILL-2145 Invoice rounding" })).toBeInTheDocument();
  });
});
