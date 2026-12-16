import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/planning", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/planning")>()),
  listSprints: vi.fn(), listProjects: vi.fn(), workCounts: vi.fn(),
}));
vi.mock("../lib/work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/work")>()),
  listTasks: vi.fn(), listOwners: vi.fn(),
}));
vi.mock("../lib/capacity", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/capacity")>()),
  listCapacity: vi.fn(), latestHoursPerDay: vi.fn(), saveMyCapacity: vi.fn(),
}));

import { latestHoursPerDay, listCapacity, saveMyCapacity, type CapacityRow } from "../lib/capacity";
import { UserError } from "../lib/errors";
import { STALE } from "../lib/people";
import { listProjects, listSprints, workCounts, type Sprint } from "../lib/planning";
import { listOwners, listTasks, type Owner, type Task } from "../lib/work";
import { SprintChoiceProvider } from "../team/SprintChoice";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { task } from "./tasks/fixtures";
import { Capacity } from "./Capacity";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23, isActive: false, closed: false, capacityMonth: "2026-12-01", ...o,
});
const Q7 = sprint({ id: "q7", name: "Sprint7", isActive: true });
const Q6 = sprint({ id: "q6", name: "Sprint6", startDate: "2026-11-02", endDate: "2026-11-30", closed: true, capacityMonth: "2026-11-01" });
const A8 = sprint({ id: "a8", name: "Sprint8", track: "automation", startDate: "2026-12-07", endDate: "2026-12-11", workingDays: 5, closed: true });
const A9 = sprint({ id: "a9", name: "Sprint9", track: "automation", startDate: "2026-12-14", endDate: "2026-12-18", workingDays: 5, isActive: true });
const AJ = sprint({ id: "aj", name: "Sprint11", track: "automation", startDate: "2027-01-04", endDate: "2027-01-08", workingDays: 5, capacityMonth: "2027-01-01" });
const SPRINTS = [AJ, A9, A8, Q7, Q6];

const owner = (memberId: string, name: string, o: Partial<Owner> = {}): Owner => ({ memberId, name, isYou: false, isMember: true, active: true, ...o });
const OWNERS: Owner[] = [owner("m1", "Dina Test", { isYou: true }), owner("m2", "Eka Test"), owner("m3", "Fajar Test", { active: false })];
const row = (memberId: string, month: string, workingDays: number, hoursPerDay: number, leaveDays: number): CapacityRow =>
  ({ memberId, month, workingDays, hoursPerDay, leaveDays });
const ROWS: Record<string, CapacityRow[]> = {
  "2026-12-01": [row("m2", "2026-12-01", 23, 8, 0), row("m1", "2026-12-01", 23, 8, 2)],
  "2026-11-01": [row("m1", "2026-11-01", 21, 8, 0)],
  "2027-01-01": [],
};
const TASKS: Task[] = [
  task({ id: "d1", sprintId: "q7", ownerId: "m1", status: "Done", estHours: 80, actualHours: 70 }),
  task({ id: "d2", sprintId: "q7", ownerId: "m1", status: "In Progress", estHours: 40, actualHours: 30 }),
  task({ id: "d3", sprintId: "a9", track: "automation", ownerId: "m1", status: "Done", estHours: 20, actualHours: 20 }),
  task({ id: "d4", sprintId: "q7", ownerId: "m1", isOffDay: true, ticketId: null, ticketCode: null, status: "Done", estHours: null, actualHours: null }),
  task({ id: "e1", sprintId: "q7", ownerId: "m2", status: "Done", estHours: 100, actualHours: 110 }),
  task({ id: "e2", sprintId: "a8", track: "automation", ownerId: "m2", status: "Blocked", estHours: 60, actualHours: 90 }),
  task({ id: "f1", sprintId: "q7", ownerId: "m3", status: "To Do", estHours: 5, actualHours: null }),
  task({ id: "n1", sprintId: "q6", ownerId: "m1", status: "Done", estHours: 10, actualHours: 12 }),
];

function mount(o: { isMember?: boolean; isAdmin?: boolean } = {}) {
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 3, isAdmin: o.isAdmin ?? false, isMember: o.isMember ?? true, memberId: "m1" };
  const router = createMemoryRouter([{
    element: (
      <ConfirmProvider><ToastProvider><UnsavedProvider>
        <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}>
          <SprintChoiceProvider><Outlet /></SprintChoiceProvider>
        </TeamContext.Provider>
      </UnsavedProvider></ToastProvider></ConfirmProvider>
    ),
    children: [
      { path: "/t/t1/capacity", element: <Capacity /> },
      { path: "/t/t1", element: <p>Dashboard page</p> },
    ],
  }], { initialEntries: ["/t/t1/capacity"] });
  render(<RouterProvider router={router} />);
  return router;
}

