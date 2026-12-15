import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ email: "dina@example.com" }));

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../auth/SessionProvider", () => ({
  useSession: () => ({
    session: { user: { id: "u1", email: state.email, user_metadata: { name: "Dina Test" } } },
    loading: false,
  }),
}));
vi.mock("../lib/auth", async (orig) => ({ ...(await orig<typeof import("../lib/auth")>()), signOut: vi.fn() }));
vi.mock("../lib/profile", () => ({ getProfile: vi.fn() }));
vi.mock("../lib/teams", async (orig) => ({
  ...(await orig<typeof import("../lib/teams")>()),
  listMyTeams: vi.fn(),
  createTeam: vi.fn(),
  viewInvite: vi.fn(),
  acceptInvite: vi.fn(),
  declineInvite: vi.fn(),
}));

import { UserError } from "../lib/errors";
import { signOut } from "../lib/auth";
import { getProfile } from "../lib/profile";
import { acceptInvite, createTeam, declineInvite, inviteMessage, listMyTeams, viewInvite } from "../lib/teams";
import { ToastProvider } from "../ui/Toast";
import { ChooseTeam } from "./ChooseTeam";

const CODE = "AB12CD34EF56";
const INVITE = { teamId: "t9", teamName: "Billing QA", email: "dina@example.com", isAdmin: false, isMember: true };

function mount(entry = "/teams") {
  const router = createMemoryRouter(
    [
      { path: "/teams", element: <ChooseTeam /> },
      { path: "/sign-in", element: <p>sign in page</p> },
      { path: "/t/:id", element: <p>team page</p> },
    ],
    { initialEntries: [entry] },
  );
  render(<ToastProvider><RouterProvider router={router} /></ToastProvider>);
  return router;
}

beforeEach(() => {
  state.email = "dina@example.com";
  for (const fn of [listMyTeams, createTeam, viewInvite, acceptInvite, declineInvite, signOut, getProfile]) vi.mocked(fn).mockReset();
  vi.mocked(getProfile).mockResolvedValue({ id: "u1", displayName: "Dina Renamed", email: "dina@example.com" });
  vi.mocked(listMyTeams).mockResolvedValue([]);
});

