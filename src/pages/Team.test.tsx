import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({ supabase: {} }));
vi.mock("../lib/people", async (orig) => ({
  ...(await orig<typeof import("../lib/people")>()),
  listPeople: vi.fn(),
  listInvites: vi.fn(),
  renameTeam: vi.fn(),
  setAccess: vi.fn(),
  removeMember: vi.fn(),
  createLinkInvite: vi.fn(),
}));
vi.mock("../lib/planning", () => ({ workCounts: vi.fn(), listProjects: vi.fn() }));

import { UserError } from "../lib/errors";
import { STALE, createLinkInvite, listInvites, listPeople, removeMember, renameTeam, setAccess, type Person } from "../lib/people";
import { listProjects, workCounts } from "../lib/planning";
import { TeamContext, type TeamValue } from "../team/TeamContext";
import { ConfirmProvider } from "../ui/ConfirmDialog";
import { ToastProvider } from "../ui/Toast";
import { UnsavedProvider } from "../ui/unsaved";
import { Team } from "./Team";

const reload = vi.fn();
const PROFILE = { id: "u1", displayName: "Dina Test", email: "dina@example.com" };

const dina: Person = { memberId: "m1", name: "Dina Test", email: "dina@example.com", isAdmin: true, isMember: true, isYou: true };
const eka: Person = { memberId: "m2", name: "Eka Putra", email: "eka@example.com", isAdmin: false, isMember: true, isYou: false };
const budi: Person = { memberId: "m3", name: "Budi Santoso", email: null, isAdmin: false, isMember: true, isYou: false };

function value(isAdmin: boolean): TeamValue {
  return { team: { id: "t1", name: "Billing QA", people: 3, isAdmin, isMember: true, memberId: "m1" }, profile: PROFILE, reload };
}

