import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../lib/work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/work")>()),
  saveTask: vi.fn(),
  deleteTask: vi.fn(),
  ticketPrefill: vi.fn(),
}));
vi.mock("../../team/SprintChoice", () => ({ useSprintChoice: vi.fn() }));

import { UserError } from "../../lib/errors";
import type { Sprint } from "../../lib/planning";
import { OWN_ONLY, deleteTask, saveTask, ticketPrefill, type ProjectDetail, type Task } from "../../lib/work";
import { useSprintChoice } from "../../team/SprintChoice";
import { ConfirmProvider } from "../../ui/ConfirmDialog";
import { ToastProvider } from "../../ui/Toast";
import { UnsavedProvider } from "../../ui/unsaved";
import { TaskForm, taskLabel } from "./TaskForm";

const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name" | "track">): Sprint => ({
  startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const SPRINTS = [
  sprint({ id: "q2", name: "Sprint2", track: "qa" }),
  sprint({ id: "q1", name: "Sprint1", track: "qa", startDate: "2026-11-01", endDate: "2026-11-30" }),
  sprint({ id: "qc", name: "SprintOld", track: "qa", startDate: "2026-10-01", endDate: "2026-10-31", closed: true }),
  sprint({ id: "a1", name: "AutoSprint1", track: "automation" }),
];
const project = (id: string, name: string, tracks: ProjectDetail["tracks"], prefixes: string[] = [], active = true): ProjectDetail => ({ id, name, tracks, prefixes, active });
const PROJECTS = [
  project("p-bill", "Billing", ["qa"], ["BILL"]),
  project("p-auto", "Automation Test", ["automation"], ["AUTO"]),
  project("p-off", "OffDay", ["qa", "automation"]),
  project("p-old", "Retired", ["qa"], ["OLD"], false),
];

const onDone = vi.fn();
const onClose = vi.fn();
const onCopyAsProd = vi.fn();
const onStale = vi.fn();

function mount(o: { task?: Task | null; preset?: Parameters<typeof TaskForm>[0]["preset"] } = {}) {
  const form = (
    <TaskForm
      teamId="t1" me="Dina Test" projects={PROJECTS} task={o.task ?? null} preset={o.preset}
      onDone={onDone} onCopyAsProd={onCopyAsProd} onClose={onClose} onStale={onStale}
    />
  );
  const router = createMemoryRouter([{
    element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
    children: [{ path: "/", element: form }],
  }]);
  render(<RouterProvider router={router} />);
}

const task = (o: Partial<Task> = {}): Task => ({
  id: "w1", sprintId: "q2", track: "qa", ownerId: "m1", ticketId: "k1", ticketCode: "BILL-2145", ticketTitle: "Fix totals", ticketUrl: "https://example.com/t",
  projectId: "p-bill", projectName: "Billing", isOffDay: false, environment: "Dev", priority: "High", status: "In Progress",
  startDate: "2026-12-02", endDate: "2026-12-04", estHours: 4, actualHours: 2, links: [], notes: null, createdAt: "2026-12-01T00:00:00Z", ...o,
});

const f = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const type = async (label: string, text: string) => { await userEvent.type(f(label), text); };
const submit = (label = "Add task") => userEvent.click(screen.getByRole("button", { name: label }));
const alertText = () => screen.getByRole("alert").textContent;

beforeEach(() => {
  vi.mocked(saveTask).mockReset().mockResolvedValue("new");
  vi.mocked(deleteTask).mockReset().mockResolvedValue(undefined);
  vi.mocked(ticketPrefill).mockReset().mockResolvedValue(null);
  vi.mocked(useSprintChoice).mockReturnValue({
    sprints: SPRINTS, chosen: (t) => (t === "qa" ? SPRINTS[0] : SPRINTS[3]), choose: vi.fn(), reload: vi.fn(), openCounts: null, refreshCounts: vi.fn(), error: null, loaded: true,
  });
  onDone.mockReset();
  onClose.mockReset();
  onCopyAsProd.mockReset();
  onStale.mockReset().mockResolvedValue(undefined);
});

