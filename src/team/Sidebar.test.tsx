import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/auth", async (orig) => ({ ...(await orig<typeof import("../lib/auth")>()), signOut: vi.fn() }));

import { signOut } from "../lib/auth";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider, useUnsavedChanges } from "../ui/unsaved";
import { Sidebar } from "./Sidebar";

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

function mount(opts: { team?: Partial<typeof TEAM>; entry?: string; dirty?: boolean } = {}) {
  const router = createMemoryRouter(
    [
      {
        element: <UnsavedProvider><Outlet /></UnsavedProvider>,
        children: [
          { path: "/teams", element: <p>choose a team page</p> },
          {
            path: "/t/:teamId/*",
            element: (
              <>
                <Sidebar team={{ ...TEAM, ...opts.team }} profile={PROFILE} />
                {opts.dirty && <Dirty />}
              </>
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
