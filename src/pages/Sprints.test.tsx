import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/planning", () => ({
  listSprints: vi.fn(),
  getSprintLengths: vi.fn(),
  saveSprintLength: vi.fn(),
  makeActive: vi.fn(),
  closeSprint: vi.fn(),
  reopenSprint: vi.fn(),
  deleteSprint: vi.fn(),
  workCounts: vi.fn(),
  createSprint: vi.fn(),
  updateSprint: vi.fn(),
}));
vi.mock("../team/SprintChoice", () => ({ useSprintChoice: vi.fn() }));

import { UserError } from "../lib/errors";
import {
  closeSprint, createSprint, updateSprint, deleteSprint, getSprintLengths, listSprints, makeActive, reopenSprint, saveSprintLength, workCounts,
  type Sprint,
} from "../lib/planning";
import { useSprintChoice } from "../team/SprintChoice";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { Sprints } from "./Sprints";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2020-01-01", endDate: "2020-01-31", workingDays: 22, isActive: false, closed: false,
  capacityMonth: "2020-01-01", ...o,
});
const LIST: Sprint[] = [
  sprint({ id: "s3", name: "Sprint3", startDate: "2020-03-01", endDate: "2020-03-31", capacityMonth: "2020-03-01", isActive: true }),
  sprint({ id: "s2", name: "Sprint2", startDate: "2020-02-01", endDate: "2020-02-29", capacityMonth: "2020-02-01" }),
  sprint({ id: "s1", name: "Sprint1", closed: true }),
  sprint({ id: "a1", name: "Auto1", track: "automation", startDate: "2020-01-06", endDate: "2020-01-17", capacityMonth: "2020-01-01" }),
];

function mount(isAdmin = true) {
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 3, isAdmin, isMember: true, memberId: "m1" };
  const router = createMemoryRouter([{
    element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
    children: [
      { path: "/", element: <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}><Sprints /></TeamContext.Provider> },
      { path: "/other", element: <p>other page</p> },
    ],
  }]);
  render(<RouterProvider router={router} />);
  return router;
}

// The sprint choice behind QA tasks, Automation, My work and the ticket page.
const choiceReload = vi.fn();

const section = (name: string) => screen.getByRole("heading", { name }).closest("section") as HTMLElement;
const qaRow = (name: string) => within(section("QA task sprints")).getByRole("row", { name: new RegExp(name) });

beforeEach(() => {
  choiceReload.mockReset().mockResolvedValue(undefined);
  vi.mocked(useSprintChoice).mockReturnValue({
    sprints: [], chosen: () => null, choose: vi.fn(), reload: choiceReload, openCounts: null, refreshCounts: vi.fn(), error: null, loaded: true,
  });
  vi.mocked(listSprints).mockReset().mockResolvedValue(LIST);
  vi.mocked(getSprintLengths).mockReset().mockResolvedValue({ qa: { count: 1, unit: "months" }, automation: { count: 2, unit: "weeks" } });
  vi.mocked(saveSprintLength).mockReset().mockResolvedValue(undefined);
  vi.mocked(makeActive).mockReset().mockResolvedValue(undefined);
  vi.mocked(closeSprint).mockReset().mockResolvedValue(undefined);
  vi.mocked(reopenSprint).mockReset().mockResolvedValue(undefined);
  vi.mocked(deleteSprint).mockReset().mockResolvedValue(undefined);
  vi.mocked(workCounts).mockReset().mockResolvedValue([
    { ownerId: "m1", sprintId: "s3", projectId: null, track: "qa", total: 4, notDone: 3 },
    { ownerId: "m2", sprintId: "s3", projectId: null, track: "qa", total: 1, notDone: 0 },
    { ownerId: "m1", sprintId: "s1", projectId: null, track: "qa", total: 2, notDone: 1 },
  ]);
});

