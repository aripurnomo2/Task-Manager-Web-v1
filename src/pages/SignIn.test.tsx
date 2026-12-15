import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../auth/SessionProvider", () => ({ useSession: () => ({ session: null, loading: false }) }));
vi.mock("../lib/auth", async (orig) => ({ ...(await orig<typeof import("../lib/auth")>()), signIn: vi.fn() }));
vi.mock("../lib/teams", async (orig) => ({
  ...(await orig<typeof import("../lib/teams")>()),
  viewInvite: vi.fn(),
  listMyTeams: vi.fn(),
}));

import { signIn } from "../lib/auth";
import { inviteMessage, listMyTeams, viewInvite } from "../lib/teams";
import { SignIn } from "./SignIn";

function mount(entry = "/sign-in") {
  const router = createMemoryRouter(
    [
      { path: "/sign-in", element: <SignIn /> },
      { path: "/create-account", element: <p>create page</p> },
      { path: "/teams", element: <p>teams page</p> },
      { path: "/t/:id", element: <p>team page</p> },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.mocked(signIn).mockReset();
  vi.mocked(viewInvite).mockReset();
  vi.mocked(listMyTeams).mockReset();
});

describe("SignIn", () => {
  it("labels the fields and sets autocomplete", () => {
    mount();
    expect(screen.getByLabelText("Work email")).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password");
  });

  it("shows the shared message when sign-in fails", async () => {
    vi.mocked(signIn).mockResolvedValue({ ok: false, message: "Email or password is not right." });
    mount();
    await userEvent.type(screen.getByLabelText("Work email"), "a@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "wrongpass1");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is not right.");
  });

  it("goes to the only team after signing in", async () => {
    vi.mocked(signIn).mockResolvedValue({ ok: true });
    vi.mocked(listMyTeams).mockResolvedValue([{ id: "t1", name: "A", people: 1, isAdmin: true, isMember: true }]);
    const router = mount();
    await userEvent.type(screen.getByLabelText("Work email"), "a@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "password1");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/t/t1"));
  });

  it("names the team and email of an invite", async () => {
    vi.mocked(viewInvite).mockResolvedValue({
      teamId: "t", teamName: "Billing QA", email: "dina@example.com", isAdmin: false, isMember: true,
    });
    mount("/sign-in?invite=AB12CD34EF56");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "You are invited to join Billing QA. Sign in or create an account with dina@example.com to accept.",
    );
  });

  it("explains an invite that is gone", async () => {
    vi.mocked(viewInvite).mockResolvedValue(null);
    mount("/sign-in?invite=AB12CD34EF56");
    expect(await screen.findByRole("status")).toHaveTextContent(inviteMessage("not_found"));
  });

  it("shows the forgot-password note and keeps the invite on the sign-up link", async () => {
    vi.mocked(viewInvite).mockResolvedValue(null);
    mount("/sign-in?invite=AB12CD34EF56");
    expect(screen.getByText(/Forgot your password\? Ask the person who runs this site/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create an account" })).toHaveAttribute(
      "href", "/create-account?invite=AB12CD34EF56",
    );
    await screen.findByRole("status");
  });
});
