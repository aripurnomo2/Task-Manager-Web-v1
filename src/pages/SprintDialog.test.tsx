import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/planning", () => ({ createSprint: vi.fn(), updateSprint: vi.fn() }));

import { UserError } from "../lib/errors";
import { createSprint, updateSprint, type Sprint } from "../lib/planning";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { SprintDialog } from "./SprintDialog";

const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };
const sprint = (o: Partial<Sprint> & Pick<Sprint, "id" | "name">): Sprint => ({
  track: "qa", startDate: "2026-11-01", endDate: "2026-11-30", workingDays: 21, isActive: false, closed: false,
  capacityMonth: "2026-11-01", ...o,
});
const EXISTING = [sprint({ id: "s1", name: "Sprint1", isActive: true }), sprint({ id: "s2", name: "Sprint2", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 23 })];

const onDone = vi.fn();
const onClose = vi.fn();
const onStale = vi.fn();

function mount(o: { track?: "qa" | "automation"; sprint?: Sprint | null; sprints?: Sprint[] } = {}) {
  const team: TeamValue["team"] = { id: "t1", name: "Billing QA", people: 3, isAdmin: true, isMember: true, memberId: "m1" };
  const dialog = (
    <TeamContext.Provider value={{ team, profile: PROFILE, reload: vi.fn() }}>
      <SprintDialog
        track={o.track ?? "qa"} sprint={o.sprint ?? null} sprints={o.sprints ?? EXISTING}
        length={{ count: 1, unit: "months" }} onDone={onDone} onClose={onClose} onStale={onStale}
      />
    </TeamContext.Provider>
  );
  const router = createMemoryRouter([{
    element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
    children: [{ path: "/", element: dialog }, { path: "/other", element: <p>other page</p> }],
  }]);
  render(<RouterProvider router={router} />);
  return router;
}

const name = () => screen.getByLabelText("Name") as HTMLInputElement;
const start = () => screen.getByLabelText("Start date") as HTMLInputElement;
const end = () => screen.getByLabelText("End date") as HTMLInputElement;
const days = () => screen.getByLabelText("Working days") as HTMLInputElement;
const submit = (label = "Create sprint") => userEvent.click(screen.getByRole("button", { name: label }));
const setDate = (el: HTMLInputElement, v: string) => { el.focus(); return userEvent.type(el, v); };

beforeEach(() => {
  vi.mocked(createSprint).mockReset().mockResolvedValue("new");
  vi.mocked(updateSprint).mockReset().mockResolvedValue(undefined);
  onDone.mockReset().mockResolvedValue(undefined);
  onClose.mockReset();
  onStale.mockReset().mockResolvedValue(undefined);
});