describe("Sprints", () => {
  it("New opens the sprint dialog, saves, closes it and reloads the list", async () => {
    const user = userEvent.setup();
    vi.mocked(createSprint).mockResolvedValue("n1");
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(screen.getByRole("button", { name: "New QA task sprint" }));
    const dialog = await screen.findByRole("dialog", { name: "New QA task sprint" });
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Sprint4");
    await user.click(within(dialog).getByRole("button", { name: "Create sprint" }));
    expect(await screen.findByText("Sprint created: Sprint4.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(listSprints).toHaveBeenCalledTimes(2);
    expect(choiceReload).toHaveBeenCalledTimes(1);
  });

  it("Edit opens the dialog with the sprint's values", async () => {
    const user = userEvent.setup();
    vi.mocked(updateSprint).mockResolvedValue(undefined);
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: "Edit Sprint2" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Sprint2" });
    expect(within(dialog).getByLabelText("Name")).toHaveValue("Sprint2");
    expect(within(dialog).getByLabelText("Start date")).toHaveValue("2020-02-01");
  });

  it("closes the Edit dialog with the stale message when the sprint is gone after the refresh", async () => {
    const user = userEvent.setup();
    vi.mocked(updateSprint).mockRejectedValue(new UserError("This was changed by someone else, and the page now shows the latest version. Check it and try again."));
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint3")).getByRole("button", { name: "Edit Sprint3" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Sprint3" });
    vi.mocked(listSprints).mockResolvedValue(LIST.filter((s) => s.id !== "s3"));
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("This was changed by someone else, and the page now shows the latest version. Check it and try again.")).toBeInTheDocument();
    expect(within(section("QA task sprints")).queryByText("Sprint3")).not.toBeInTheDocument();
  });

  it("keeps the Edit dialog open when the sprint is still there after a stale refusal", async () => {
    const user = userEvent.setup();
    vi.mocked(updateSprint).mockRejectedValue(new UserError("This was changed by someone else, and the page now shows the latest version. Check it and try again."));
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint3")).getByRole("button", { name: "Edit Sprint3" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Sprint3" });
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("This was changed by someone else, and the page now shows the latest version. Check it and try again.");
    expect(screen.getByRole("dialog", { name: "Edit Sprint3" })).toBeInTheDocument();
  });

  it("tells a member that only admins manage sprints, and loads nothing", async () => {
    mount(false);
    expect(await screen.findByText("Only team admins manage sprints")).toBeInTheDocument();
    expect(screen.getByText("Ask an admin of Billing QA if a sprint needs to change.")).toBeInTheDocument();
    expect(listSprints).not.toHaveBeenCalled();
  });

  it("lists sprints newest first per type, with counts, status and capacity month", async () => {
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    const rows = within(section("QA task sprints")).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["Sprint3", "Sprint2", "Sprint1"]);
    expect(qaRow("Sprint3")).toHaveTextContent("1 Mar – 31 Mar 2020");
    expect(qaRow("Sprint3")).toHaveTextContent("Active");
    expect(qaRow("Sprint3")).toHaveTextContent("5");
    expect(qaRow("Sprint3")).toHaveTextContent("March 2020");
    expect(qaRow("Sprint1")).toHaveTextContent("Closed");
    expect(qaRow("Sprint2")).toHaveTextContent("Open");
    expect(within(section("Automation sprints")).getByText("Auto1")).toBeInTheDocument();
    expect(screen.getByText("Active is the sprint everyone sees first. Closed sprints are read only until reopened.")).toBeInTheDocument();
  });

  it("shows the empty line when a type has no sprints", async () => {
    vi.mocked(listSprints).mockResolvedValue([]);
    mount();
    expect(await screen.findByText("No QA task sprints yet.")).toBeInTheDocument();
    expect(screen.getByText("No automation sprints yet.")).toBeInTheDocument();
  });

  it("offers the right actions per row", async () => {
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    const names = (n: string) => within(qaRow(n)).queryAllByRole("button").map((b) => b.textContent);
    expect(names("Sprint3")).toEqual(["Edit", "Close"]); // active with tasks: no Make active, no Delete
    expect(names("Sprint2")).toEqual(["Edit", "Make active", "Close", "Delete"]);
    expect(names("Sprint1")).toEqual(["Reopen"]); // closed with tasks: no Delete
  });

  it("never offers Delete for an active sprint without tasks, nor for a sprint with tasks", async () => {
    vi.mocked(workCounts).mockResolvedValue([{ ownerId: "m1", sprintId: "s2", projectId: null, track: "qa", total: 1, notDone: 0 }]);
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    expect(within(qaRow("Sprint3")).queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
    expect(within(qaRow("Sprint2")).queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument();
    expect(within(qaRow("Sprint1")).getByRole("button", { name: /Delete/ })).toBeInTheDocument();
  });

  it("validates and updates the length hint while typing", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    const qa = within(section("QA task sprints"));
    const number = qa.getByRole("spinbutton", { name: "Number" });
    expect(qa.getByText(/^Next new sprint: Sprint4, 1 Apr to 30 Apr 2020/)).toBeInTheDocument();
    await user.clear(number);
    await user.type(number, "2");
    expect(qa.getByText(/^Next new sprint: Sprint4, 1 Apr to 31 May 2020/)).toBeInTheDocument();
    expect(qa.getByRole("option", { name: "months" })).toBeInTheDocument();
    await user.clear(number);
    await user.type(number, "13");
    expect(qa.getByText("Existing sprints keep their dates.")).toBeInTheDocument();
    await user.click(qa.getByRole("button", { name: "Save length" }));
    expect(qa.getByText("Enter a whole number from 1 to 12 months.")).toBeInTheDocument();
    expect(saveSprintLength).not.toHaveBeenCalled();
    const described = (number.getAttribute("aria-describedby") ?? "").split(" ");
    expect(described).toContain(qa.getByRole("alert").id);
    expect(described).toContain(qa.getByText("Existing sprints keep their dates.").id);
  });

  it("saves a valid length, toasts, and stops warning about unsaved changes", async () => {
    const user = userEvent.setup();
    const router = mount();
    await screen.findByRole("heading", { name: "Automation sprints" });
    const auto = within(section("Automation sprints"));
    const number = auto.getByRole("spinbutton", { name: "Number" });
    await user.clear(number);
    await user.type(number, "1");
    expect(auto.getByRole("option", { name: "week" })).toBeInTheDocument();
    vi.mocked(getSprintLengths).mockResolvedValue({ qa: { count: 1, unit: "months" }, automation: { count: 1, unit: "weeks" } });
    await user.click(auto.getByRole("button", { name: "Save length" }));
    await waitFor(() => expect(saveSprintLength).toHaveBeenCalledWith({}, "t1", "automation", { count: 1, unit: "weeks" }));
    expect(await screen.findByText("Automation sprint length saved: 1 week.")).toBeInTheDocument();
    await router.navigate("/other");
    expect(await screen.findByText("other page")).toBeInTheDocument();
  });

  it("leaves without a prompt after saving a length typed as 03", async () => {
    const user = userEvent.setup();
    const router = mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    const number = within(section("QA task sprints")).getByRole("spinbutton", { name: "Number" });
    await user.clear(number);
    await user.type(number, "03");
    vi.mocked(getSprintLengths).mockResolvedValue({ qa: { count: 3, unit: "months" }, automation: { count: 2, unit: "weeks" } });
    await user.click(within(section("QA task sprints")).getByRole("button", { name: "Save length" }));
    await screen.findByText("QA task sprint length saved: 3 months.");
    expect(number).toHaveValue(3);
    await router.navigate("/other");
    expect(await screen.findByText("other page")).toBeInTheDocument();
  });

  it("asks before leaving with an unsaved length", async () => {
    const user = userEvent.setup();
    const router = mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.type(within(section("QA task sprints")).getByRole("spinbutton", { name: "Number" }), "0");
    void router.navigate("/other");
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeInTheDocument();
  });

  it("Make active asks when another sprint is active; Cancel sends nothing", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: /Make active/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Make Sprint2 the active sprint?" })).toBeInTheDocument();
    expect(within(dialog).getByText("Everyone opens Sprint2 first. Sprint3 stays open until you close it.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(makeActive).not.toHaveBeenCalled();
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: /Make active/ }));
    await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Make Sprint2 active" }));
    await waitFor(() => expect(makeActive).toHaveBeenCalledWith({}, "s2"));
    expect(await screen.findByText("Sprint2 is now the active sprint.")).toBeInTheDocument();
    expect(listSprints).toHaveBeenCalledTimes(2);
  });

  it("Make active runs without a confirm when the type has no active sprint", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("heading", { name: "Automation sprints" });
    await user.click(within(section("Automation sprints")).getByRole("button", { name: /Make active/ }));
    await waitFor(() => expect(makeActive).toHaveBeenCalledWith({}, "a1"));
    expect(await screen.findByText("Auto1 is now the active automation sprint.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(choiceReload).toHaveBeenCalledTimes(1));
  });

  it("Make active skips the confirm when the active sprint is already closed", async () => {
    const user = userEvent.setup();
    vi.mocked(listSprints).mockResolvedValue(LIST.map((s) => (s.id === "s3" ? { ...s, closed: true } : s)));
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: /Make active/ }));
    await waitFor(() => expect(makeActive).toHaveBeenCalledWith({}, "s2"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("Close counts the tasks that are not done", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint3")).getByRole("button", { name: /Close/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Close Sprint3?" })).toBeInTheDocument();
    expect(within(dialog).getByText("Tasks and capacity become read only. 3 tasks are not done; owners can add them to the next sprint.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(closeSprint).not.toHaveBeenCalled();
    expect(choiceReload).not.toHaveBeenCalled();
    await user.click(within(qaRow("Sprint3")).getByRole("button", { name: /Close/ }));
    await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Close Sprint3" }));
    await waitFor(() => expect(closeSprint).toHaveBeenCalledWith({}, "s3"));
    expect(await screen.findByText("Sprint3 is closed.")).toBeInTheDocument();
    await waitFor(() => expect(choiceReload).toHaveBeenCalledTimes(1));
  });

  it("Close with no open tasks has the short body, and one task reads singular", async () => {
    const user = userEvent.setup();
    vi.mocked(workCounts).mockResolvedValue([{ ownerId: "m1", sprintId: "s2", projectId: null, track: "qa", total: 1, notDone: 1 }]);
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint3")).getByRole("button", { name: /Close/ }));
    expect(await screen.findByText("Tasks and capacity become read only.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: /Close/ }));
    expect(await screen.findByText("Tasks and capacity become read only. 1 task is not done; owners can add them to the next sprint.")).toBeInTheDocument();
  });

  it("Reopen needs no confirm", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint1")).getByRole("button", { name: /Reopen/ }));
    await waitFor(() => expect(reopenSprint).toHaveBeenCalledWith({}, "s1"));
    expect(await screen.findByText("Sprint1 is open again.")).toBeInTheDocument();
    await waitFor(() => expect(choiceReload).toHaveBeenCalledTimes(1));
  });

  it("Delete asks, sends nothing on Cancel, then deletes", async () => {
    const user = userEvent.setup();
    vi.mocked(workCounts).mockResolvedValue([]);
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: /Delete/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Delete Sprint2?" })).toBeInTheDocument();
    expect(within(dialog).getByText("It has no tasks.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(deleteSprint).not.toHaveBeenCalled();
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: /Delete/ }));
    await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Delete sprint" }));
    await waitFor(() => expect(deleteSprint).toHaveBeenCalledWith({}, "s2"));
    expect(await screen.findByText("Sprint deleted: Sprint2.")).toBeInTheDocument();
    await waitFor(() => expect(choiceReload).toHaveBeenCalledTimes(1));
  });

  it("a delete refused because a task appeared shows the message and reloads", async () => {
    const user = userEvent.setup();
    vi.mocked(workCounts).mockResolvedValueOnce([]).mockResolvedValue([{ ownerId: "m1", sprintId: "s2", projectId: null, track: "qa", total: 1, notDone: 1 }]);
    vi.mocked(deleteSprint).mockRejectedValue({ code: "23503", message: "fk" });
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint2")).getByRole("button", { name: /Delete/ }));
    await user.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Delete sprint" }));
    expect(await screen.findByText("This is still in use, so it cannot be removed.")).toBeInTheDocument();
    await waitFor(() => expect(within(qaRow("Sprint2")).queryByRole("button", { name: /Delete/ })).not.toBeInTheDocument());
  });

  it("shows a stale message and reloads when another admin changed the sprint", async () => {
    const user = userEvent.setup();
    vi.mocked(reopenSprint).mockRejectedValue(new UserError("This was changed by someone else, and the page now shows the latest version. Check it and try again."));
    mount();
    await screen.findByRole("heading", { name: "QA task sprints" });
    await user.click(within(qaRow("Sprint1")).getByRole("button", { name: /Reopen/ }));
    expect(await screen.findByText(/changed by someone else/)).toBeInTheDocument();
    expect(listSprints).toHaveBeenCalledTimes(2);
  });

  it("shows an error with a retry when the load fails", async () => {
    const user = userEvent.setup();
    vi.mocked(listSprints).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mount();
    expect(await screen.findByText("Something went wrong")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "QA task sprints" })).toBeInTheDocument();
  });
});