describe("taskLabel", () => {
  it("names off days, imported tasks and ticket tasks", () => {
    expect(taskLabel({ isOffDay: true, ticketCode: null, environment: null, startDate: "2026-12-01" })).toBe("Off day 1 Dec");
    expect(taskLabel({ isOffDay: true, ticketCode: null, environment: null, startDate: null })).toBe("Off day");
    expect(taskLabel({ isOffDay: false, ticketCode: null, environment: "Dev", startDate: null })).toBe("task without a ticket");
    expect(taskLabel({ isOffDay: false, ticketCode: "BILL-2145", environment: "Dev", startDate: null })).toBe("BILL-2145 Dev");
  });
});

describe("TaskForm new task", () => {
  it("saves a QA task with the defaults and toasts", async () => {
    mount();
    expect(screen.getByRole("dialog", { name: "New task" })).toBeInTheDocument();
    expect(screen.getByText("Owner: Dina Test (you)")).toBeInTheDocument();
    expect(f("Ticket")).toHaveFocus();
    expect(screen.getByText("Type a known ticket to fill in its title, link and project.")).toBeInTheDocument();
    await type("Ticket", " BILL-2145 ");
    await userEvent.selectOptions(f("Project"), "Billing");
    await submit();
    expect(saveTask).toHaveBeenCalledWith({}, "t1", null, {
      ticketCode: "BILL-2145", title: null, url: null, sprintId: "q2", track: "qa", projectId: "p-bill", environment: "Dev",
      priority: "Medium", status: "To Do", startDate: null, endDate: null, estHours: null, actualHours: null, links: [], notes: null,
    });
    expect(await screen.findByText("Task added: BILL-2145 Dev.")).toBeInTheDocument();
    expect(onDone).toHaveBeenCalledWith({ kind: "added", sprintId: "q2", track: "qa" });
  });

  it("lists only active projects of the type and open sprints newest first", () => {
    mount();
    const projects = within(f("Project")).getAllByRole("option").map((o) => o.textContent);
    expect(projects).toEqual(["Choose a project", "Billing", "OffDay"]);
  });

  it("lists open sprints of the type in the fold", async () => {
    mount();
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    const names = within(f("Sprint")).getAllByRole("option").map((o) => o.textContent);
    expect(names).toEqual(["Sprint2 (1 Dec to 31 Dec)", "Sprint1 (1 Nov to 30 Nov)"]);
  });

  it("starts a new Automation task on Automation Test", async () => {
    mount({ preset: { track: "automation" } });
    expect(f("Project").value).toBe("p-auto");
    expect(screen.getByRole("radio", { name: "Automation" })).toBeChecked();
  });

  it("titles a task made from a ticket", () => {
    mount({ preset: { track: "qa", ticketCode: "BILL-2145", projectId: "p-bill" } });
    expect(screen.getByRole("dialog", { name: "New task from BILL-2145" })).toBeInTheDocument();
    expect(f("Ticket").value).toBe("BILL-2145");
  });

  it("looks up a preset ticket once on open; the preset type, project and title win", async () => {
    vi.mocked(ticketPrefill).mockResolvedValue({ code: "BILL-2145", title: "Known title", url: "https://example.com/known", track: "automation", projectId: "p-auto", taskCount: 2 });
    mount({ preset: { track: "qa", ticketCode: "BILL-2145", title: "Preset title", projectId: "p-bill", sprintId: "q1" } });
    // The preset values were kept, so the hint does not claim the type and project were filled in.
    expect(await screen.findByText("Known ticket with 2 tasks.")).toBeInTheDocument();
    expect(ticketPrefill).toHaveBeenCalledTimes(1);
    expect(ticketPrefill).toHaveBeenCalledWith({}, "t1", "BILL-2145");
    expect(f("Title").value).toBe("Preset title");
    expect(screen.getByRole("radio", { name: "QA task" })).toBeChecked();
    expect(f("Project").value).toBe("p-bill");
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    expect(f("Ticket link").value).toBe("https://example.com/known");
    expect(f("Sprint").value).toBe("q1");
    await new Promise((r) => setTimeout(r, 350));
    expect(ticketPrefill).toHaveBeenCalledTimes(1);
  });

  it("says a preset ticket is new and keeps the preset type", async () => {
    mount({ preset: { track: "qa", ticketCode: "AUTO-9" } });
    expect(await screen.findByText("New ticket. It is created when you add the task.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "QA task" })).toBeChecked();
    expect(f("Project").value).toBe("");
  });

  it("fills only an empty title and link from a known ticket and sets type and project", async () => {
    vi.mocked(ticketPrefill).mockResolvedValue({ code: "AUTO-100", title: "Known title", url: "https://example.com/known", track: "automation", projectId: "p-auto", taskCount: 2 });
    mount();
    await type("Title", "My own title");
    await type("Ticket", "AUTO-100");
    await userEvent.tab();
    expect(await screen.findByText("Known ticket with 2 tasks. Type, title, link and project were filled in.")).toBeInTheDocument();
    expect(ticketPrefill).toHaveBeenCalledWith({}, "t1", "AUTO-100");
    expect(f("Title").value).toBe("My own title");
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    expect(f("Ticket link").value).toBe("https://example.com/known");
    expect(screen.getByRole("radio", { name: "Automation" })).toBeChecked();
    expect(f("Project").value).toBe("p-auto");
    expect(f("Sprint").value).toBe("a1");
  });

  it("ignores a slow lookup of an earlier ticket text", async () => {
    let resolve: (v: Awaited<ReturnType<typeof ticketPrefill>>) => void = () => {};
    vi.mocked(ticketPrefill).mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    mount();
    await type("Ticket", "BILL-1");
    await userEvent.tab();
    await waitFor(() => expect(ticketPrefill).toHaveBeenCalledTimes(1));
    await userEvent.click(f("Ticket"));
    await userEvent.keyboard("2");
    resolve({ code: "BILL-1", title: "Old title", url: "https://example.com/old", track: "qa", projectId: "p-bill", taskCount: 3 });
    await new Promise((r) => setTimeout(r, 20));
    expect(f("Title").value).toBe("");
    expect(f("Project").value).toBe("");
    expect(screen.queryByText(/Known ticket/)).not.toBeInTheDocument();
    expect(screen.getByText("Type a known ticket to fill in its title, link and project.")).toBeInTheDocument();
  });

  it("waits for a lookup still running at submit and saves the ticket's title and link", async () => {
    let resolve: (v: Awaited<ReturnType<typeof ticketPrefill>>) => void = () => {};
    vi.mocked(ticketPrefill).mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    mount({ preset: { track: "automation" } });
    await type("Ticket", "AUTO-100");
    await userEvent.tab();
    await waitFor(() => expect(ticketPrefill).toHaveBeenCalledTimes(1));
    await submit();
    expect(saveTask).not.toHaveBeenCalled();
    resolve({ code: "AUTO-100", title: "Login regression suite", url: "https://example.com/auto-100", track: "automation", projectId: "p-auto", taskCount: 2 });
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveTask).mock.calls[0][3]).toMatchObject({ ticketCode: "AUTO-100", title: "Login regression suite", url: "https://example.com/auto-100" });
    expect(ticketPrefill).toHaveBeenCalledTimes(1);
  });

  it("keeps typed title and link over the ticket's when the lookup finishes at submit", async () => {
    let resolve: (v: Awaited<ReturnType<typeof ticketPrefill>>) => void = () => {};
    vi.mocked(ticketPrefill).mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    mount({ preset: { track: "automation" } });
    await type("Title", "My own title");
    await type("Ticket", "AUTO-100");
    await userEvent.tab();
    await submit();
    resolve({ code: "AUTO-100", title: "Login regression suite", url: "https://example.com/auto-100", track: "automation", projectId: "p-auto", taskCount: 2 });
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(1));
    expect(vi.mocked(saveTask).mock.calls[0][3]).toMatchObject({ title: "My own title", url: "https://example.com/auto-100" });
  });

  it("retries a failed lookup at submit and saves the ticket's title and link", async () => {
    vi.mocked(ticketPrefill)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ code: "AUTO-100", title: "Login regression suite", url: "https://example.com/auto-100", track: "automation", projectId: "p-auto", taskCount: 2 });
    mount({ preset: { track: "automation" } });
    await type("Ticket", "AUTO-100");
    await userEvent.tab();
    await waitFor(() => expect(ticketPrefill).toHaveBeenCalledTimes(1));
    await submit();
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(1));
    expect(ticketPrefill).toHaveBeenCalledTimes(2);
    expect(vi.mocked(saveTask).mock.calls[0][3]).toMatchObject({ ticketCode: "AUTO-100", title: "Login regression suite", url: "https://example.com/auto-100" });
  });

  it("looks up again on blur after a failed lookup", async () => {
    vi.mocked(ticketPrefill)
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValue({ code: "AUTO-100", title: "Login regression suite", url: null, track: "automation", projectId: "p-auto", taskCount: 2 });
    mount();
    await type("Ticket", "AUTO-100");
    await userEvent.tab();
    await waitFor(() => expect(ticketPrefill).toHaveBeenCalledTimes(1));
    await userEvent.click(f("Ticket"));
    await userEvent.tab();
    expect(await screen.findByText("Known ticket with 2 tasks. Type, title, link and project were filled in.")).toBeInTheDocument();
    expect(f("Title").value).toBe("Login regression suite");
  });

  it("refuses to save over a ticket it could not read", async () => {
    vi.mocked(ticketPrefill).mockRejectedValue(new TypeError("Failed to fetch"));
    mount({ preset: { track: "automation" } });
    await type("Ticket", "AUTO-100");
    await userEvent.tab();
    await waitFor(() => expect(ticketPrefill).toHaveBeenCalledTimes(1));
    await submit();
    expect(await screen.findByText("Could not check ticket AUTO-100, so the task was not saved. Check your connection and try again.")).toBeInTheDocument();
    expect(saveTask).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Add task" })).toBeEnabled();
  });

  it("looks up 300 ms after typing stops", async () => {
    vi.mocked(ticketPrefill).mockResolvedValue({ code: "BILL-1", title: "T", url: null, track: "qa", projectId: "p-bill", taskCount: 1 });
    mount();
    await type("Ticket", "BILL-1");
    expect(ticketPrefill).not.toHaveBeenCalled();
    await waitFor(() => expect(ticketPrefill).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("Known ticket with 1 task. Type, title, link and project were filled in.")).toBeInTheDocument();
    expect(f("Title").value).toBe("T");
  });

  it("guesses Automation Test from the prefix of an unknown ticket", async () => {
    mount();
    await type("Ticket", "auto-7");
    await userEvent.tab();
    expect(await screen.findByText("New ticket. It is created when you add the task.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Automation" })).toBeChecked();
    expect(f("Project").value).toBe("p-auto");
  });

  it("guesses a QA project and does not overwrite a chosen one", async () => {
    mount();
    await type("Ticket", "BILL-9");
    await userEvent.tab();
    await waitFor(() => expect(f("Project").value).toBe("p-bill"));
    await userEvent.selectOptions(f("Project"), "OffDay");
    await userEvent.click(screen.getByRole("radio", { name: "QA task" }));
    expect(f("Project").value).toBe("p-off");
  });

  it("switching type resets the project list", async () => {
    mount();
    await userEvent.selectOptions(f("Project"), "Billing");
    await userEvent.click(screen.getByRole("radio", { name: "Automation" }));
    expect(f("Project").value).toBe("");
    expect(within(f("Project")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a project", "Automation Test", "OffDay"]);
  });
});

