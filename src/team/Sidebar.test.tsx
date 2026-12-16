import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/planning", () => ({ listSprints: vi.fn(), listProjects: vi.fn(), workCounts: vi.fn() }));
vi.mock("../lib/auth", async (orig) => ({ ...(await orig<typeof import("../lib/auth")>()), signOut: vi.fn() }));

import { signOut } from "../lib/auth";
import { listProjects, listSprints, workCounts, type Sprint } from "../lib/planning";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider, useUnsavedChanges } from "../ui/unsaved";
import { Sidebar } from "./Sidebar";
import { SprintChoiceProvider } from "./SprintChoice";
import { TeamContext } from "./TeamContext";

const TEAM = { id: "t1", name: "Billing QA", people: 3, isAdmin: true, isMember: true, memberId: "m1" };
const PROFILE = { id: "u1", displayName: "dina test", email: "dina@example.com" };

function Dirty() {
  useUnsavedChanges(true);
  return null;
}

function setNarrow(narrow: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: narrow, media: query, addEventListener: () => {}, removeEventListener: () => {},
  }));
}

const SPRINT = (o: Partial<Sprint> & Pick<Sprint, "id" | "track">): Sprint => ({
  name: o.id, startDate: "2020-01-01", endDate: "2020-01-31", workingDays: 20, isActive: true, closed: false, capacityMonth: "2020-01-01", ...o,
});

function mount(opts: { team?: Partial<typeof TEAM>; entry?: string; dirty?: boolean } = {}) {
  const team = { ...TEAM, ...opts.team };
  const router = createMemoryRouter(
    [
      {
        element: <UnsavedProvider><Outlet /></UnsavedProvider>,
        children: [
          { path: "/teams", element: <p>choose a team page</p> },
          {
            path: "/t/:teamId/*",
            element: (
              <TeamContext.Provider value={{ team, profile: PROFILE, reload: async () => {} }}>
                <SprintChoiceProvider>
                  <Sidebar team={team} profile={PROFILE} />
                  {opts.dirty && <Dirty />}
                </SprintChoiceProvider>
              </TeamContext.Provider>
            ),
          },
        ],
      },
    ],
    { initialEntries: [opts.entry ?? "/t/t1"] },
  );
  render(<ToastProvider><ConfirmProvider><RouterProvider router={router} /></ConfirmProvider></ToastProvider>);
  return router;
}

const itemNames = () => within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link").map((a) => a.textContent);

beforeEach(() => {
  vi.mocked(signOut).mockReset();
  vi.mocked(listSprints).mockReset().mockResolvedValue([]);
  vi.mocked(listProjects).mockReset().mockResolvedValue([]);
  vi.mocked(workCounts).mockReset().mockResolvedValue([]);
  sessionStorage.clear();
  setNarrow(false);
});

describe("Sidebar", () => {
  it("shows the team with a Switch link and every item in order", () => {
    mount();
    const side = screen.getByRole("complementary", { name: "Team and navigation" });
    expect(within(side).getByText("QA")).toBeInTheDocument();
    expect(within(side).getByText("Billing QA")).toBeInTheDocument();
    expect(within(side).getByRole("link", { name: "Switch team" })).toHaveAttribute("href", "/teams");
    expect(itemNames()).toEqual([
      "Dashboard", "My work", "QA tasks", "Automation", "Capacity", "Export", "Sprints", "Team", "Settings",
    ]);
    expect(within(side).getAllByRole("list")).toHaveLength(2);
    expect(screen.getByRole("link", { name: "Capacity" })).toHaveAttribute("href", "/t/t1/capacity");
  });

  it("shows open counts by My work, QA tasks and Automation when the team has a sprint", async () => {
    vi.mocked(listSprints).mockResolvedValue([SPRINT({ id: "q1", track: "qa" }), SPRINT({ id: "a1", track: "automation" })]);
    vi.mocked(listProjects).mockResolvedValue([{ id: "p1", name: "Billing", tracks: ["qa"] }, { id: "po", name: "OffDay", tracks: ["qa"] }]);
    const row = (o: object) => ({ ownerId: "m2", sprintId: "q1", projectId: "p1", track: "qa" as const, total: 5, notDone: 2, ...o });
    vi.mocked(workCounts).mockResolvedValue([
      row({}), row({ ownerId: "m1", notDone: 1 }), row({ projectId: "po", notDone: 9 }), row({ sprintId: "a1", track: "automation", ownerId: "m1", notDone: 4 }),
    ]);
    mount();
    expect(await screen.findByRole("link", { name: /^QA tasks\s*3 open$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^My work\s*5 open$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Automation\s*4 open$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();
  });

  it("shows no counts when the team has no sprint", async () => {
    mount();
    await waitFor(() => expect(workCounts).toHaveBeenCalled());
    expect(screen.queryByText(/ open$/)).not.toBeInTheDocument();
  });

  it("leaves out My work without member access and Sprints without admin access", () => {
    mount({ team: { isMember: false, isAdmin: false } });
    expect(screen.queryByRole("link", { name: "My work" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sprints" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toBeInTheDocument();
  });

  it("marks only the current item", () => {
    mount({ entry: "/t/t1/qa" });
    expect(screen.getByRole("link", { name: "QA tasks" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("shows initials and name in the bottom row", () => {
    mount();
    expect(screen.getByText("DT")).toBeInTheDocument();
    expect(screen.getByText("dina test")).toBeInTheDocument();
  });

  it("signs out at once when nothing is unsaved", async () => {
    mount();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });

  it("asks before signing out with unsaved changes and signs out only after Discard and leave", async () => {
    mount({ dirty: true });
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(signOut).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await userEvent.click(await screen.findByRole("button", { name: "Discard and leave" }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
  });

  describe("below 900px", () => {
    beforeEach(() => setNarrow(true));

    it("opens the drawer from Menu, closes it with Escape and returns focus to Menu", async () => {
      mount();
      const menu = screen.getByRole("button", { name: "Menu" });
      expect(menu).toHaveAttribute("aria-expanded", "false");
      await userEvent.click(menu);
      expect(menu).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("complementary", { name: "Team and navigation" })).toHaveClass("open");
      await userEvent.keyboard("{Escape}");
      expect(menu).toHaveAttribute("aria-expanded", "false");
      expect(screen.getByRole("complementary", { name: "Team and navigation" })).not.toHaveClass("open");
      expect(menu).toHaveFocus();
    });

    it("closes the drawer when a link is followed", async () => {
      mount();
      await userEvent.click(screen.getByRole("button", { name: "Menu" }));
      await userEvent.click(screen.getByRole("link", { name: "Capacity" }));
      expect(screen.getByRole("button", { name: "Menu" })).toHaveAttribute("aria-expanded", "false");
    });

    it("closes the drawer from the scrim", async () => {
      mount();
      await userEvent.click(screen.getByRole("button", { name: "Menu" }));
      await userEvent.click(screen.getByRole("button", { name: "Close menu", hidden: true }));
      expect(screen.getByRole("button", { name: "Menu" })).toHaveAttribute("aria-expanded", "false");
    });
  });
});
