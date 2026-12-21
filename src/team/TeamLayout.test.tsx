import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/teams", async (orig) => ({ ...(await orig<typeof import("../lib/teams")>()), getMembership: vi.fn() }));
vi.mock("../lib/profile", () => ({ getProfile: vi.fn() }));

import { getProfile } from "../lib/profile";
import { getMembership } from "../lib/teams";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { TeamLayout } from "./TeamLayout";
import { Outlet } from "react-router";

const TEAM = { id: "t1", name: "Billing QA", people: 3, isAdmin: true, isMember: true, memberId: "m1" };
const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };

const Page = ({ title }: { title: string }) => <><h1>{title}</h1><p>The page of this route.</p></>;

function mount(entry = "/t/t1") {
  const router = createMemoryRouter(
    [
      {
        element: <UnsavedProvider><Outlet /></UnsavedProvider>,
        children: [
          { path: "/teams", element: <p>choose a team page</p> },
          {
            path: "/t/:teamId",
            element: <TeamLayout />,
            children: [
              { index: true, element: <Page title="Dashboard" /> },
              { path: "qa", element: <Page title="QA tasks" /> },
            ],
          },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  render(
    <ToastProvider><ConfirmProvider><RouterProvider router={router} /></ConfirmProvider></ToastProvider>,
  );
  return router;
}

beforeEach(() => {
  vi.mocked(getMembership).mockReset().mockResolvedValue(TEAM);
  vi.mocked(getProfile).mockReset().mockResolvedValue(PROFILE);
});

describe("TeamLayout", () => {
  it("shows the loading state, then the shell with the page", async () => {
    mount();
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByText("The page of this route.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "QA tasks" })).toBeInTheDocument();
    expect(getMembership).toHaveBeenCalledWith({}, "t1");
  });

  it("sends a removed member to Choose a team with a message", async () => {
    vi.mocked(getMembership).mockResolvedValue(null);
    const router = mount("/t/t9");
    expect(await screen.findByText("choose a team page")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/teams");
    expect(screen.getByText("You no longer have access to that team.")).toBeInTheDocument();
  });

  it("shows the error state and retries", async () => {
    vi.mocked(getMembership).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not reach the server");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard" })).toBeInTheDocument();
    await waitFor(() => expect(getMembership).toHaveBeenCalledTimes(2));
  });
});
