import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../ui/unsaved", () => ({ useUnsavedChanges: vi.fn(() => vi.fn()) }));
vi.mock("../../lib/work", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/work")>()),
  saveInlineEdits: vi.fn(),
}));

import { groupByTicket } from "../../lib/task-list";
import type { ListPref } from "../../lib/prefs";
import { OWN_ONLY, saveInlineEdits, type Task } from "../../lib/work";
import { UserError } from "../../lib/errors";
import { ToastProvider } from "../../ui/Toast";
import { OWNERS, task } from "./fixtures";
import { TaskList } from "./TaskList";
import { useInlineEdits } from "./useInlineEdits";

const onSaved = vi.fn();
const onEdit = vi.fn();

function Harness({ tasks, pref = "all", showOwner = true, editable = true }: { tasks: Task[]; pref?: ListPref; showOwner?: boolean; editable?: boolean }) {
  const edits = useInlineEdits(tasks, { onSaved });
  return (
    <>
      <p role="status">{edits.count} changes</p>
      <button type="button" onClick={() => void edits.saveAll()}>Save all</button>
      <p>{edits.error}</p>
      <TaskList
        sections={[{ heading: <h2>Week 1</h2>, blocks: groupByTicket(tasks) }]} showOwner={showOwner} owners={OWNERS}
        canEdit={(t) => editable && t.ownerId === "m1"} edits={edits} listPref={pref} teamId="t1" from="qa" onEdit={onEdit}
      />
    </>
  );
}

const mount = (tasks: Task[], pref: ListPref = "all", showOwner = true) =>
  render(
    <MemoryRouter><ToastProvider><Harness tasks={tasks} pref={pref} showOwner={showOwner} /></ToastProvider></MemoryRouter>,
  );

const A = task({ id: "a", notes: "See https://github.com/org/repo/pull/1 first", links: ["https://docs.google.com/document/d/1/edit"] });
const B = task({ id: "b", environment: "Prod", actualHours: 2, status: "In Progress" });
const OTHER = task({ id: "c", ownerId: "m2", environment: "Created" });
const IMPORTED = task({ id: "i", ticketId: null, ticketCode: null, ticketTitle: null, projectId: null, projectName: null, environment: null, priority: null, status: null, startDate: null, endDate: null, estHours: null });
const OFF = task({ id: "o", isOffDay: true, ticketId: null, ticketCode: null, ticketTitle: null, projectName: "OffDay", environment: null, estHours: 0, startDate: "2026-12-10", endDate: "2026-12-10" });

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  vi.mocked(saveInlineEdits).mockResolvedValue(1);
  onSaved.mockResolvedValue(undefined);
});

describe("TaskList ticket link", () => {
  it("opens the ticket with the list it came from and the scroll position, and keeps the position on the list entry", async () => {
    Object.defineProperty(window, "scrollY", { value: 320, configurable: true });
    const router = createMemoryRouter([
      { path: "/t/t1/qa", element: <ToastProvider><Harness tasks={[A]} /></ToastProvider> },
      { path: "/t/t1/ticket/:code", element: <p>Ticket page</p> },
    ], { initialEntries: ["/t/t1/qa"] });
    render(<RouterProvider router={router} />);
    await userEvent.click(screen.getByRole("link", { name: "BILL-2145" }));
    expect(await screen.findByText("Ticket page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/t/t1/ticket/BILL-2145");
    expect(router.state.location.state).toEqual({ from: "qa", scrollY: 320 });
    await router.navigate(-1);
    expect(router.state.location.pathname).toBe("/t/t1/qa");
    expect(router.state.location.state).toEqual({ scrollY: 320 });
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });
});

describe("TaskList markup", () => {
  it("renders the header, block header and cells", () => {
    mount([A, B, OTHER]);
    for (const h of ["Owner", "Environment", "Status", "Priority", "Dates", "Est / actual (h)"]) {
      expect(screen.getAllByText(h).length).toBeGreaterThan(0);
    }
    const link = screen.getByRole("link", { name: "BILL-2145" });
    expect(link).toHaveAttribute("href", "/t/t1/ticket/BILL-2145");
    expect(screen.getByText("Invoice rounding")).toBeInTheDocument();
    expect(screen.getByText("Billing")).toBeInTheDocument();
    expect(screen.getAllByText("You", { selector: ".tag" })).toHaveLength(2);
    expect(screen.getAllByText("1 Dec – 4 Dec").length).toBeGreaterThan(0);
    expect(screen.getByText("GitHub", { exact: false })).toBeInTheDocument();
    const chip = screen.getByRole("link", { name: /Google Docs/ });
    expect(chip).toHaveAttribute("target", "_blank");
    expect(chip).toHaveAttribute("rel", "noopener noreferrer");
    expect(chip).toHaveTextContent("(opens in a new tab)");
  });

  it("omits the owner column without showOwner", () => {
    mount([A], "all", false);
    expect(screen.queryByText("Owner")).not.toBeInTheDocument();
  });

  it("shows placeholders for imported rows and off days", () => {
    mount([IMPORTED, OFF]);
    expect(screen.getByText("No ticket")).toBeInTheDocument();
    expect(screen.getByText("Imported without a ticket")).toBeInTheDocument();
    expect(screen.getByText("No project")).toBeInTheDocument();
    expect(screen.getByText("No environment")).toBeInTheDocument();
    expect(screen.getByText("Off day", { selector: ".code" })).toBeInTheDocument();
    expect(screen.getByText("Days off, 0 hours")).toBeInTheDocument();
    expect(screen.getByText("Day off")).toBeInTheDocument();
    const status = screen.getByRole("combobox", { name: /Status of task without a ticket/ });
    expect(within(status).getByRole("option", { name: "No status" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /Status of Off day 10 Dec/ })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Actual hours for Off day/)).not.toBeInTheDocument();
  });

  it("titles a ticket without one 'No title'", () => {
    mount([task({ id: "x", ticketTitle: null })]);
    expect(screen.getByText("No title")).toBeInTheDocument();
  });

  it("other people's rows have no controls", () => {
    mount([OTHER]);
    expect(screen.getByText("Read only, owned by Eka Test")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit/ })).not.toBeInTheDocument();
  });
});