describe("SprintDialog", () => {
  it("opens a new sprint filled from the next sprint defaults", () => {
    mount();
    expect(screen.getByRole("heading", { name: "New QA task sprint" })).toBeInTheDocument();
    expect(name()).toHaveValue("Sprint3");
    expect(start()).toHaveValue("2027-01-01");
    expect(end()).toHaveValue("2027-01-31");
    expect(days()).toHaveValue(21);
    expect(screen.getByText("21 weekdays between the dates. Lower it for public holidays.")).toBeInTheDocument();
    expect(screen.getByText("Capacity month: January 2027.")).toBeInTheDocument();
  });

  it("titles a new automation sprint", () => {
    mount({ track: "automation", sprints: [] });
    expect(screen.getByRole("heading", { name: "New automation sprint" })).toBeInTheDocument();
  });

  it("creates the sprint with the trimmed name and then reports done", async () => {
    mount();
    await userEvent.clear(name());
    await userEvent.type(name(), "  Sprint9  ");
    await submit();
    await waitFor(() => expect(createSprint).toHaveBeenCalledWith({}, "t1", "qa", {
      name: "Sprint9", startDate: "2027-01-01", endDate: "2027-01-31", workingDays: 21,
    }));
    expect(await screen.findByText("Sprint created: Sprint9.")).toBeInTheDocument();
    expect(onDone).toHaveBeenCalled();
  });

  it("working days follows the dates until it is edited by hand", async () => {
    mount();
    await userEvent.clear(end());
    await setDate(end(), "2027-01-15");
    expect(days()).toHaveValue(11);
    expect(screen.getByText("11 weekdays between the dates. Lower it for public holidays.")).toBeInTheDocument();
    await userEvent.clear(days());
    await userEvent.type(days(), "9");
    await userEvent.clear(end());
    await setDate(end(), "2027-01-29");
    expect(days()).toHaveValue(9);
    expect(screen.getByText("21 weekdays between the dates. Lower it for public holidays.")).toBeInTheDocument();
  });

  it("refuses each problem with its message, joined, before any request", async () => {
    mount();
    await userEvent.clear(name());
    await userEvent.clear(start());
    await userEvent.clear(end());
    await userEvent.clear(days());
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a name. Choose a start date. Choose an end date.");
    expect(name()).toHaveAttribute("aria-invalid", "true");
    expect(name()).toHaveFocus();
    expect(createSprint).not.toHaveBeenCalled();
  });

  it("refuses a name another sprint of this type has, ignoring case and spaces", async () => {
    mount();
    await userEvent.clear(name());
    await userEvent.type(name(), " sprint1 ");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Another QA task sprint already has this name.");
    expect(createSprint).not.toHaveBeenCalled();
  });

  it("says automation in the duplicate message", async () => {
    mount({ track: "automation", sprints: [sprint({ id: "a1", name: "Auto1", track: "automation" })] });
    await userEvent.clear(name());
    await userEvent.type(name(), "AUTO1");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Another automation sprint already has this name.");
  });

  it("refuses an end date before the start date and focuses it", async () => {
    mount();
    await userEvent.clear(end());
    await setDate(end(), "2026-12-01");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("End date cannot be before the start date.");
    expect(end()).toHaveAttribute("aria-invalid", "true");
    expect(end()).toHaveFocus();
    expect(createSprint).not.toHaveBeenCalled();
  });

  it("refuses working days above the weekdays between the dates", async () => {
    mount();
    await userEvent.clear(days());
    await userEvent.type(days(), "22");
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Working days must be between 0 and 21.");
    expect(days()).toHaveFocus();
    expect(createSprint).not.toHaveBeenCalled();
  });

  it("edits with the sprint's own values and may keep its own name", async () => {
    mount({ sprint: EXISTING[1] });
    expect(screen.getByRole("heading", { name: "Edit Sprint2" })).toBeInTheDocument();
    expect(name()).toHaveValue("Sprint2");
    expect(start()).toHaveValue("2026-12-01");
    expect(end()).toHaveValue("2026-12-31");
    expect(days()).toHaveValue(23);
    await userEvent.clear(days());
    await userEvent.type(days(), "21");
    await submit("Save changes");
    await waitFor(() => expect(updateSprint).toHaveBeenCalledWith({}, "s2", {
      name: "Sprint2", startDate: "2026-12-01", endDate: "2026-12-31", workingDays: 21,
    }));
    expect(await screen.findByText("Changes saved: Sprint2.")).toBeInTheDocument();
    expect(onDone).toHaveBeenCalled();
  });

  it("keeps what was typed and reloads when the sprint is gone", async () => {
    vi.mocked(updateSprint).mockRejectedValue(new UserError("This changed while you were looking. The list is up to date now."));
    mount({ sprint: EXISTING[1] });
    await userEvent.clear(name());
    await userEvent.type(name(), "Renamed");
    await submit("Save changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("This changed while you were looking.");
    expect(name()).toHaveValue("Renamed");
    expect(onStale).toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("shows the duplicate message when the database refuses the name", async () => {
    vi.mocked(createSprint).mockRejectedValue({ code: "23505" });
    mount();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Another QA task sprint already has this name.");
    expect(onStale).toHaveBeenCalled();
  });

  it("keeps the input and shows a friendly message on another failure", async () => {
    vi.mocked(createSprint).mockRejectedValue(new Error("boom"));
    mount();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
    expect(name()).toHaveValue("Sprint3");
    expect(onStale).not.toHaveBeenCalled();
  });

  it("asks before leaving with a changed field", async () => {
    const router = mount();
    await userEvent.type(name(), "x");
    void router.navigate("/other");
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeInTheDocument();
    expect(screen.queryByText("other page")).not.toBeInTheDocument();
  });

  it("does not ask when nothing was changed", async () => {
    const router = mount();
    await router.navigate("/other");
    expect(await screen.findByText("other page")).toBeInTheDocument();
  });

  it("does not ask after saving", async () => {
    const router = mount();
    await userEvent.type(name(), "x");
    await submit();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    await router.navigate("/other");
    expect(await screen.findByText("other page")).toBeInTheDocument();
  });

  it("does not ask after Cancel", async () => {
    const router = mount();
    await userEvent.type(name(), "x");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    await router.navigate("/other");
    expect(await screen.findByText("other page")).toBeInTheDocument();
  });
});
