import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
vi.mock("../../lib/people", async (orig) => ({
  ...(await orig<typeof import("../../lib/people")>()),
  createInvite: vi.fn(),
  cancelInvite: vi.fn(),
}));

import { cancelInvite, createInvite, type PendingInvite, type Person } from "../../lib/people";
import { TeamContext } from "../../team/TeamContext";
import { ConfirmProvider } from "../../ui/ConfirmDialog";
import { ToastProvider } from "../../ui/Toast";
import { UnsavedProvider } from "../../ui/unsaved";
import { InviteForm } from "./InviteForm";
import { PendingInvites } from "./PendingInvites";

const reload = vi.fn();
const onChanged = vi.fn();
const team = { id: "t1", name: "Billing QA", people: 3, isAdmin: true, isMember: true, memberId: "m1" };
const profile = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };

const dina: Person = { memberId: "m1", name: "Dina Test", email: "dina@example.com", isAdmin: true, isMember: true, isYou: true };
const budi: Person = { memberId: "m3", name: "Budi Santoso", email: null, isAdmin: false, isMember: true, isYou: false };
const pending: PendingInvite[] = [
  { email: "citra@example.com", name: "Citra Dewi", code: "ABCD1234EFGH", memberId: null, isAdmin: false, isMember: true },
  { email: "budi@example.com", name: "Budi Santoso", code: "ZZZZ9999YYYY", memberId: "m3", isAdmin: true, isMember: true },
];

function mount(ui: React.ReactNode) {
  const router = createMemoryRouter(
    [{
      element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
      children: [
        { path: "/", element: <TeamContext.Provider value={{ team, profile, reload }}>{ui}</TeamContext.Provider> },
        { path: "/other", element: <p>other page</p> },
      ],
    }],
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  vi.mocked(createInvite).mockReset().mockResolvedValue("CODE");
  vi.mocked(cancelInvite).mockReset().mockResolvedValue(undefined);
  onChanged.mockReset().mockResolvedValue(undefined);
});

