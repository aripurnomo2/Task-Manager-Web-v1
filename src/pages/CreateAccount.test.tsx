import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../auth/SessionProvider", () => ({ useSession: () => ({ session: null, loading: false }) }));
vi.mock("../lib/auth", async (orig) => ({ ...(await orig<typeof import("../lib/auth")>()), signUp: vi.fn() }));
vi.mock("../lib/teams", async (orig) => ({
  ...(await orig<typeof import("../lib/teams")>()),
  viewInvite: vi.fn(),
  listMyTeams: vi.fn(),
}));

import { AUTH_COPY, signUp } from "../lib/auth";
import { listMyTeams, viewInvite } from "../lib/teams";
import { CreateAccount } from "./CreateAccount";

function mount(entry = "/create-account") {
  const router = createMemoryRouter(
    [
      { path: "/create-account", element: <CreateAccount /> },
      { path: "/sign-in", element: <p>sign in page</p> },
      { path: "/teams", element: <p>teams page</p> },
    ],
    { initialEntries: [entry] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

async function fill(name: string, email: string, password: string) {
  const user = userEvent.setup();
  if (name) await user.type(screen.getByLabelText("Name"), name);
  const emailBox = screen.getByLabelText("Work email");
  await user.clear(emailBox);
  if (email) await user.type(emailBox, email);
  if (password) await user.type(screen.getByLabelText("Password"), password);
  await user.click(screen.getByRole("button", { name: "Create account" }));
}

beforeEach(() => {
  vi.mocked(signUp).mockReset();
  vi.mocked(viewInvite).mockReset();
  vi.mocked(listMyTeams).mockReset();
});

describe("CreateAccount", () => {
  it("has Name, Work email and Password with the hint", () => {
    mount();
    expect(screen.getByLabelText("Name")).toHaveAttribute("autocomplete", "name");
    expect(screen.getByLabelText("Work email")).toBeInTheDocument();
    const pw = screen.getByLabelText("Password");
    expect(pw).toHaveAttribute("autocomplete", "new-password");
    expect(pw).toHaveAccessibleDescription("At least 8 characters.");
  });

  it("prefills the email from the invite", async () => {
    vi.mocked(viewInvite).mockResolvedValue({
      teamId: "t", teamName: "Billing QA", email: "dina@example.com", isAdmin: false, isMember: true,
    });
    mount("/create-account?invite=AB12CD34EF56");
    await waitFor(() => expect(screen.getByLabelText("Work email")).toHaveValue("dina@example.com"));
  });

  it.each([
    ["blank name", "", "a@example.com", "password1", AUTH_COPY.blankName],
    ["bad email", "Dina", "not-an-email", "password1", AUTH_COPY.badEmail],
    ["short password", "Dina", "a@example.com", "1234567", AUTH_COPY.shortPassword],
  ])("shows the message for a %s without calling signUp", async (_label, name, email, password, message) => {
    mount();
    await fill(name, email, password);
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(signUp).not.toHaveBeenCalled();
  });

  it("links to Sign in when the email is already registered", async () => {
    vi.mocked(signUp).mockResolvedValue({ ok: false, message: AUTH_COPY.alreadyRegistered });
    mount();
    await fill("Dina", "a@example.com", "password1");
    expect(await screen.findByRole("alert")).toHaveTextContent(AUTH_COPY.alreadyRegistered);
    expect(screen.getByRole("alert").querySelector("a")).toHaveAttribute("href", "/sign-in");
  });
});
