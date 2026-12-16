import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../lib/planning", () => ({ addProject: vi.fn(), removeProjectFromTrack: vi.fn() }));

import { UserError } from "../../lib/errors";
import { STALE } from "../../lib/people";
import { addProject, removeProjectFromTrack, type Project } from "../../lib/planning";
import { TeamContext } from "../../team/TeamContext";
import { ConfirmProvider } from "../../ui/ConfirmDialog";
import { ToastProvider } from "../../ui/Toast";
import { UnsavedProvider } from "../../ui/unsaved";
import { Projects } from "./Projects";

const onChanged = vi.fn();
const profile = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const projects: Project[] = [
  { id: "p1", name: "Checkout", tracks: ["qa", "automation"] },
  { id: "p2", name: "OffDay", tracks: ["qa", "automation"] },
  { id: "p3", name: "Reports", tracks: ["qa"] },
];
const counts = new Map([["p1|qa", 4], ["p2|qa", 2]]);

function mount(isAdmin = true, list = projects) {
  const team = { id: "t1", name: "Billing QA", people: 3, isAdmin, isMember: true, memberId: "m1" };
  const router = createMemoryRouter([{
    element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
    children: [
      { path: "/", element: <TeamContext.Provider value={{ team, profile, reload: vi.fn() }}><Projects projects={list} counts={counts} onChanged={onChanged} /></TeamContext.Provider> },
      { path: "/other", element: <p>other page</p> },
    ],
  }]);
  render(<RouterProvider router={router} />);
  return router;
}

const table = (name: string) => screen.getByRole("heading", { name }).nextElementSibling as HTMLElement;

beforeEach(() => {
  vi.mocked(addProject).mockReset().mockResolvedValue(undefined);
  vi.mocked(removeProjectFromTrack).mockReset().mockResolvedValue(undefined);
  onChanged.mockReset().mockResolvedValue(undefined);
});

describe("Projects", () => {
  it("shows one table per type; a project with two types appears in both", () => {
    mount();
    expect(screen.getByText("Projects that are in use cannot be removed, so old tasks keep their label.")).toBeInTheDocument();
    expect(within(table("QA tasks")).getAllByRole("row")).toHaveLength(4);
    expect(within(table("Automation")).getAllByRole("row")).toHaveLength(3);
    expect(within(table("Automation")).queryByText("Reports")).not.toBeInTheDocument();
  });

  it("marks used projects In use, and gives OffDay no action and no In use", () => {
    mount();
    const qa = within(table("QA tasks"));
    expect(qa.getByRole("row", { name: /Checkout/ })).toHaveTextContent("In use");
    expect(qa.getByRole("row", { name: /OffDay/ })).toHaveTextContent("OffDay (no ticket, 0 hours)");
    expect(qa.getByRole("row", { name: /OffDay/ })).not.toHaveTextContent("In use");
    expect(within(qa.getByRole("row", { name: /OffDay/ })).queryByRole("button")).not.toBeInTheDocument();
    expect(within(qa.getByRole("row", { name: /Reports/ })).getByRole("button", { name: "Remove Reports from QA tasks" })).toBeInTheDocument();
    expect(within(within(table("Automation")).getByRole("row", { name: /Checkout/ })).getByRole("button", { name: /Remove/ })).toBeInTheDocument();
  });

  it("is read only for a non-admin", () => {
    mount(false);
    expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Add a project" })).not.toBeInTheDocument();
  });

  it("removes a project after confirming, for that type only", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Remove Reports from QA tasks" }));
    const dialog = screen.getByRole("dialog", { name: "Remove the project Reports?" });
    expect(dialog).toHaveTextContent("No task uses it yet.");
    await user.click(within(dialog).getByRole("button", { name: "Remove project" }));
    await waitFor(() => expect(removeProjectFromTrack).toHaveBeenCalledWith({}, projects[2], "qa"));
    expect(await screen.findByText("Project removed: Reports.")).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it("does nothing when the confirmation is cancelled", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Remove Reports from QA tasks" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(removeProjectFromTrack).not.toHaveBeenCalled();
  });

  it("shows the in-use message and reloads when a task appeared meanwhile", async () => {
    vi.mocked(removeProjectFromTrack).mockRejectedValue({ code: "23503", message: "fk" });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Remove Reports from QA tasks" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove project" }));
    expect(await screen.findByText("This is still in use, so it cannot be removed.")).toBeInTheDocument();
    expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it("shows the tasks-for-that-type message and reloads", async () => {
    vi.mocked(removeProjectFromTrack).mockRejectedValue({ code: "23514", message: "This project still has tasks for that type of work." });
    const user = userEvent.setup();
    mount();
    await user.click(within(within(table("Automation")).getByRole("row", { name: /Checkout/ })).getByRole("button", { name: /Remove/ }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove project" }));
    expect(await screen.findByText("This project still has tasks for that type of work.")).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });
});

describe("Add a project", () => {
  it("refuses an empty name without a request", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Add project" }));
    expect(screen.getByText("Enter a project name.")).toBeInTheDocument();
    expect(addProject).not.toHaveBeenCalled();
  });

  it("refuses a name that already exists for that type, ignoring case and spaces", async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "  checkout ");
    await user.click(screen.getByRole("button", { name: "Add project" }));
    expect(screen.getByText("This project already exists for QA tasks.")).toBeInTheDocument();
    expect(addProject).not.toHaveBeenCalled();
  });

  it("allows an existing name for the other type", async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Reports");
    await user.selectOptions(screen.getByRole("combobox", { name: "Used for" }), "automation");
    await user.click(screen.getByRole("button", { name: "Add project" }));
    await waitFor(() => expect(addProject).toHaveBeenCalledWith({}, "t1", "Reports", "automation"));
  });

  it("adds, toasts, clears the name and reloads", async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByRole("textbox", { name: "Name" }), " Payments ");
    await user.click(screen.getByRole("button", { name: "Add project" }));
    await waitFor(() => expect(addProject).toHaveBeenCalledWith({}, "t1", "Payments", "qa"));
    expect(await screen.findByText("Project added: Payments.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("");
    expect(onChanged).toHaveBeenCalled();
  });

  it("keeps the name, shows the message and reloads the list when the list was stale", async () => {
    vi.mocked(addProject).mockRejectedValue(new UserError(STALE));
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Payments");
    await user.click(screen.getByRole("button", { name: "Add project" }));
    expect(await screen.findByText("This was changed by someone else, and the page now shows the latest version. Check it and try again.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Payments");
    expect(onChanged).toHaveBeenCalled();
  });

  it("asks before leaving with a typed name", async () => {
    const user = userEvent.setup();
    const router = mount();
    await user.type(screen.getByRole("textbox", { name: "Name" }), "x");
    void router.navigate("/other");
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
  });
});