describe("TaskForm off day", () => {
  it("hides ticket fields, locks hours at 0 and saves without a ticket", async () => {
    mount();
    await userEvent.selectOptions(f("Project"), "OffDay");
    expect(screen.queryByLabelText("Ticket")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Title")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Environment")).not.toBeInTheDocument();
    expect(screen.getByText("Off day: no ticket and 0 hours. Set the dates of the days off.")).toBeInTheDocument();
    expect(f("Estimate (h)")).toBeDisabled();
    expect(f("Estimate (h)").value).toBe("0");
    expect(f("Actual (h)")).toBeDisabled();
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    expect(screen.queryByLabelText("Ticket link")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Other links")).not.toBeInTheDocument();
    await userEvent.type(f("Start date"), "2026-12-08");
    await submit();
    expect(saveTask).toHaveBeenCalledWith({}, "t1", null, expect.objectContaining({
      ticketCode: null, title: null, url: null, links: [], environment: null, estHours: 0, actualHours: 0, projectId: "p-off", startDate: "2026-12-08",
    }));
    expect(await screen.findByText("Task added: Off day 8 Dec.")).toBeInTheDocument();
  });
});

describe("TaskForm validation", () => {
  it("shows every error in order and sends nothing", async () => {
    mount();
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    await type("Ticket link", "ftp://x");
    await type("Other links", "nope");
    await type("Start date", "2026-12-10");
    await type("End date", "2026-12-01");
    await type("Estimate (h)", "-1");
    await type("Actual (h)", "-2");
    await submit();
    expect(alertText()).toBe(
      "Enter a ticket. Choose a project. Ticket link must start with http:// or https://. Each other link must start with http:// or https://. End date cannot be before the start date. Estimate cannot be negative. Actual hours cannot be negative.",
    );
    expect(saveTask).not.toHaveBeenCalled();
    expect(f("Ticket")).toHaveAttribute("aria-invalid", "true");
    expect(f("Ticket")).toHaveFocus();
    expect(f("Project")).toHaveAttribute("aria-invalid", "true");
  });

  it("refuses a ticket of only dashes or the text No ticket", async () => {
    mount();
    await userEvent.selectOptions(f("Project"), "Billing");
    await type("Ticket", " - - ");
    await submit();
    expect(alertText()).toBe("Enter a ticket.");
    await userEvent.clear(f("Ticket"));
    await type("Ticket", "no TICKET");
    await submit();
    expect(alertText()).toBe("Enter a ticket.");
    expect(saveTask).not.toHaveBeenCalled();
  });

  it("opens the fold and focuses the field when a fold field is invalid", async () => {
    mount();
    await userEvent.selectOptions(f("Project"), "Billing");
    await type("Ticket", "BILL-1");
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    await type("Ticket link", "bad");
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    expect(screen.getByText("Links, notes and sprint").closest("details")).not.toHaveAttribute("open");
    await submit();
    expect(screen.getByText("Links, notes and sprint").closest("details")).toHaveAttribute("open");
    expect(alertText()).toBe("Ticket link must start with http:// or https://.");
    await waitFor(() => expect(f("Ticket link")).toHaveFocus());
    expect(f("Ticket link")).toHaveAttribute("aria-invalid", "true");
  });

  it("names the closed-sprint problem when every sprint is closed", async () => {
    vi.mocked(useSprintChoice).mockReturnValue({
      sprints: SPRINTS.map((s) => ({ ...s, closed: true })), chosen: () => null, choose: vi.fn(), reload: vi.fn(), openCounts: null, refreshCounts: vi.fn(), error: null, loaded: true,
    });
    mount();
    await userEvent.selectOptions(f("Project"), "Billing");
    await type("Ticket", "BILL-1");
    await submit();
    expect(alertText()).toBe("Every sprint is closed. Ask an admin to reopen or create one.");
    await userEvent.click(screen.getByRole("radio", { name: "Automation" }));
    await userEvent.selectOptions(f("Project"), "Automation Test");
    await submit();
    expect(alertText()).toBe("Every automation sprint is closed. Ask an admin to reopen or create one.");
  });

  it("treats 1,5 (bad input) and negative hours as errors and an emptied field as null", async () => {
    mount();
    await userEvent.selectOptions(f("Project"), "Billing");
    await type("Ticket", "BILL-1");
    const actual = f("Actual (h)");
    Object.defineProperty(actual, "validity", { configurable: true, value: { badInput: true } });
    await submit();
    expect(alertText()).toBe("Actual hours cannot be negative.");
    expect(saveTask).not.toHaveBeenCalled();
    Object.defineProperty(actual, "validity", { configurable: true, value: { badInput: false } });
    await type("Actual (h)", "3");
    await userEvent.clear(actual);
    await submit();
    expect(saveTask).toHaveBeenCalledWith({}, "t1", null, expect.objectContaining({ actualHours: null, estHours: null }));
  });

  it("summarises the fold", async () => {
    mount();
    expect(screen.getByText("Links, notes and sprint").closest("summary")).not.toHaveTextContent("(");
    await userEvent.click(screen.getByText("Links, notes and sprint"));
    await type("Ticket link", "https://example.com/a");
    await type("Other links", "https://example.com/b");
    await type("Notes", "hello");
    expect(screen.getByText("Links, notes and sprint").closest("summary")).toHaveTextContent("(2 links, notes)");
    await userEvent.selectOptions(f("Sprint"), "q1");
    expect(screen.getByText("Links, notes and sprint").closest("summary")).toHaveTextContent("(2 links, notes, Sprint1)");
  });
});