describe("PendingInvites", () => {
  const writeText = vi.fn();
  // userEvent.setup() installs its own clipboard, so the stub goes in after it.
  const setup = (clipboard: unknown = { writeText }) => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
    return user;
  };
  beforeEach(() => writeText.mockReset().mockResolvedValue(undefined));

  it("renders nothing when there are no invites", () => {
    mount(<PendingInvites invites={[]} onChanged={onChanged} />);
    expect(screen.queryByText("Pending invitations")).not.toBeInTheDocument();
  });

  it("lists invites with code and marks Link invites", () => {
    mount(<PendingInvites invites={pending} onChanged={onChanged} />);
    expect(screen.getByRole("heading", { name: "Pending invitations" })).toBeInTheDocument();
    for (const h of ["Name", "Email", "Access", "Invite code"]) expect(screen.getByRole("columnheader", { name: h })).toBeInTheDocument();
    const row = screen.getByRole("row", { name: /Budi Santoso/ });
    expect(row).toHaveTextContent("Budi Santoso (already in the team)");
    expect(row).toHaveTextContent("ZZZZ9999YYYY");
    expect(screen.getByRole("row", { name: /Citra Dewi/ })).not.toHaveTextContent("already in the team");
  });

  it("copies the invite link and says so", async () => {
    const user = setup();
    mount(<PendingInvites invites={pending} onChanged={onChanged} />);
    await user.click(screen.getByRole("button", { name: "Copy the invite link for Citra Dewi" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/join/ABCD1234EFGH`);
    expect(await screen.findByText("Invite link copied. Send it to Citra Dewi.")).toBeInTheDocument();
  });

  it("shows the code when the clipboard rejects", async () => {
    const user = setup();
    // Once: user-event writes to the clipboard again when the test ends.
    writeText.mockImplementationOnce(() => Promise.reject(new Error("denied")));
    mount(<PendingInvites invites={pending} onChanged={onChanged} />);
    await user.click(screen.getByRole("button", { name: "Copy the invite link for Citra Dewi" }));
    expect(await screen.findByText("Could not copy the link. Send the invite code ABCD1234EFGH instead.")).toBeInTheDocument();
  });

  it("shows the code when there is no clipboard", async () => {
    const user = setup(null);
    mount(<PendingInvites invites={pending} onChanged={onChanged} />);
    await user.click(screen.getByRole("button", { name: "Copy the invite link for Citra Dewi" }));
    expect(await screen.findByText(/Send the invite code ABCD1234EFGH instead/)).toBeInTheDocument();
  });

  it("cancels an invite, toasts and reloads", async () => {
    const user = setup();
    mount(<PendingInvites invites={pending} onChanged={onChanged} />);
    await user.click(within(screen.getByRole("row", { name: /Citra Dewi/ })).getByRole("button", { name: "Cancel invite" }));
    expect(cancelInvite).toHaveBeenCalledWith({}, "t1", "citra@example.com");
    expect(await screen.findByText("Invite cancelled.")).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });

  it("sends one request when Cancel invite is clicked twice", async () => {
    let release: () => void = () => {};
    vi.mocked(cancelInvite).mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    const user = setup();
    mount(<PendingInvites invites={pending} onChanged={onChanged} />);
    const button = within(screen.getByRole("row", { name: /Citra Dewi/ })).getByRole("button", { name: "Cancel invite" });
    await user.click(button);
    await user.click(button);
    expect(cancelInvite).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });

  it("shows the stale message and still reloads when the cancel fails", async () => {
    vi.mocked(cancelInvite).mockRejectedValue(new TypeError("Failed to fetch"));
    const user = setup();
    mount(<PendingInvites invites={pending} onChanged={onChanged} />);
    await user.click(within(screen.getByRole("row", { name: /Citra Dewi/ })).getByRole("button", { name: "Cancel invite" }));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalled();
  });
});

describe("InviteForm", () => {
  const props = { people: [dina, budi], invites: pending, onChanged };
  const fill = async (user: ReturnType<typeof userEvent.setup>, name: string, email: string) => {
    if (name) await user.type(screen.getByRole("textbox", { name: "Name" }), name);
    if (email) await user.type(screen.getByRole("textbox", { name: "Email" }), email);
  };

  it("has Member checked and Admin unchecked by default", () => {
    mount(<InviteForm {...props} />);
    expect(screen.getByRole("heading", { name: "Invite someone" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Member" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Admin" })).not.toBeChecked();
  });

  it("joins several problems with a space and sends nothing", async () => {
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await user.click(screen.getByRole("checkbox", { name: "Member" }));
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a name. Enter a valid email. Choose at least one access: Admin or Member.");
    expect(createInvite).not.toHaveBeenCalled();
  });

  it("points the invalid fields at the shared error message", async () => {
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    const alert = screen.getByRole("alert");
    for (const name of ["Name", "Email"]) {
      const field = screen.getByRole("textbox", { name });
      expect(field).toHaveAttribute("aria-invalid", "true");
      expect(field).toHaveAttribute("aria-describedby", alert.id);
    }
    expect(alert.id).not.toBe("");
  });

  it("matches a no-account name loosely: trimmed and in another letter case", async () => {
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await fill(user, "  bUDI santoso ", "new@example.com");
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Budi Santoso is already in this team without an account. Use Link email on their row instead.");
    expect(createInvite).not.toHaveBeenCalled();
  });

  it("does not match a name against a person who has an account", async () => {
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await fill(user, "dina test", "dina2@example.com");
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    expect(createInvite).toHaveBeenCalled();
  });

  it("refuses an email that already has an invite, ignoring case and spaces", async () => {
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await fill(user, "Eka", " CITRA@Example.com ");
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    expect(screen.getByRole("alert")).toHaveTextContent("This email already has an invite.");
    expect(createInvite).not.toHaveBeenCalled();
  });

  it("refuses an email that already belongs to someone in the team", async () => {
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await fill(user, "Eka", "DINA@example.com");
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    expect(screen.getByRole("alert")).toHaveTextContent("This person is already in the team.");
    expect(createInvite).not.toHaveBeenCalled();
  });

  it("creates an invite with trimmed values, toasts, clears the form and reloads", async () => {
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await fill(user, "  Eka Putra ", " eka@example.com ");
    await user.click(screen.getByRole("checkbox", { name: "Admin" }));
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    await waitFor(() => expect(createInvite).toHaveBeenCalledTimes(1));
    expect(createInvite).toHaveBeenCalledWith({}, "t1", { name: "Eka Putra", email: "eka@example.com", isAdmin: true, isMember: true });
    expect(await screen.findByText("Invite created for Eka Putra. Copy its link and send it to them.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("");
    expect(onChanged).toHaveBeenCalled();
  });

  it("keeps what was typed and shows the message when the request fails", async () => {
    vi.mocked(createInvite).mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    mount(<InviteForm {...props} />);
    await fill(user, "Eka Putra", "eka@example.com");
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Email" })).toHaveValue("eka@example.com");
    await user.click(screen.getByRole("button", { name: "Create invite" }));
    expect(createInvite).toHaveBeenCalledTimes(2);
  });

  it("asks before leaving with a half-filled form", async () => {
    const user = userEvent.setup();
    const router = mount(<InviteForm {...props} />);
    await user.type(screen.getByRole("textbox", { name: "Name" }), "x");
    void router.navigate("/other");
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
  });
});