describe("TaskList inline edits", () => {
  it("a status change swaps Edit for Save and Undo; Undo restores and focuses Edit", async () => {
    const user = userEvent.setup();
    mount([A]);
    expect(screen.getByRole("button", { name: "Edit BILL-2145 Dev" })).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: /Status of BILL-2145 Dev/ }), "Done");
    expect(screen.queryByRole("button", { name: "Edit BILL-2145 Dev" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save BILL-2145 Dev" })).toBeInTheDocument();
    expect(document.querySelector("li.is-changed")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: "Undo changes to BILL-2145 Dev" }));
    expect(screen.getByRole("combobox", { name: /Status of BILL-2145 Dev/ })).toHaveValue("To Do");
    expect(screen.getByRole("button", { name: "Edit BILL-2145 Dev" })).toHaveFocus();
    expect(document.querySelector("li.is-changed")).toBeNull();
  });

  it("Edit calls onEdit", async () => {
    const user = userEvent.setup();
    mount([A]);
    await user.click(screen.getByRole("button", { name: "Edit BILL-2145 Dev" }));
    expect(onEdit).toHaveBeenCalledWith(A);
  });

  it("Save sends the row and shows the toast", async () => {
    const user = userEvent.setup();
    mount([A, B]);
    await user.selectOptions(screen.getByRole("combobox", { name: /Status of BILL-2145 Dev/ }), "Done");
    await user.click(screen.getByRole("button", { name: "Save BILL-2145 Dev" }));
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "a", status: "Done" }]);
    expect(await screen.findByText("Saved BILL-2145 Dev.")).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalled();
  });

  it("two changes count 2 and Save all sends one request", async () => {
    const user = userEvent.setup();
    mount([A, B]);
    await user.selectOptions(screen.getByRole("combobox", { name: /Status of BILL-2145 Dev/ }), "Done");
    fireEvent.change(screen.getByLabelText(/Actual hours for BILL-2145 Prod/), { target: { value: "3" } });
    expect(screen.getByText("2 changes")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save all" }));
    expect(saveInlineEdits).toHaveBeenCalledTimes(1);
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "a", status: "Done" }, { id: "b", actualHours: 3 }]);
    expect(await screen.findByText("Changes saved: 2 tasks.")).toBeInTheDocument();
  });

  it("a badInput actual blocks the save, marks the field invalid and focuses it", async () => {
    const user = userEvent.setup();
    mount([A]);
    const input = screen.getByLabelText(/Actual hours for BILL-2145 Dev/);
    // A number input reports "1,5" as an empty value with badInput; jsdom needs a value change to fire onChange.
    fireEvent.change(input, { target: { value: "1" } });
    Object.defineProperty(input, "validity", { value: { badInput: true }, configurable: true });
    fireEvent.change(input, { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Save all" }));
    expect(saveInlineEdits).not.toHaveBeenCalled();
    expect(screen.getByText("Actual hours must be 0 or more. Fix the highlighted field, then save.")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveFocus();
  });

  it("an imported row without a status can be saved with a status", async () => {
    const user = userEvent.setup();
    mount([IMPORTED]);
    await user.selectOptions(screen.getByRole("combobox", { name: /Status of task without a ticket/ }), "Done");
    await user.click(screen.getByRole("button", { name: "Save task without a ticket" }));
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "i", status: "Done" }]);
  });

  it("a refused save keeps the edits and reloads", async () => {
    vi.mocked(saveInlineEdits).mockRejectedValue(new UserError(OWN_ONLY));
    const user = userEvent.setup();
    mount([A]);
    await user.selectOptions(screen.getByRole("combobox", { name: /Status of BILL-2145 Dev/ }), "Done");
    await user.click(screen.getByRole("button", { name: "Save all" }));
    expect(await screen.findByText(OWN_ONLY)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save BILL-2145 Dev" })).toBeInTheDocument();
    expect(onSaved).toHaveBeenCalled();
  });
});