describe("ChooseTeam", () => {
  it("lists teams with people and role, and opens one", async () => {
    vi.mocked(listMyTeams).mockResolvedValue([{ id: "t1", name: "Billing QA", people: 3, isAdmin: true, isMember: true }]);
    const router = mount();
    expect(await screen.findByText("Billing QA", { selector: "b" })).toBeInTheDocument();
    expect(screen.getByText("3 people, you are an admin and member")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open Billing QA" }));
    expect(router.state.location.pathname).toBe("/t/t1");
  });

  it("explains an empty list", async () => {
    mount();
    expect(await screen.findByText("You are not in a team yet. Paste an invite link below, or create your own team.")).toBeInTheDocument();
  });

  it("shows an invitation for the signed-in email", async () => {
    vi.mocked(viewInvite).mockResolvedValue(INVITE);
    mount(`/teams?invite=${CODE}`);
    expect(await screen.findByText("Invited as member")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Join team" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Decline" })).toBeInTheDocument();
  });

  it("shows the wrong-email text and no Join button for another email", async () => {
    vi.mocked(viewInvite).mockResolvedValue({ ...INVITE, email: "Other@Example.com" });
    mount(`/teams?invite=${CODE}`);
    expect(await screen.findByText(/This invite is for Other@Example.com. Sign out and use that email to join./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join team" })).not.toBeInTheDocument();
  });

  it("accepts once on a double click and opens the team", async () => {
    vi.mocked(viewInvite).mockResolvedValue(INVITE);
    vi.mocked(acceptInvite).mockResolvedValue("joined");
    const router = mount(`/teams?invite=${CODE}`);
    const join = await screen.findByRole("button", { name: "Join team" });
    await userEvent.dblClick(join);
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/t9"));
    expect(acceptInvite).toHaveBeenCalledTimes(1);
    expect(acceptInvite).toHaveBeenCalledWith({}, CODE);
  });

  it("shows the message of any other outcome", async () => {
    vi.mocked(viewInvite).mockResolvedValue(INVITE);
    vi.mocked(acceptInvite).mockResolvedValue("not_found");
    mount(`/teams?invite=${CODE}`);
    await userEvent.click(await screen.findByRole("button", { name: "Join team" }));
    expect(await screen.findByText(inviteMessage("not_found"))).toHaveAttribute("role", "alert");
  });

  it("builds the wrong-email text itself when the server says wrong_email", async () => {
    vi.mocked(viewInvite).mockResolvedValue(INVITE);
    vi.mocked(acceptInvite).mockResolvedValue("wrong_email");
    mount(`/teams?invite=${CODE}`);
    await userEvent.click(await screen.findByRole("button", { name: "Join team" }));
    expect(await screen.findByText("This invite is for dina@example.com. Sign out and use that email to join.")).toHaveAttribute("role", "alert");
  });

  it("declines and removes the card", async () => {
    vi.mocked(viewInvite).mockResolvedValue(INVITE);
    vi.mocked(declineInvite).mockResolvedValue("declined");
    mount(`/teams?invite=${CODE}`);
    await userEvent.click(await screen.findByRole("button", { name: "Decline" }));
    expect(await screen.findByText("Invite declined.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Join team" })).not.toBeInTheDocument();
  });

  it("finds an invitation from a pasted link", async () => {
    vi.mocked(viewInvite).mockResolvedValue(INVITE);
    mount();
    await screen.findByText(/You are not in a team yet/);
    await userEvent.type(screen.getByLabelText("Invite link or code"), `https://qa.example.com/join/${CODE}`);
    await userEvent.click(screen.getByRole("button", { name: "Find invitation" }));
    expect(await screen.findByText("Invited as member")).toBeInTheDocument();
    expect(viewInvite).toHaveBeenCalledWith({}, CODE);
  });

  it("shows the not found message for an unknown code", async () => {
    vi.mocked(viewInvite).mockResolvedValue(null);
    mount();
    await screen.findByText(/You are not in a team yet/);
    await userEvent.type(screen.getByLabelText("Invite link or code"), CODE);
    await userEvent.click(screen.getByRole("button", { name: "Find invitation" }));
    await waitFor(() => expect(screen.getAllByRole("alert").some((a) => a.textContent === inviteMessage("not_found"))).toBe(true));
  });

  it("asks for a team name", async () => {
    vi.mocked(createTeam).mockRejectedValue(new UserError("Enter a team name."));
    mount();
    await screen.findByText(/You are not in a team yet/);
    await userEvent.click(screen.getByRole("button", { name: "Create team" }));
    expect(await screen.findByText("Enter a team name.")).toBeInTheDocument();
  });

  it("creates a team once and opens it", async () => {
    vi.mocked(createTeam).mockResolvedValue("t7");
    const router = mount();
    await screen.findByText(/You are not in a team yet/);
    await userEvent.type(screen.getByLabelText("Team name"), "Portament QA");
    await userEvent.dblClick(screen.getByRole("button", { name: "Create team" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/t7"));
    expect(createTeam).toHaveBeenCalledTimes(1);
    expect(createTeam).toHaveBeenCalledWith({}, "Portament QA");
  });

  it("offers Try again when the teams cannot load", async () => {
    vi.mocked(listMyTeams).mockRejectedValueOnce(new Error("boom"));
    mount();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Something went wrong. Try again.")).toBeInTheDocument();
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/You are not in a team yet/)).toBeInTheDocument();
  });

  it("signs out and goes to Sign in", async () => {
    vi.mocked(signOut).mockResolvedValue();
    const router = mount();
    await screen.findByText(/You are not in a team yet/);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/sign-in"));
    expect(signOut).toHaveBeenCalled();
  });

  it("greets with the profile name, not the sign-up name", async () => {
    mount();
    expect(await screen.findByText("Signed in as Dina Renamed. Each team only sees its own data.")).toBeInTheDocument();
  });

  it("greets with the email when the profile cannot be loaded", async () => {
    vi.mocked(getProfile).mockRejectedValue(new Error("boom"));
    mount();
    expect(await screen.findByText("Signed in as dina@example.com. Each team only sees its own data.")).toBeInTheDocument();
  });

  it("shows why sign out failed and stays on the page", async () => {
    vi.mocked(signOut).mockRejectedValue(new TypeError("Failed to fetch"));
    const router = mount();
    await screen.findByText(/You are not in a team yet/);
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByText("Could not reach the server. Check your connection and try again.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/teams");
  });
});