function mount(isAdmin = true) {
  const router = createMemoryRouter(
    [{
      element: <ConfirmProvider><ToastProvider><UnsavedProvider><Outlet /></UnsavedProvider></ToastProvider></ConfirmProvider>,
      children: [
        { path: "/t/:teamId/team", element: <TeamContext.Provider value={value(isAdmin)}><Team /></TeamContext.Provider> },
        { path: "/t/:teamId", element: <p>dashboard page</p> },
      ],
    }],
    { initialEntries: ["/t/t1/team"] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

// The People table comes first on the page; the invitations table below may repeat a name.
const row = (name: string) => screen.getAllByRole("row", { name: new RegExp(name) })[0];

beforeEach(() => {
  vi.mocked(listPeople).mockReset().mockResolvedValue([dina, eka, budi]);
  vi.mocked(listInvites).mockReset().mockResolvedValue([]);
  vi.mocked(workCounts).mockReset().mockResolvedValue([
    { ownerId: "m2", sprintId: "s1", projectId: null, track: "qa", total: 3, notDone: 1 },
    { ownerId: "m2", sprintId: "s2", projectId: null, track: "qa", total: 2, notDone: 0 },
  ]);
  vi.mocked(listProjects).mockReset().mockResolvedValue([]);
  vi.mocked(renameTeam).mockReset().mockResolvedValue(undefined);
  vi.mocked(setAccess).mockReset().mockResolvedValue(undefined);
  vi.mocked(removeMember).mockReset().mockResolvedValue(undefined);
  vi.mocked(createLinkInvite).mockReset().mockResolvedValue("CODE");
  reload.mockReset().mockResolvedValue(undefined);
});

describe("Team page", () => {
  it("shows the admin view with the name form, people, counts and actions", async () => {
    mount();
    expect(await screen.findByText("Eka Putra")).toBeInTheDocument();
    expect(screen.getByText(/You are an admin and member\./)).toBeInTheDocument();
    expect(screen.queryByText(/Only admins can change this page/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Name", { selector: "#team-name" })).toHaveValue("Billing QA");
    expect(within(row("Eka Putra")).getAllByRole("cell")[3]).toHaveTextContent("5");
    expect(within(row("Dina Test")).getByText("You")).toBeInTheDocument();
    expect(within(row("Dina Test")).queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
    expect(within(row("Budi Santoso")).getByText("No account yet")).toBeInTheDocument();
    expect(within(row("Budi Santoso")).getByRole("button", { name: "Link an email to Budi Santoso" })).toBeInTheDocument();
    expect(screen.getByText(/People imported from the spreadsheet have no account yet/)).toBeInTheDocument();
  });

  it("shows a non-admin the page read only, and does not load invites", async () => {
    mount(false);
    expect(await screen.findByText("Eka Putra")).toBeInTheDocument();
    expect(screen.getByText(/You are a member\. Only admins can change this page\./)).toBeInTheDocument();
    expect(screen.queryByLabelText("Name")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit access/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/imported from the spreadsheet/)).not.toBeInTheDocument();
    expect(listInvites).not.toHaveBeenCalled();
  });

  it("shows a load error with a retry", async () => {
    vi.mocked(listPeople).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    mount();
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Eka Putra")).toBeInTheDocument();
  });

  it("shows the invited state for a person with a Link email invite and hides Link email", async () => {
    vi.mocked(listInvites).mockResolvedValue([
      { email: "budi@example.com", name: "Budi Santoso", code: "C", memberId: "m3", isAdmin: false, isMember: true },
    ]);
    mount();
    await screen.findAllByText("Budi Santoso");
    expect(within(row("Budi Santoso")).getByText(/budi@example.com/)).toHaveTextContent("(invited, has not joined yet)");
    expect(within(row("Budi Santoso")).queryByRole("button", { name: /Link an email/ })).not.toBeInTheDocument();
  });

  it("renames the team, trims, confirms and reloads the team", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.clear(screen.getByLabelText("Name", { selector: "#team-name" }));
    await user.type(screen.getByLabelText("Name", { selector: "#team-name" }), "  Payments QA ");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(renameTeam).toHaveBeenCalledWith({}, "t1", "Payments QA");
    expect(screen.getByText("Team name saved.")).toBeInTheDocument();
  });

  it("refuses a blank team name without a request", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.clear(screen.getByLabelText("Name", { selector: "#team-name" }));
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(screen.getByText("Enter a team name.")).toBeInTheDocument();
    expect(renameTeam).not.toHaveBeenCalled();
  });

  it("reloads the team and says so when the rename meets a stale team", async () => {
    vi.mocked(renameTeam).mockRejectedValue(new UserError(STALE));
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.clear(screen.getByLabelText("Name", { selector: "#team-name" }));
    await user.type(screen.getByLabelText("Name", { selector: "#team-name" }), "Payments QA");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(await screen.findByText("This was changed by someone else, and the page now shows the latest version. Check it and try again.")).toBeInTheDocument();
    expect(screen.queryByText("Team name saved.")).not.toBeInTheDocument();
  });

  it("asks before leaving with an unsaved team name", async () => {
    const user = userEvent.setup();
    const router = mount();
    await screen.findByText("Eka Putra");
    await user.type(screen.getByLabelText("Name", { selector: "#team-name" }), "x");
    void router.navigate("/t/t1");
    expect(await screen.findByRole("dialog", { name: "Leave without saving?" })).toBeInTheDocument();
  });

  it("refuses Edit access with nothing checked and sends nothing", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Edit access for Eka Putra" }));
    const dialog = screen.getByRole("dialog", { name: "Access for Eka Putra" });
    expect(within(dialog).getByText(/Eka Putra has 5 tasks\. Without Member access/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("checkbox", { name: "Member" }));
    await user.click(within(dialog).getByRole("button", { name: "Save access" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Choose at least one: Admin or Member. To take someone out of the team, use Remove.");
    expect(setAccess).not.toHaveBeenCalled();
  });

  it("saves access for someone else without reloading the team", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Edit access for Eka Putra" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: "Admin" }));
    await user.click(screen.getByRole("button", { name: "Save access" }));
    expect(await screen.findByText("Access saved: Eka Putra is now an admin and member.")).toBeInTheDocument();
    expect(setAccess).toHaveBeenCalledWith({}, "m2", { isAdmin: true, isMember: true });
    expect(reload).not.toHaveBeenCalled();
  });

  it("blocks taking Admin from the last admin with the exact message and no request", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Edit access for Dina Test" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: "Admin" }));
    await user.click(screen.getByRole("button", { name: "Save access" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Billing QA needs at least one admin. Give someone else Admin first.");
    expect(setAccess).not.toHaveBeenCalled();
  });

  it("lets an admin drop their own Admin when another admin exists, then reloads the team", async () => {
    vi.mocked(listPeople).mockResolvedValue([dina, { ...eka, isAdmin: true }, budi]);
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Edit access for Dina Test" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: "Admin" }));
    await user.click(screen.getByRole("button", { name: "Save access" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(setAccess).toHaveBeenCalledWith({}, "m1", { isAdmin: false, isMember: true });
    // The page refetches only through the team change, so no stale admin-only fetch runs after the save.
    expect(listInvites).toHaveBeenCalledTimes(1);
  });

  it("refetches the page when an admin drops only their own Member access", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Edit access for Dina Test" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: "Member" }));
    await user.click(screen.getByRole("button", { name: "Save access" }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(setAccess).toHaveBeenCalledWith({}, "m1", { isAdmin: true, isMember: false });
    await waitFor(() => expect(listPeople).toHaveBeenCalledTimes(2));
    expect(listInvites).toHaveBeenCalledTimes(2);
  });

  it("keeps the access dialog open and shows the error when saving fails", async () => {
    vi.mocked(setAccess).mockRejectedValue(new TypeError("Failed to fetch"));
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Edit access for Eka Putra" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: "Admin" }));
    await user.click(screen.getByRole("button", { name: "Save access" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Could not reach the server/);
    expect(screen.getByRole("dialog", { name: "Access for Eka Putra" })).toBeInTheDocument();
  });

  it.each([
    ["a stale list", new UserError("This was changed by someone else, and the page now shows the latest version. Check it and try again."), "This was changed by someone else, and the page now shows the latest version. Check it and try again."],
    ["a refused rule", { code: "23514", message: "Billing QA needs at least one admin." }, "Billing QA needs at least one admin."],
  ])("reloads the lists and keeps the access dialog open on %s", async (_n, failure, message) => {
    vi.mocked(setAccess).mockRejectedValue(failure);
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Edit access for Eka Putra" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: "Admin" }));
    await user.click(screen.getByRole("button", { name: "Save access" }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent(message);
    await waitFor(() => expect(listPeople).toHaveBeenCalledTimes(2));
  });

  it("reloads the lists and keeps the Link email dialog open on a stale list", async () => {
    vi.mocked(createLinkInvite).mockRejectedValue(new UserError("This was changed by someone else, and the page now shows the latest version. Check it and try again."));
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Link an email to Budi Santoso" }));
    await user.type(within(screen.getByRole("dialog")).getByLabelText("Email"), "budi@example.com");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create invite" }));
    expect(await within(screen.getByRole("dialog")).findByRole("alert")).toHaveTextContent("This was changed by someone else, and the page now shows the latest version. Check it and try again.");
    await waitFor(() => expect(listPeople).toHaveBeenCalledTimes(2));
  });

  it("asks before leaving with a typed Link email address, but not after saving it", async () => {
    const user = userEvent.setup();
    const router = mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Link an email to Budi Santoso" }));
    await user.type(within(screen.getByRole("dialog")).getByLabelText("Email"), "budi@example.com");
    void router.navigate("/t/t1");
    expect(await screen.findByRole("heading", { name: "Leave without saving?" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog", { name: "Leave without saving?" })).getByRole("button", { name: "Cancel" }));
    await user.click(within(screen.getByRole("dialog", { name: "Link an email to Budi Santoso" })).getByRole("button", { name: "Create invite" }));
    await screen.findByText("Invite created for Budi Santoso. Copy its link and send it to them.");
    await router.navigate("/t/t1");
    expect(await screen.findByText("dashboard page")).toBeInTheDocument();
  });

  it("asks before removing, and Cancel sends nothing", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Remove Eka Putra" }));
    const dialog = screen.getByRole("dialog", { name: "Remove Eka Putra from Billing QA?" });
    expect(dialog).toHaveTextContent("They lose access to the team. Their past tasks stay, so old sprints keep their numbers.");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(removeMember).not.toHaveBeenCalled();
  });

  it("removes a member after confirming", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Remove Eka Putra" }));
    await user.click(screen.getByRole("button", { name: "Remove member" }));
    expect(await screen.findByText("Eka Putra was removed from Billing QA.")).toBeInTheDocument();
    expect(removeMember).toHaveBeenCalledWith({}, "m2");
  });

  it("sends one request when Remove member is confirmed twice quickly", async () => {
    let release: () => void = () => {};
    vi.mocked(removeMember).mockImplementation(() => new Promise<void>((resolve) => { release = resolve; }));
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Remove Eka Putra" }));
    await user.click(screen.getByRole("button", { name: "Remove member" }));
    await user.click(screen.getByRole("button", { name: "Remove Eka Putra" }));
    // The second click is ignored while the first removal runs: no second confirmation, no second request.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(removeMember).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(listPeople).toHaveBeenCalledTimes(2));
  });

  it.each([
    ["not an email", "budi", "Enter an email address like name@company.com."],
    ["an email already invited", "Other@Example.com ", "This email already has an invite."],
    ["an email of someone in the team", " EKA@example.com", "This email already belongs to someone in the team."],
  ])("Link email refuses %s and sends nothing", async (_n, typed, message) => {
    vi.mocked(listInvites).mockResolvedValue([
      { email: "other@example.com", name: "Other", code: "C", memberId: null, isAdmin: false, isMember: true },
    ]);
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Link an email to Budi Santoso" }));
    const dialog = screen.getByRole("dialog", { name: "Link an email to Budi Santoso" });
    await user.type(within(dialog).getByLabelText("Email"), typed);
    await user.click(within(dialog).getByRole("button", { name: "Create invite" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent(message);
    expect(createLinkInvite).not.toHaveBeenCalled();
  });

  it("creates a Link email invite with the typed email lower-cased", async () => {
    const user = userEvent.setup();
    mount();
    await screen.findByText("Eka Putra");
    await user.click(screen.getByRole("button", { name: "Link an email to Budi Santoso" }));
    await user.type(within(screen.getByRole("dialog")).getByLabelText("Email"), " Budi@Example.com ");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create invite" }));
    expect(await screen.findByText("Invite created for Budi Santoso. Copy its link and send it to them.")).toBeInTheDocument();
    expect(createLinkInvite).toHaveBeenCalledWith({}, "t1", budi, "budi@example.com");
  });
});
