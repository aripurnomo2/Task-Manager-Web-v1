import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/profile", () => ({ updateDisplayName: vi.fn() }));
vi.mock("../lib/auth", async (orig) => ({ ...(await orig<typeof import("../lib/auth")>()), changePassword: vi.fn() }));

import { AUTH_COPY, changePassword } from "../lib/auth";
import { loadPrefs } from "../lib/prefs";
import { updateDisplayName } from "../lib/profile";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { Settings } from "./Settings";

const reload = vi.fn();
const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };

function value(isAdmin: boolean): TeamValue {
  return { team: { id: "t1", name: "Billing QA", people: 3, isAdmin, isMember: true, memberId: "m1" }, profile: PROFILE, reload };
}

function mount(isAdmin = true) {
  const router = createMemoryRouter(
    [{
      element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
      children: [
        { path: "/t/:teamId/settings", element: <TeamContext.Provider value={value(isAdmin)}><Settings /></TeamContext.Provider> },
        { path: "/t/:teamId", element: <p>dashboard page</p> },
        { path: "/t/:teamId/team", element: <p>team page</p> },
      ],
    }],
    { initialEntries: ["/t/t1/settings"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.mocked(updateDisplayName).mockReset().mockResolvedValue(undefined);
  vi.mocked(changePassword).mockReset().mockResolvedValue({ ok: true });
  reload.mockReset().mockResolvedValue(undefined);
});

describe("Settings", () => {
  it("shows the profile, theme, task list choices and the password section", () => {
    mount();
    expect(screen.getByLabelText("Name")).toHaveValue("Dina Test");
    expect(screen.getByText("Email: dina@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Access in Billing QA:/)).toHaveTextContent("Admin and member. Change it on the Team page.");
    expect(screen.getByRole("link", { name: "Team" })).toHaveAttribute("href", "/t/t1/team");
    const theme = screen.getByRole("group", { name: "Theme" });
    expect(theme.querySelectorAll('input[type="radio"]')).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "Same as device" })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Unfinished tickets open/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /All tickets closed/ })).not.toBeChecked();
    expect(screen.getByLabelText("Current password")).toHaveAttribute("autocomplete", "current-password");
    const next = screen.getByLabelText("New password");
    expect(next).toHaveAttribute("autocomplete", "new-password");
    expect(next).toHaveAccessibleDescription("At least 8 characters.");
    expect(screen.getByRole("button", { name: "Change password" })).toBeInTheDocument();
  });

  it("tells a non-admin that an admin changes access, with no link", () => {
    mount(false);
    expect(screen.getByText(/Access in Billing QA:/)).toHaveTextContent("Member. An admin can change it on the Team page.");
    expect(screen.queryByRole("link", { name: "Team" })).not.toBeInTheDocument();
  });

  it("shows the saved choices", () => {
    localStorage.setItem("qa-prefs:u1", JSON.stringify({ theme: "dark", lists: "none" }));
    mount();
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("radio", { name: /All tickets closed/ })).toBeChecked();
  });

  it("refuses a blank name and saves nothing", async () => {
    const user = userEvent.setup();
    mount();
    await user.clear(screen.getByLabelText("Name"));
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(screen.getByText("Enter your name. It shows on your tasks.")).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveFocus();
    expect(updateDisplayName).not.toHaveBeenCalled();
    expect(localStorage.getItem("qa-prefs:u1")).toBeNull();
  });

  it("saves the name once, stores the choices, applies the theme and confirms", async () => {
    const user = userEvent.setup();
    mount();
    await user.clear(screen.getByLabelText("Name"));
    await user.type(screen.getByLabelText("Name"), "  Dina Q  ");
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    await user.click(screen.getByRole("radio", { name: /All tickets open/ }));
    let finish!: () => void;
    vi.mocked(updateDisplayName).mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    // The second press arrives while the first save is still running.
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    await user.keyboard("{Enter}");
    finish();
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(updateDisplayName).toHaveBeenCalledTimes(1);
    expect(updateDisplayName).toHaveBeenCalledWith({}, "Dina Q");
    expect(loadPrefs("u1")).toEqual({ theme: "dark", lists: "all" });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByText("Settings saved.")).toBeInTheDocument();
  });

  it("shows a save failure and does not apply the theme", async () => {
    vi.mocked(updateDisplayName).mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem("qa-prefs:u1")).toBeNull();
  });

  it("asks before a sidebar-style navigation when a field changed, and Cancel keeps the edit", async () => {
    const user = userEvent.setup();
    const router = mount();
    await user.type(screen.getByLabelText("Name"), "x");
    void router.navigate("/t/t1");
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(router.state.location.pathname).toBe("/t/t1/settings");
    expect(screen.getByLabelText("Name")).toHaveValue("Dina Testx");
    void router.navigate("/t/t1");
    await user.click(await screen.findByRole("button", { name: "Discard and leave" }));
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
  });

  it("does not ask after saving", async () => {
    const user = userEvent.setup();
    const router = mount();
    await user.click(screen.getByRole("radio", { name: "Light" }));
    await user.click(screen.getByRole("button", { name: "Save settings" }));
    await screen.findByText("Settings saved.");
    await router.navigate("/t/t1");
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
  });

  it("does not ask when nothing changed", async () => {
    const router = mount();
    await router.navigate("/t/t1");
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
  });

  it("changes the password and clears both fields", async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), "new-password-1");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText("Password changed.")).toBeInTheDocument();
    expect(changePassword).toHaveBeenCalledWith({}, "dina@example.com", "old-password", "new-password-1");
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("New password")).toHaveValue("");
  });

  it.each([
    ["a short new password", AUTH_COPY.shortPassword],
    ["a wrong current password", AUTH_COPY.wrongCurrent],
  ])("shows the message for %s and keeps the fields", async (_name, message) => {
    vi.mocked(changePassword).mockResolvedValue({ ok: false, message });
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), "abc");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByLabelText("Current password")).toHaveValue("old-password");
  });
});