describe("TaskList loosely typed hours", () => {
  it("bad input with no value change is still refused and nothing is sent", async () => {
    const user = userEvent.setup();
    mount([A]);
    const input = screen.getByLabelText(/Actual hours for BILL-2145 Dev/);
    Object.defineProperty(input, "validity", { value: { badInput: true }, configurable: true });
    fireEvent.input(input, { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Save all" }));
    expect(saveInlineEdits).not.toHaveBeenCalled();
    expect(screen.getByText("Actual hours must be 0 or more. Fix the highlighted field, then save.")).toBeInTheDocument();
    expect(input).toHaveAttribute("aria-invalid", "true");
  });

  it("clearing the field after a bad input saves null", async () => {
    const user = userEvent.setup();
    mount([B]);
    const input = screen.getByLabelText(/Actual hours for BILL-2145 Prod/);
    fireEvent.change(input, { target: { value: "" } });
    Object.defineProperty(input, "validity", { value: { badInput: true }, configurable: true });
    fireEvent.input(input, { target: { value: "" } });
    Object.defineProperty(input, "validity", { value: { badInput: false }, configurable: true });
    fireEvent.input(input, { target: { value: "" } });
    await user.click(screen.getByRole("button", { name: "Save all" }));
    expect(saveInlineEdits).toHaveBeenCalledWith(expect.anything(), [{ id: "b", actualHours: null }]);
  });
});

describe("TaskList blocks", () => {
  const DONE = task({ id: "d", ticketId: "tk2", ticketCode: "BILL-9", status: "Done" });

  it("smart starts a Done-only block closed, with a short line per task", () => {
    mount([A, DONE], "smart");
    expect(screen.getByRole("button", { name: "Tasks for BILL-9" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Tasks for BILL-2145" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText("Done").length).toBeGreaterThan(0);
  });

  it("toggles, remembers per session, and expands or collapses all", async () => {
    const user = userEvent.setup();
    const { unmount } = mount([A, DONE], "smart");
    const toggle = screen.getByRole("button", { name: "Tasks for BILL-9" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    unmount();
    mount([A, DONE], "smart");
    expect(screen.getByRole("button", { name: "Tasks for BILL-9" })).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(screen.getByRole("button", { name: "Tasks for BILL-9" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Tasks for BILL-2145" })).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("button", { name: "Expand all" }));
    expect(screen.getByRole("button", { name: "Tasks for BILL-2145" })).toHaveAttribute("aria-expanded", "true");
  });

  it("clicking the block header outside links toggles it", async () => {
    const user = userEvent.setup();
    mount([A], "all");
    await user.click(screen.getByText("Invoice rounding"));
    expect(screen.getByRole("button", { name: "Tasks for BILL-2145" })).toHaveAttribute("aria-expanded", "false");
  });

  it("the collapsed line shows the pending status", async () => {
    const user = userEvent.setup();
    mount([A], "all");
    await user.selectOptions(screen.getByRole("combobox", { name: /Status of BILL-2145 Dev/ }), "Blocked");
    await user.click(screen.getByRole("button", { name: "Tasks for BILL-2145" }));
    expect(document.querySelector(".tg-mini")).toHaveTextContent("Blocked");
  });

  it("the collapsed line shows the saved status once the row is no longer editable", async () => {
    const user = userEvent.setup();
    const view = render(<MemoryRouter><ToastProvider><Harness tasks={[A]} /></ToastProvider></MemoryRouter>);
    await user.selectOptions(screen.getByRole("combobox", { name: /Status of BILL-2145 Dev/ }), "Blocked");
    // The sprint closed: the row is read only and its edit is not offered any more.
    view.rerender(<MemoryRouter><ToastProvider><Harness tasks={[A]} editable={false} /></ToastProvider></MemoryRouter>);
    await user.click(screen.getByRole("button", { name: "Tasks for BILL-2145" }));
    expect(document.querySelector(".tg-mini")).toHaveTextContent("To Do");
    expect(document.querySelector(".tg-mini")).not.toHaveTextContent("Blocked");
  });
});