const table = () => screen.getByRole("table");
const rowOf = (name: string | RegExp) => within(table()).getAllByRole("row").find((r) => within(r).queryAllByRole("cell")[0]?.textContent?.match(name))!;
const cells = (r: HTMLElement) => within(r).getAllByRole("cell").map((c) => c.textContent);
const monthSelect = () => screen.getByRole("combobox", { name: "Month" });

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  // Wednesday 16 December 2026, local time: only Date is faked, timers stay real.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
  vi.mocked(listSprints).mockReset().mockResolvedValue(SPRINTS);
  vi.mocked(listProjects).mockReset().mockResolvedValue([]);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
  vi.mocked(listTasks).mockReset().mockImplementation(async (_db, _team, q) => TASKS.filter((t) => q.sprintIds.includes(t.sprintId)));
  vi.mocked(listOwners).mockReset().mockResolvedValue(OWNERS);
  vi.mocked(listCapacity).mockReset().mockImplementation(async (_db, _team, month) => ROWS[month] ?? []);
  vi.mocked(latestHoursPerDay).mockReset().mockResolvedValue(7.5);
  vi.mocked(saveMyCapacity).mockReset().mockResolvedValue();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Capacity", () => {
  it("shows the header and loading while the month loads", async () => {
    vi.mocked(listCapacity).mockReturnValue(new Promise(() => {}));
    mount();
    expect(screen.getByRole("heading", { level: 1, name: "Capacity" })).toBeInTheDocument();
    expect(screen.getByText(
      "Hours each person has per month, shared by QA tasks and automation. Available hours = (working days − leave days) × hours per day. Everyone fills in their own row.",
    )).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("link", { name: "Billing QA" })).toHaveAttribute("href", "/t/t1");
    expect(await screen.findByRole("combobox", { name: "Month" })).toHaveValue("2026-12-01");
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(document.title).toBe("Capacity - Billing QA - QA Task Manager");
  });

  it("shows a failed first load with Try again, which loads again", async () => {
    vi.mocked(listCapacity).mockRejectedValueOnce(new UserError("Capacity could not be loaded."));
    mount();
    const view = (await screen.findByText("Capacity could not be loaded.")).closest("[role=alert]") as HTMLElement;
    expect(within(view).getByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
    await userEvent.click(within(view).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("Capacity could not be loaded.")).not.toBeInTheDocument();
  });

  it("lists the months with a sprint plus this month, newest first, and opens this month", async () => {
    mount();
    await screen.findByRole("table");
    expect(within(monthSelect()).getAllByRole("option").map((o) => o.textContent)).toEqual(["January 2027", "December 2026", "November 2026"]);
    expect(monthSelect()).toHaveValue("2026-12-01");
    expect(listCapacity).toHaveBeenCalledWith({}, "t1", "2026-12-01");
    expect(listTasks).toHaveBeenCalledWith({}, "t1", { sprintIds: ["a9", "a8", "q7"] });
    expect(screen.getByText("Estimate and actual count every task in the sprints of December 2026: QA task Sprint7 and automation Sprint8, Sprint9.")).toBeInTheDocument();
  });

  it("shows each person's line, the Team row with how many people it covers, the missing note and the legend", async () => {
    mount();
    await screen.findByRole("table");
    expect(within(table()).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Member", "Working days", "Hours per day", "Leave days", "QA tasks done", "Automation done",
      "Available (h)", "Estimate (h)", "Actual (h)", "Remaining (h)", "Utilization",
    ]);
    // (23 - 2) x 8 = 168 available; 120 actual (the off day counts 0) = 71%.
    expect(cells(rowOf(/^Dina Test/))).toEqual(["Dina Test You", "23", "8", "2", "1 / 2", "1 / 1", "168", "140", "120", "48", "71% (optimal)"]);
    expect(cells(rowOf(/^Eka Test/))).toEqual(["Eka Test", "23", "8", "0", "1 / 1", "0 / 1", "184", "160", "200", "-16", "109% (overloaded)"]);
    expect(within(rowOf(/^Eka Test/)).getByText("109%", { exact: false })).toHaveClass("util", "util-blocked");
    expect(within(rowOf(/^Dina Test/)).getByText("71%", { exact: false })).toHaveClass("util", "util-done");
    expect(cells(rowOf(/^Team/))).toEqual(["Team2 of 3 people", "", "", "", "2 / 3", "1 / 2", "352", "300", "320", "32", "91% (optimal)"]);
    expect(within(rowOf(/^Team/)).getByText("2 of 3 people")).toBeInTheDocument();
    expect(screen.getByText(/No capacity yet:/).closest("p")).toHaveTextContent("No capacity yet: Fajar Test. Their tasks are not in the Team row.");
    const legend = screen.getByText(/^Done is done tasks out of all tasks in the month\./);
    expect(legend).toHaveTextContent(
      "Done is done tasks out of all tasks in the month. Utilization is actual hours divided by available hours for the whole month: green from 70% to 100%, yellow below 70%, red above 100%.",
    );
    expect(within(legend).getByText("green")).toHaveClass("util", "util-done");
    expect(within(legend).getByText("yellow")).toHaveClass("util", "util-progress");
    expect(within(legend).getByText("red")).toHaveClass("util", "util-blocked");
    expect(screen.getByRole("button", { name: "Edit my capacity" })).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  });

  it("shows the empty month with Add my capacity for a Member, which starts a row with the defaults", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.selectOptions(monthSelect(), "2027-01-01");
    expect(await screen.findByRole("heading", { level: 2, name: "Capacity for January 2027 was not recorded" })).toBeInTheDocument();
    expect(screen.getByText("Add your working days, hours per day and leave for this month.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Add my capacity" })).toHaveLength(1);
    expect(sessionStorage.getItem("qa-capacity-month:t1")).toBe("2027-01-01");

    await userEvent.click(screen.getByRole("button", { name: "Add my capacity" }));
    // January 2027 has 21 weekdays; hours per day come from the person's latest row in any month.
    expect(screen.getByRole("spinbutton", { name: "Working days" })).toHaveValue(21);
    expect(screen.getByRole("spinbutton", { name: "Working days" })).toHaveFocus();
    expect(screen.getByRole("spinbutton", { name: "Hours per day" })).toHaveValue(7.5);
    expect(screen.getByRole("spinbutton", { name: "Leave days" })).toHaveValue(0);
    expect(cells(rowOf(/^Dina Test/)).slice(6)).toEqual(["157.5", "0", "0", "157.5", "0% (underutilized)"]);
    expect(screen.getByText("Editing your row")).toBeInTheDocument();
  });

  it("starts a new row empty for hours per day when the person has never recorded any", async () => {
    vi.mocked(latestHoursPerDay).mockResolvedValue(null);
    sessionStorage.setItem("qa-capacity-month:t1", "2027-01-01");
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Add my capacity" }));
    expect(screen.getByRole("spinbutton", { name: "Hours per day" })).toHaveValue(null);
  });

  it("puts a new row at the top of a month that has other people's rows", async () => {
    vi.mocked(listCapacity).mockImplementation(async (_db, _team, month) => (month === "2026-12-01" ? [row("m2", month, 23, 8, 0)] : []));
    mount();
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: "Edit my capacity" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add my capacity" }));
    const rows = within(table()).getAllByRole("row");
    expect(within(rows[1]).getByRole("spinbutton", { name: "Working days" })).toHaveValue(23);
    expect(rows[2]).toHaveTextContent(/^Eka Test/);
  });

  it("shows the empty month without a button for an Admin-only person", async () => {
    sessionStorage.setItem("qa-capacity-month:t1", "2027-01-01");
    mount({ isMember: false, isAdmin: true });
    expect(await screen.findByRole("heading", { level: 2, name: "Capacity for January 2027 was not recorded" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /my capacity/ })).not.toBeInTheDocument();
    expect(latestHoursPerDay).not.toHaveBeenCalled();
  });

  it("shows the table read only for an Admin-only person", async () => {
    mount({ isMember: false, isAdmin: true });
    await screen.findByRole("table");
    expect(screen.queryByRole("button", { name: /my capacity/ })).not.toBeInTheDocument();
  });

  it("recomputes the own row and the Team row while typing, and never shows NaN", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    const leave = screen.getByRole("spinbutton", { name: "Leave days" });
    expect(screen.getByRole("spinbutton", { name: "Working days" })).toHaveFocus();
    expect(screen.getByText("Editing your row")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit my capacity" })).not.toBeInTheDocument();

    await userEvent.clear(leave);
    await userEvent.type(leave, "1");
    // (23 - 1) x 8 = 176; 120 / 176 = 68%. Team: 360 available, 320 actual = 89%.
    expect(cells(rowOf(/^Dina Test/)).slice(6)).toEqual(["176", "140", "120", "56", "68% (underutilized)"]);
    expect(cells(rowOf(/^Team/)).slice(6)).toEqual(["360", "300", "320", "40", "89% (optimal)"]);
    expect(saveMyCapacity).not.toHaveBeenCalled();

    const hours = screen.getByRole("spinbutton", { name: "Hours per day" });
    await userEvent.clear(hours);
    await userEvent.type(hours, "abc");
    expect(table()).not.toHaveTextContent("NaN");
    expect(cells(rowOf(/^Dina Test/)).slice(6)).toEqual(["0", "140", "120", "-120", "0% (underutilized)"]);
  });

  it("refuses a negative or unreadable value before sending and marks the field", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    const leave = screen.getByRole("spinbutton", { name: "Leave days" });
    fireEvent.change(leave, { target: { value: "-1" } });
    await userEvent.click(screen.getByRole("button", { name: "Save capacity" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Fill in working days, hours per day and leave days with numbers of 0 or more.");
    expect(leave).toHaveAttribute("aria-invalid", "true");
    expect(leave).toHaveFocus();
    expect(leave).toHaveValue(-1);
    expect(saveMyCapacity).not.toHaveBeenCalled();

    // "1,5" in a number input: an empty value with badInput, and no change event when the value stays empty.
    const hours = screen.getByRole("spinbutton", { name: "Hours per day" });
    fireEvent.change(hours, { target: { value: "" } });
    fireEvent.change(leave, { target: { value: "1" } });
    Object.defineProperty(hours, "validity", { value: { badInput: true }, configurable: true });
    fireEvent.input(hours, { target: { value: "" } });
    await userEvent.click(screen.getByRole("button", { name: "Save capacity" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Fill in working days, hours per day and leave days with numbers of 0 or more.");
    expect(hours).toHaveAttribute("aria-invalid", "true");
    expect(leave).not.toHaveAttribute("aria-invalid");
    expect(saveMyCapacity).not.toHaveBeenCalled();
  });

  it("refuses leave above working days", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    const leave = screen.getByRole("spinbutton", { name: "Leave days" });
    fireEvent.change(leave, { target: { value: "30" } });
    await userEvent.click(screen.getByRole("button", { name: "Save capacity" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Leave days cannot be more than working days.");
    expect(leave).toHaveAttribute("aria-invalid", "true");
    expect(saveMyCapacity).not.toHaveBeenCalled();
  });

  it("saves with numbers, says so, reloads and leaves edit mode", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    const leave = screen.getByRole("spinbutton", { name: "Leave days" });
    await userEvent.clear(leave);
    await userEvent.type(leave, "1");
    vi.mocked(listCapacity).mockImplementation(async (_db, _team, month) =>
      month === "2026-12-01" ? [row("m2", month, 23, 8, 0), row("m1", month, 23, 8, 1)] : []);
    const save = screen.getByRole("button", { name: "Save capacity" });
    await userEvent.click(save);
    expect(saveMyCapacity).toHaveBeenCalledTimes(1);
    expect(saveMyCapacity).toHaveBeenCalledWith({}, "t1", "m1", "2026-12-01", { workingDays: 23, hoursPerDay: 8, leaveDays: 1 });
    expect(await screen.findByText("Capacity saved for December 2026.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Edit my capacity" })).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(cells(rowOf(/^Dina Test/)).slice(1, 4)).toEqual(["23", "8", "1"]);
    expect(listCapacity).toHaveBeenCalledTimes(2);
  });

  it("keeps the table and says so in a toast when a reload fails", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    vi.mocked(listCapacity).mockRejectedValueOnce(new UserError("Capacity could not be loaded."));
    await userEvent.click(screen.getByRole("button", { name: "Save capacity" }));
    expect(await screen.findByText("Capacity could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("sends one save for a double click", async () => {
    let finish: () => void = () => {};
    vi.mocked(saveMyCapacity).mockReturnValue(new Promise<void>((r) => { finish = r; }));
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    const save = screen.getByRole("button", { name: "Save capacity" });
    fireEvent.click(save);
    fireEvent.click(save);
    expect(saveMyCapacity).toHaveBeenCalledTimes(1);
    finish();
    expect(await screen.findByText("Capacity saved for December 2026.")).toBeInTheDocument();
  });

  it("locks the inputs while a save is in flight and unlocks them when it fails", async () => {
    let fail: (e: Error) => void = () => {};
    vi.mocked(saveMyCapacity).mockReturnValue(new Promise<void>((_r, reject) => { fail = reject; }));
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    fireEvent.click(screen.getByRole("button", { name: "Save capacity" }));
    const inputs = () => screen.getAllByRole("spinbutton");
    await waitFor(() => expect(inputs()).toHaveLength(3));
    for (const input of inputs()) expect(input).toBeDisabled();
    fail(new UserError("Could not reach the server. Check your connection and try again."));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the server.");
    for (const input of inputs()) expect(input).toBeEnabled();
  });

  it("keeps the typed values when a save fails", async () => {
    vi.mocked(saveMyCapacity).mockRejectedValue(new UserError("Could not reach the server. Check your connection and try again."));
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Leave days" }), { target: { value: "3" } });
    await userEvent.click(screen.getByRole("button", { name: "Save capacity" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the server. Check your connection and try again.");
    expect(screen.getByRole("spinbutton", { name: "Leave days" })).toHaveValue(3);
    expect(screen.getByRole("button", { name: "Save capacity" })).toBeEnabled();
  });

  it("shows STALE when the month closed meanwhile, reloads and reads the month as closed", async () => {
    vi.mocked(saveMyCapacity).mockRejectedValue(new UserError(STALE));
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    vi.mocked(listSprints).mockResolvedValue(SPRINTS.map((s) => (s.capacityMonth === "2026-12-01" ? { ...s, closed: true } : s)));
    await userEvent.click(screen.getByRole("button", { name: "Save capacity" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(STALE);
    expect(await screen.findByText("Every sprint in December 2026 is closed, so capacity is read only.")).toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /my capacity|Save capacity/ })).not.toBeInTheDocument();
    expect(listCapacity).toHaveBeenCalledTimes(2);
    expect(listSprints).toHaveBeenCalledTimes(2);
  });

  it("shows a read only month with its note and no button", async () => {
    sessionStorage.setItem("qa-capacity-month:t1", "2026-11-01");
    mount();
    expect(await screen.findByText("Every sprint in November 2026 is closed, so capacity is read only.")).toBeInTheDocument();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(cells(rowOf(/^Dina Test/))).toEqual(["Dina Test You", "21", "8", "0", "1 / 1", "0 / 0", "168", "10", "12", "156", "7% (underutilized)"]);
    expect(screen.queryByRole("button", { name: /my capacity/ })).not.toBeInTheDocument();
  });

  it("shows the closed empty month without the Add button", async () => {
    vi.mocked(listCapacity).mockResolvedValue([]);
    sessionStorage.setItem("qa-capacity-month:t1", "2026-11-01");
    mount();
    expect(await screen.findByRole("heading", { level: 2, name: "Capacity for November 2026 was not recorded" })).toBeInTheDocument();
    expect(screen.getByText("Every sprint in this month is closed.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add my capacity" })).not.toBeInTheDocument();
  });

  it("asks before a month change drops unsaved values, and Cancel keeps them", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Leave days" }), { target: { value: "4" } });
    await userEvent.selectOptions(monthSelect(), "2026-11-01");
    const dialog = await screen.findByRole("dialog", { name: "Discard unsaved changes?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(monthSelect()).toHaveValue("2026-12-01");
    expect(screen.getByRole("spinbutton", { name: "Leave days" })).toHaveValue(4);

    await userEvent.selectOptions(monthSelect(), "2026-11-01");
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", { name: "Discard changes" }));
    expect(await screen.findByText("Every sprint in November 2026 is closed, so capacity is read only.")).toBeInTheDocument();
    expect(monthSelect()).toHaveValue("2026-11-01");
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
  });

  it("asks before Discard drops typed values, and leaves edit mode at once when nothing changed", async () => {
    mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Leave days" }), { target: { value: "4" } });
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Discard unsaved changes?" })).getByRole("button", { name: "Discard changes" }));
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(cells(rowOf(/^Dina Test/)).slice(1, 4)).toEqual(["23", "8", "2"]);
  });

  it("asks before leaving the page with unsaved values", async () => {
    const router = mount();
    await screen.findByRole("table");
    await userEvent.click(screen.getByRole("button", { name: "Edit my capacity" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Leave days" }), { target: { value: "4" } });
    void router.navigate("/t/t1");
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("spinbutton", { name: "Leave days" })).toHaveValue(4);
  });
});
