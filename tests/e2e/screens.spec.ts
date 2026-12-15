import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createAccount, serviceClient, shoot, signInUi, uniqueEmail, watchConsole } from "./support";

test("Sign in screens", async ({ page }) => {
  const noErrors = watchConsole(page);
  await page.goto("/sign-in");
  await shoot(page, "sign-in-empty");

  await page.getByLabel("Work email").fill("nobody@example.com");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Email or password is not right.").waitFor();
  await shoot(page, "sign-in-error");

  await page.goto("/sign-in?invite=ZZZZZZZZZZZZ");
  await page.getByText("already used or cancelled").waitFor();
  await shoot(page, "sign-in-invite-gone");
  noErrors();
});

test("Sign in with a live invite and Create an account screens", async ({ page }) => {
  const invitee = uniqueEmail("dina");
  const ownerEmail = uniqueEmail("owner");
  await createAccount(ownerEmail, "password-123", "Owner One");
  const owner = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await owner.auth.signInWithPassword({ email: ownerEmail, password: "password-123" });
  if (login.error) throw login.error;
  const team = await owner.rpc("create_team", { p_name: "Billing QA" });
  if (team.error) throw team.error;
  const invite = await owner.rpc("create_invite", { p_team: team.data, p_name: "Dina", p_email: invitee });
  if (invite.error) throw invite.error;

  const noErrors = watchConsole(page);
  await page.goto(`/join/${invite.data}`);
  await page.getByText("You are invited to join").waitFor();
  await shoot(page, "sign-in-invite");

  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Work email").waitFor();
  await shoot(page, "create-account-invite");

  await page.goto("/create-account");
  await shoot(page, "create-account-empty");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("alert").filter({ hasText: "Enter your name" }).waitFor();
  await shoot(page, "create-account-error");

  await page.getByLabel("Name").fill("Dina Test");
  await page.getByLabel("Work email").fill("dina@example.com");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("alert").filter({ hasText: "at least 8" }).waitFor();
  await shoot(page, "create-account-filled-error");
  noErrors();
});

test("Choose a team screens", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await signInUi(page, email, "password-123");
  await page.getByRole("heading", { name: "Choose a team" }).waitFor();
  await shoot(page, "teams-empty");

  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByText("Enter a team name.").waitFor();
  await shoot(page, "teams-create-error");

  // Two teams and a live invitation for this email.
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const ownerEmail = uniqueEmail("owner");
  await createAccount(ownerEmail, "password-123", "Owner One");
  const login = await db.auth.signInWithPassword({ email: ownerEmail, password: "password-123" });
  if (login.error) throw login.error;
  const mk = async (name: string) => {
    const r = await db.rpc("create_team", { p_name: name });
    if (r.error) throw r.error;
    return r.data as string;
  };
  const invited = await mk("Payments QA");
  const invite = await db.rpc("create_invite", { p_team: invited, p_name: "Dina", p_email: email });
  if (invite.error) throw invite.error;
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.waitForURL(/\/t\//);
  await page.goto("/teams");
  await page.getByLabel("Team name").fill("Portament QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.waitForURL(/\/t\//);
  await page.goto(`/teams?invite=${invite.data}`);
  await page.getByText("Invited as member").waitFor();
  await shoot(page, "teams-two-and-invite");

  // An invitation for another email.
  const stranger = await mk("Search QA");
  const other = await db.rpc("create_invite", { p_team: stranger, p_name: "Eka", p_email: uniqueEmail("eka") });
  if (other.error) throw other.error;
  await page.goto(`/teams?invite=${other.data}`);
  await page.getByText(/Sign out and use that email to join/).waitFor();
  await shoot(page, "teams-wrong-email");

  await page.getByLabel("Invite link or code").fill("ZZZZZZZZZZZZ");
  await page.getByRole("button", { name: "Find invitation" }).click();
  await page.getByText("already used or cancelled").waitFor();
  await shoot(page, "teams-join-error");
  noErrors();
});

test("Team shell screens", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  await shoot(page, "shell-dashboard");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("complementary", { name: "Team and navigation" }).waitFor();
  // The slide class goes away once the 0.2 s slide has run.
  await expect(page.locator("#sidebar")).not.toHaveClass(/slide/);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.screenshot({ path: `test-results/screens/shell-drawer-390-${colorScheme}.png` });
  }
  noErrors();
});

test("Settings screens", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
  await shoot(page, "settings-filled");

  await page.getByLabel("Name").fill("");
  await page.getByRole("button", { name: "Save settings" }).click();
  await page.getByText("Enter your name. It shows on your tasks.").waitFor();
  await shoot(page, "settings-name-error");

  await page.getByLabel("Name").fill("Dina Test");
  await page.getByLabel("Current password").fill("password-123");
  await page.getByLabel("New password").fill("short");
  await page.getByRole("button", { name: "Change password" }).click();
  await page.getByRole("alert").filter({ hasText: "at least 8" }).waitFor();
  await shoot(page, "settings-password-error");
  noErrors();
});