describe("TaskForm edit", () => {
  it("opens a saved task with a read-only ticket and saves changes", async () => {
    mount({ task: task() });
    expect(screen.getByRole("dialog", { name: "Edit BILL-2145 Dev" })).toBeInTheDocument();
    expect(f("Ticket")).toHaveAttribute("readonly");
    expect(f("Ticket").value).toBe("BILL-2145");
    expect(f("Title").value).toBe("Fix totals");
    expect(screen.getByText("A saved task keeps its ticket. To use another ticket, delete this task and add a new one.")).toBeInTheDocument();
    expect(f("Status")).toHaveFocus();
    await userEvent.selectOptions(f("Status"), "Done");
    await userEvent.clear(f("Title"));
    await submit("Save changes");
    expect(saveTask).toHaveBeenCalledWith({}, "t1", "w1", expect.objectContaining({
      ticketCode: "BILL-2145", title: null, url: "https://example.com/t", status: "Done", priority: "High", estHours: 4, actualHours: 2,
      startDate: "2026-12-02", endDate: "2026-12-04", environment: "Dev",
    }));
    expect(await screen.findByText("Changes saved: BILL-2145 Dev.")).toBeInTheDocument();
    expect(onDone).toHaveBeenCalledWith({ kind: "saved", sprintId: "q2", track: "qa" });
  });

  it("refuses an imported row until ticket, project, environment, status and priority are filled", async () => {
    mount({ task: task({ ticketCode: null, ticketTitle: null, ticketUrl: null, projectId: null, projectName: null, environment: null, status: null, priority: null }) });
    expect(screen.getByRole("dialog", { name: "Edit task without a ticket" })).toBeInTheDocument();
    expect(f("Ticket")).not.toHaveAttribute("readonly");
    expect(f("Ticket").value).toBe("");
    expect(screen.getByText("This task was imported without a ticket. Enter its ticket to save it.")).toBeInTheDocument();
    await submit("Save changes");
    expect(alertText()).toBe("Enter a ticket. Choose a project. Choose an environment. Choose a status. Choose a priority.");
    expect(saveTask).not.toHaveBeenCalled();
    await type("Ticket", "BILL-5");
    await userEvent.selectOptions(f("Project"), "Billing");
    await userEvent.selectOptions(f("Environment"), "Prod");
    await userEvent.selectOptions(f("Status"), "To Do");
    await userEvent.selectOptions(f("Priority"), "Low");
    await submit("Save changes");
    expect(saveTask).toHaveBeenCalledWith({}, "t1", "w1", expect.objectContaining({ ticketCode: "BILL-5", projectId: "p-bill", environment: "Prod", status: "To Do", priority: "Low" }));
  });

  it("keeps a saved project that is no longer listed", () => {
    mount({ task: task({ projectId: "p-old", projectName: "Retired" }) });
    expect(within(f("Project")).getByRole("option", { name: "Retired" })).toBeInTheDocument();
    expect(f("Project").value).toBe("p-old");
  });

  it("stays open and shows the message when the save is refused", async () => {
    vi.mocked(saveTask).mockRejectedValue(new UserError(OWN_ONLY));
    mount({ task: task() });
    await submit("Save changes");
    expect(await screen.findByText(OWN_ONLY)).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(f("Title").value).toBe("Fix totals");
    expect(onStale).toHaveBeenCalledTimes(1);
  });

  it("reloads and stays open when a delete is refused", async () => {
    vi.mocked(deleteTask).mockRejectedValue(new UserError(OWN_ONLY));
    mount({ task: task() });
    await userEvent.click(screen.getByRole("button", { name: "Delete task" }));
    const ask = await screen.findByRole("dialog", { name: "Delete your BILL-2145 Dev task?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Delete task" }));
    expect(await screen.findByText(OWN_ONLY)).toBeInTheDocument();
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("copies a Dev task as a Prod task", async () => {
    mount({ task: task({ links: ["https://example.com/doc"] }) });
    await userEvent.click(screen.getByRole("button", { name: "Copy as Prod task" }));
    expect(onClose).toHaveBeenCalled();
    expect(onCopyAsProd).toHaveBeenCalledWith({
      track: "qa", ticketCode: "BILL-2145", title: "Fix totals", url: "https://example.com/t", links: ["https://example.com/doc"],
      projectId: "p-bill", sprintId: "q2", priority: "High", estHours: 4, environment: "Prod", status: "To Do",
    });
  });

  it("asks before Copy as Prod task drops unsaved edits, and copies the saved task", async () => {
    mount({ task: task() });
    await userEvent.clear(f("Title"));
    await type("Title", "Typed title");
    await userEvent.selectOptions(f("Priority"), "Low");
    await userEvent.click(screen.getByRole("button", { name: "Copy as Prod task" }));
    let ask = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    expect(within(ask).getByText("Your changes to this task are not saved. The Prod task is copied from the saved task.")).toBeInTheDocument();
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(onCopyAsProd).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(f("Title").value).toBe("Typed title");
    await userEvent.click(screen.getByRole("button", { name: "Copy as Prod task" }));
    ask = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    await userEvent.click(within(ask).getByRole("button", { name: "Discard and copy" }));
    await waitFor(() => expect(onCopyAsProd).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalled();
    expect(onCopyAsProd).toHaveBeenCalledWith({
      track: "qa", ticketCode: "BILL-2145", title: "Fix totals", url: "https://example.com/t", links: [],
      projectId: "p-bill", sprintId: "q2", priority: "High", estHours: 4, environment: "Prod", status: "To Do",
    });
  });

  it("offers Copy as Prod task only for a Dev task that is not an off day", () => {
    mount({ task: task({ environment: "Prod" }) });
    expect(screen.queryByRole("button", { name: "Copy as Prod task" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete task" })).toBeInTheDocument();
  });

  it("has no Delete or Copy on a new task and a Close in the head", () => {
    mount();
    expect(screen.queryByRole("button", { name: "Delete task" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy as Prod task" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveClass("form-dialog-wide");
  });

  it("asks before deleting and sends nothing on Cancel", async () => {
    mount({ task: task() });
    await userEvent.click(screen.getByRole("button", { name: "Delete task" }));
    const ask = await screen.findByRole("dialog", { name: "Delete your BILL-2145 Dev task?" });
    expect(within(ask).getByText("This cannot be undone.")).toBeInTheDocument();
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(deleteTask).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete task" }));
    const again = await screen.findByRole("dialog", { name: "Delete your BILL-2145 Dev task?" });
    await userEvent.click(within(again).getByRole("button", { name: "Delete task" }));
    expect(deleteTask).toHaveBeenCalledWith({}, "w1");
    expect(await screen.findByText("Task deleted: BILL-2145 Dev.")).toBeInTheDocument();
    expect(onDone).toHaveBeenCalledWith({ kind: "deleted", sprintId: "q2", track: "qa" });
  });
});

describe("TaskForm while saving", () => {
  it("locks its fields, then gives them back with their values and the focus after a failure", async () => {
    let fail!: (e: unknown) => void;
    vi.mocked(saveTask).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    mount({ task: task() });
    await userEvent.clear(f("Title"));
    await type("Title", "Fix totals again");
    // Enter in a field; user-event does not find the submit button, which sits outside the form element.
    fireEvent.submit(f("Title").form!);
    await waitFor(() => expect(saveTask).toHaveBeenCalledTimes(1));
    for (const label of ["Title", "Project", "Status", "Estimate (h)", "Automation", "Notes"]) expect(f(label)).toBeDisabled();
    // A browser takes the focus from a field that becomes disabled; jsdom does not.
    f("Title").blur();
    await act(async () => fail(new TypeError("Failed to fetch")));
    expect(alertText()).toContain("Could not reach the server");
    for (const label of ["Title", "Project", "Status", "Estimate (h)", "Automation", "Notes"]) expect(f(label)).toBeEnabled();
    expect(f("Title")).toHaveValue("Fix totals again");
    expect(f("Title")).toHaveFocus();
  });
});