test("Team screens", async ({ page }) => {
  test.setTimeout(120_000);
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  const teamId = page.url().split("/t/")[1];

  // A member with an account, a member without one, and one who is invited but has not joined.
  const ekaEmail = uniqueEmail("eka");
  const ekaId = await createAccount(ekaEmail, "password-123", "Eka Putra");
  const db = serviceClient();
  const seeded = await db.from("team_members").insert([
    { team_id: teamId, profile_id: ekaId, name: "Eka Putra", is_admin: false, is_member: true },
    { team_id: teamId, profile_id: null, name: "Budi Santoso", is_admin: false, is_member: true },
    { team_id: teamId, profile_id: null, name: "Citra Dewi", is_admin: false, is_member: true },
  ]);
  if (seeded.error) throw seeded.error;

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Team" }).click();
  await page.getByRole("heading", { level: 1, name: "Team" }).waitFor();
  const citra = page.getByRole("row", { name: /Citra Dewi/ });
  await citra.getByRole("button", { name: "Link an email to Citra Dewi" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Email" }).fill(uniqueEmail("citra"));
  await page.getByRole("dialog").getByRole("button", { name: "Create invite" }).click();
  await page.getByText("Invite created for Citra Dewi.").waitFor();
  await page.getByText("Invite created for Citra Dewi.").waitFor({ state: "hidden" });
  await shoot(page, "team-admin");

  await page.getByRole("button", { name: "Edit access for Dina Test" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Admin" }).uncheck();
  await page.getByRole("button", { name: "Save access" }).click();
  await page.getByRole("alert").filter({ hasText: "needs at least one admin" }).waitFor();
  await shoot(page, "team-access-dialog-error");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.getByRole("row", { name: /Budi Santoso/ }).getByRole("button", { name: "Link an email to Budi Santoso" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Email" }).fill("budi");
  await page.getByRole("dialog").getByRole("button", { name: "Create invite" }).click();
  await page.getByRole("alert").filter({ hasText: "Enter an email address" }).waitFor();
  await shoot(page, "team-link-dialog");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  // Pending invitations come from the Link email invite above and one plain invite.
  await page.locator("#invite-name").fill("Fajar Nugroho");
  await page.locator("#invite-email").fill(uniqueEmail("fajar"));
  await page.getByRole("button", { name: "Create invite" }).click();
  await page.getByText("Invite created for Fajar Nugroho.").waitFor();
  await page.getByText("Invite created for Fajar Nugroho.").waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Pending invitations" }).scrollIntoViewIfNeeded();
  await shoot(page, "team-invites");

  await page.locator("#invite-name").fill("budi santoso");
  await page.locator("#invite-email").fill("not-an-email");
  await page.getByRole("checkbox", { name: "Member" }).uncheck();
  await page.getByRole("button", { name: "Create invite" }).click();
  await page.getByRole("alert").filter({ hasText: "Enter a valid email." }).waitFor();
  await shoot(page, "team-invite-error");

  await page.locator("#invite-name").fill("");
  await page.locator("#invite-email").fill("");
  await page.getByRole("checkbox", { name: "Member" }).check();
  await page.locator("#project-name").fill("Checkout");
  await page.getByRole("button", { name: "Add project" }).click();
  await page.getByText("Project added: Checkout.").waitFor();
  await page.getByText("Project added: Checkout.").waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Projects" }).scrollIntoViewIfNeeded();
  await shoot(page, "team-projects");

  noErrors();
});

test("Team screen for a member", async ({ page }) => {
  const noErrors = watchConsole(page);
  const owner = uniqueEmail("dina");
  const ownerId = await createAccount(owner, "password-123", "Dina Test");
  const db = serviceClient();
  const team = await db.from("teams").insert({ name: "Billing QA", created_by: ownerId }).select("id").single();
  if (team.error) throw team.error;
  const ekaEmail = uniqueEmail("eka");
  const ekaId = await createAccount(ekaEmail, "password-123", "Eka Putra");
  const seeded = await db.from("team_members").insert([
    { team_id: team.data.id, profile_id: ownerId, name: "Dina Test", is_admin: true, is_member: true },
    { team_id: team.data.id, profile_id: ekaId, name: "Eka Putra", is_admin: false, is_member: true },
    { team_id: team.data.id, profile_id: null, name: "Budi Santoso", is_admin: false, is_member: true },
  ]);
  if (seeded.error) throw seeded.error;
  await signInUi(page, ekaEmail, "password-123");
  await page.waitForURL(/\/t\/|\/teams/);
  await page.goto(`/t/${team.data.id}/team`);
  await page.getByRole("heading", { level: 1, name: "Team" }).waitFor();
  await page.getByText("Budi Santoso").waitFor();
  await shoot(page, "team-member");
  noErrors();
});

test("Sprints screens", async ({ page }) => {
  test.setTimeout(120_000);
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  const teamId = page.url().split("/t/")[1];
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("link", { name: "Sprints" }).click();
  await page.getByText("No QA task sprints yet.").waitFor();
  await shoot(page, "sprints-empty");

  const db = serviceClient();
  const member = await db.from("team_members").select("id").eq("team_id", teamId).single();
  if (member.error) throw member.error;
  const sprints = await db.from("sprints").insert([
    { team_id: teamId, track: "qa", name: "Sprint1", start_date: "2026-10-01", end_date: "2026-10-31", default_working_days: 22, is_active: false, closed_at: "2026-11-02T09:00:00Z" },
    { team_id: teamId, track: "qa", name: "Sprint2", start_date: "2026-11-01", end_date: "2026-11-30", default_working_days: 21, is_active: true, closed_at: null },
    { team_id: teamId, track: "qa", name: "Sprint3", start_date: "2026-12-01", end_date: "2026-12-31", default_working_days: 22, is_active: false, closed_at: null },
    { team_id: teamId, track: "automation", name: "Sprint1", start_date: "2026-11-30", end_date: "2026-12-11", default_working_days: 10, is_active: true, closed_at: null },
  ]).select("id, name, track");
  if (sprints.error) throw sprints.error;
  const idOf = (name: string, track: string) => sprints.data.find((s) => s.name === name && s.track === track)!.id;
  const tasks = await db.from("work_entries").insert([
    { team_id: teamId, sprint_id: idOf("Sprint2", "qa"), owner_id: member.data.id, track: "qa", status: "In Progress" },
    { team_id: teamId, sprint_id: idOf("Sprint2", "qa"), owner_id: member.data.id, track: "qa", status: "Done" },
    { team_id: teamId, sprint_id: idOf("Sprint1", "qa"), owner_id: member.data.id, track: "qa", status: "Done" },
  ]);
  if (tasks.error) throw tasks.error;
  await page.reload();
  await page.getByRole("row", { name: /Sprint3/ }).waitFor();
  await shoot(page, "sprints-filled");

  const qa = page.locator("section", { has: page.getByRole("heading", { name: "QA task sprints" }) });
  await qa.getByLabel("Number").fill("13");
  await qa.getByRole("button", { name: "Save length" }).click();
  await qa.getByRole("alert").waitFor();
  await shoot(page, "sprints-length-error");
  await qa.getByLabel("Number").fill("1");
  await qa.getByRole("button", { name: "Save length" }).click();
  await page.getByText("QA task sprint length saved: 1 month.").waitFor();

  await page.getByRole("button", { name: "New QA task sprint" }).click();
  const dialog = page.getByRole("dialog", { name: "New QA task sprint" });
  await dialog.getByLabel("Name").waitFor();
  await shoot(page, "sprint-dialog-new");
  await dialog.getByLabel("Name").fill("Sprint2");
  await dialog.getByLabel("End date").fill("2020-01-01");
  await dialog.getByRole("button", { name: "Create sprint" }).click();
  await dialog.getByRole("alert").waitFor();
  await shoot(page, "sprint-dialog-error");

  noErrors();
});

test("Sprints screen for a member", async ({ page }) => {
  const noErrors = watchConsole(page);
  const owner = uniqueEmail("dina");
  const ownerId = await createAccount(owner, "password-123", "Dina Test");
  const db = serviceClient();
  const team = await db.from("teams").insert({ name: "Billing QA", created_by: ownerId }).select("id").single();
  if (team.error) throw team.error;
  const ekaEmail = uniqueEmail("eka");
  const ekaId = await createAccount(ekaEmail, "password-123", "Eka Putra");
  const seeded = await db.from("team_members").insert([
    { team_id: team.data.id, profile_id: ownerId, name: "Dina Test", is_admin: true, is_member: true },
    { team_id: team.data.id, profile_id: ekaId, name: "Eka Putra", is_admin: false, is_member: true },
  ]);
  if (seeded.error) throw seeded.error;
  await signInUi(page, ekaEmail, "password-123");
  await page.waitForURL(/\/t\/|\/teams/);
  await page.goto(`/t/${team.data.id}/sprints`);
  await page.getByText("Only team admins manage sprints").waitFor();
  await shoot(page, "sprints-member");
  noErrors();
});
