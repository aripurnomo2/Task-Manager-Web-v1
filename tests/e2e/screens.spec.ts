import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { monthKey, monthName, seedCapacityTeam } from "./capacity-seed";
import { seedDashboardTeam } from "./dashboard-seed";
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

test("Task pages screens", async ({ page }) => {
  test.setTimeout(180_000);
  const noErrors = watchConsole(page);
  // Dina (admin and member) makes the team; Eka has an account, Budi is a member without one.
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await anon.auth.signInWithPassword({ email, password: "password-123" });
  if (login.error) throw login.error;
  const made = await anon.rpc("create_team", { p_name: "Billing QA" });
  if (made.error) throw made.error;
  const teamId = made.data as string;
  const db = serviceClient();
  const one = async <T,>(q: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> => {
    const { data, error } = await q;
    if (error) throw error;
    return data as T;
  };
  const ekaId = await createAccount(uniqueEmail("eka"), "password-123", "Eka Putra");
  const members = await one(db.from("team_members").insert([
    { team_id: teamId, profile_id: ekaId, name: "Eka Putra", is_admin: false, is_member: true },
    { team_id: teamId, profile_id: null, name: "Budi Santoso", is_admin: false, is_member: true },
  ]).select("id, name"));
  const dina = (await one(db.from("team_members").select("id").eq("team_id", teamId).eq("is_admin", true).single<{ id: string }>())).id;
  const eka = members.find((m) => m.name === "Eka Putra")!.id;
  const budi = members.find((m) => m.name === "Budi Santoso")!.id;
  const projects = await one(db.from("projects").insert([
    { team_id: teamId, name: "Billing", tracks: ["qa"], ticket_prefixes: ["BILL"] },
    { team_id: teamId, name: "Checkout", tracks: ["qa"], ticket_prefixes: ["CHK"] },
  ]).select("id, name"));
  const all = await one(db.from("projects").select("id, name").eq("team_id", teamId));
  const project = (name: string) => [...projects, ...all].find((p) => p.name === name)!.id;
  const sprints = await one(db.from("sprints").insert([
    { team_id: teamId, track: "qa", name: "Sprint1", start_date: "2026-11-01", end_date: "2026-11-30", default_working_days: 21, is_active: false },
    { team_id: teamId, track: "qa", name: "Sprint2", start_date: "2026-12-01", end_date: "2026-12-31", default_working_days: 23, is_active: true },
    { team_id: teamId, track: "qa", name: "Sprint3", start_date: "2027-01-01", end_date: "2027-01-29", default_working_days: 21, is_active: false },
    { team_id: teamId, track: "automation", name: "AutoSprint1", start_date: "2026-11-30", end_date: "2026-12-11", default_working_days: 10, is_active: true },
  ]).select("id, name"));
  const sprint = (name: string) => sprints.find((s) => s.name === name)!.id;
  const tickets = await one(db.from("tickets").insert([
    { team_id: teamId, code: "BILL-2145", title: "Invoice rounding on partial refunds", url: "https://example.atlassian.net/browse/BILL-2145" },
    { team_id: teamId, code: "BILL-2146", title: "Refund email shows the wrong currency" },
    { team_id: teamId, code: "CHK-310", title: "Coupon field keeps the old discount" },
    { team_id: teamId, code: "AUTO-100", title: "Login regression suite" },
    { team_id: teamId, code: "AUTO-101", title: "Payment API smoke tests" },
  ]).select("id, code"));
  const ticket = (code: string) => tickets.find((t) => t.code === code)!.id;
  const qa = (o: Record<string, unknown>) => ({ team_id: teamId, track: "qa", sprint_id: sprint("Sprint2"), priority: "Medium", ...o });
  const auto = (o: Record<string, unknown>) => ({ team_id: teamId, track: "automation", sprint_id: sprint("AutoSprint1"), project_id: project("Automation Test"), priority: "Medium", ...o });
  await one(db.from("work_entries").insert([
    qa({ owner_id: dina, ticket_id: ticket("CHK-310"), project_id: project("Checkout"), environment: "Dev", status: "Done", priority: "Low", start_date: "2026-12-01", end_date: "2026-12-02", est_hours: 2, actual_hours: 2.5 }),
    qa({ owner_id: eka, ticket_id: ticket("CHK-310"), project_id: project("Checkout"), environment: "Prod", status: "Done", start_date: "2026-12-03", end_date: "2026-12-03", est_hours: 1, actual_hours: 1 }),
    qa({ owner_id: budi, environment: null, status: null }),
    qa({ owner_id: dina, project_id: project("OffDay"), status: "Done", start_date: "2026-12-10", end_date: "2026-12-10", est_hours: 0, actual_hours: 0 }),
    qa({ owner_id: dina, ticket_id: ticket("BILL-2146"), project_id: project("Billing"), environment: "Created", status: "Blocked", priority: "High", start_date: "2026-12-03", est_hours: 3, notes: "Waiting for the currency settings from the payments team." }),
    qa({ owner_id: eka, ticket_id: ticket("BILL-2145"), project_id: project("Billing"), environment: "Prod", status: "To Do", start_date: "2026-12-08", end_date: "2026-12-09", est_hours: 2 }),
    qa({
      owner_id: dina, ticket_id: ticket("BILL-2145"), project_id: project("Billing"), environment: "Dev", status: "In Progress", priority: "High",
      start_date: "2026-12-02", end_date: "2026-12-04", est_hours: 4, actual_hours: 2,
      links: ["https://docs.google.com/spreadsheets/d/1abc/edit"], notes: "Retest after https://github.com/example/billing/pull/41 is merged.",
    }),
    qa({ owner_id: dina, sprint_id: sprint("Sprint1"), ticket_id: ticket("BILL-2145"), project_id: project("Billing"), environment: "Dev", status: "Done", est_hours: 3, actual_hours: 3, start_date: "2026-11-10" }),
    qa({ owner_id: eka, sprint_id: sprint("Sprint1"), ticket_id: ticket("BILL-2146"), project_id: project("Billing"), environment: "Dev", status: "In Progress", est_hours: 2, start_date: "2026-11-20" }),
    auto({ owner_id: eka, ticket_id: ticket("AUTO-101"), environment: "Dev", status: "Pending" }),
    auto({ owner_id: dina, ticket_id: ticket("AUTO-100"), environment: "Prod", status: "To Do", start_date: "2026-12-09", end_date: "2026-12-10", est_hours: 3 }),
    auto({ owner_id: eka, ticket_id: ticket("AUTO-101"), environment: "Dev", status: "To Do", start_date: "2026-12-08", end_date: "2026-12-10", est_hours: 4 }),
    auto({ owner_id: dina, ticket_id: ticket("AUTO-100"), environment: "Dev", status: "In Progress", start_date: "2026-12-01", end_date: "2026-12-03", est_hours: 6, actual_hours: 4 }),
  ], { defaultToNull: false }).select("id"));
  await one(db.from("sprints").update({ closed_at: "2026-12-01T09:00:00Z" }).eq("id", sprint("Sprint1")).select("id"));

  await signInUi(page, email, "password-123");
  await page.waitForURL(/\/t\//);
  await page.goto(`/t/${teamId}/qa`);
  const line = page.locator(".result-line [role=status]");
  await expect(line).toHaveText("7 tasks in 5 tickets");
  await shoot(page, "tasks-qa");

  await page.getByRole("button", { name: /^More filters/ }).click();
  await page.getByLabel("Environment").selectOption("Dev");
  await page.getByRole("searchbox", { name: "Search" }).fill("billing");
  await expect(line).toHaveText("1 task in 1 ticket, all by you, filtered from 7");
  await shoot(page, "tasks-qa-filters");
  await page.locator(".result-line").getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: /^More filters/ }).click();
  await expect(line).toHaveText("7 tasks in 5 tickets");

  await page.getByLabel("Status of BILL-2145 Dev").selectOption("Done");
  await page.getByLabel("Actual hours for BILL-2146 Created").fill("1.5");
  await expect(page.getByText("2 unsaved changes")).toBeVisible();
  await shoot(page, "tasks-qa-unsaved");
  await page.getByRole("button", { name: "Discard all" }).click();
  await page.getByText("Changes discarded.").waitFor({ state: "hidden" });

  await page.getByRole("button", { name: "Add new task" }).click();
  const form = page.getByRole("dialog", { name: "New task" });
  await expect(form.getByLabel("Ticket", { exact: true })).toBeFocused();
  await shoot(page, "task-form-new");
  await form.getByRole("button", { name: "Add task" }).click();
  await form.getByRole("alert").waitFor();
  await shoot(page, "task-form-error");
  await form.getByLabel("Project").selectOption({ label: "OffDay" });
  await expect(form.getByText("Off day: no ticket and 0 hours. Set the dates of the days off.")).toBeVisible();
  await shoot(page, "task-form-offday");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toBeHidden();

  // Copy as Prod task with an unsaved edit asks first.
  await page.getByRole("button", { name: "Edit BILL-2145 Dev" }).click();
  const editForm = page.getByRole("dialog", { name: "Edit BILL-2145 Dev" });
  await editForm.getByLabel("Title", { exact: true }).fill("Invoice rounding, typed but not saved");
  await editForm.getByRole("button", { name: "Copy as Prod task" }).click();
  const discard = page.getByRole("dialog", { name: "Discard unsaved changes?" });
  await expect(discard.getByRole("button", { name: "Discard and copy" })).toBeVisible();
  await shoot(page, "task-form-copy-confirm");
  await discard.getByRole("button", { name: "Cancel" }).click();
  await editForm.getByRole("button", { name: "Cancel" }).click();
  await expect(editForm).toBeHidden();

  // Budi leaves the team; a filter on him stays named after the sprint changes.
  await one(db.from("team_members").update({ active: false }).eq("id", budi).select("id"));
  await page.reload();
  await page.getByLabel("Member").selectOption({ label: "Budi Santoso" });
  await expect(line).toHaveText("1 task in 1 ticket, all by Budi Santoso, filtered from 7");
  await page.getByLabel("Sprint", { exact: true }).selectOption({ label: "Sprint1 (1 Nov to 30 Nov)" });
  await expect(page.getByRole("heading", { name: "No tasks match these filters" })).toBeVisible();
  await expect(page.getByLabel("Member").locator("option:checked")).toHaveText("Budi Santoso");
  await shoot(page, "tasks-qa-kept-filter");
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await page.getByLabel("Sprint", { exact: true }).selectOption({ label: "Sprint2 (1 Dec to 31 Dec)" });
  await expect(line).toHaveText("7 tasks in 5 tickets");

  await page.getByLabel("Sprint", { exact: true }).selectOption({ label: "Sprint1 (1 Nov to 30 Nov)" });
  await expect(page.getByRole("note")).toContainText("Sprint1 is closed.");
  await expect(line).toHaveText("2 tasks in 2 tickets");
  await shoot(page, "tasks-qa-closed");

  await page.getByLabel("Sprint", { exact: true }).selectOption({ label: "Sprint3 (1 Jan to 29 Jan)" });
  await expect(page.getByRole("heading", { name: "No QA tasks in Sprint3 yet" })).toBeVisible();
  await shoot(page, "tasks-qa-empty");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /Automation/ }).click();
  await expect(page.getByRole("heading", { name: /^Week of 7 Dec to 11 Dec/ })).toBeVisible();
  await shoot(page, "tasks-automation-weeks");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /My work/ }).click();
  await expect(page.getByRole("heading", { name: "You have no QA tasks in Sprint3" })).toBeVisible();
  await shoot(page, "my-work-empty");
  await page.getByLabel("Sprint", { exact: true }).selectOption({ label: "Sprint2 (1 Dec to 31 Dec)" });
  await expect(page.getByRole("radio", { name: "QA tasks (4)" })).toBeChecked();
  await expect(page.getByRole("heading", { level: 2, name: "Blocked 1" })).toBeVisible();
  await shoot(page, "my-work");

  // BILL-2145 has tasks by Dina and Eka in Sprint2 and one in the closed Sprint1.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /QA tasks/ }).click();
  await page.getByRole("link", { name: "BILL-2145", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "BILL-2145 Invoice rounding on partial refunds" })).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(4);
  await shoot(page, "ticket");
  await page.getByRole("button", { name: "Add new task" }).click();
  const fromTicket = page.getByRole("dialog", { name: "New task from BILL-2145" });
  await expect(fromTicket.getByText("Known ticket with 3 tasks.", { exact: true })).toBeVisible();
  await shoot(page, "task-form-from-ticket");
  await fromTicket.getByRole("button", { name: "Cancel" }).click();
  await expect(fromTicket).toBeHidden();

  await page.goto(`/t/${teamId}/ticket/NOPE-1`);
  await expect(page.getByRole("heading", { name: "Ticket NOPE-1 is not in this team" })).toBeVisible();
  await shoot(page, "ticket-not-found");
  noErrors();
});

test("Dashboard screens", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedDashboardTeam({ sprints: true, tasks: true });
  await signInUi(page, s.dinaEmail, "password-123");
  await page.waitForURL(new RegExp(`/t/${s.teamId}$`));
  await expect(page.getByText(/no actual hours yet/)).toBeVisible();
  await expect(page.getByRole("region", { name: "QA tasks in Sprint1" }).getByText("Sprint ended")).toBeVisible();
  await shoot(page, "dashboard");

  await page.getByRole("link", { name: "BILL-2146", exact: true }).click();
  await expect(page.getByRole("button", { name: "Back to Dashboard" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "BILL-2146 Refund email shows the wrong currency" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "History" })).toBeVisible();
  await shoot(page, "dashboard-ticket");
  noErrors();
});

test("Dashboard screens without tasks and without sprints", async ({ page, browser, baseURL }) => {
  const noErrors = watchConsole(page);
  const empty = await seedDashboardTeam({ sprints: true, tasks: false });
  await signInUi(page, empty.dinaEmail, "password-123");
  await page.waitForURL(new RegExp(`/t/${empty.teamId}$`));
  await expect(page.getByRole("heading", { name: "Nothing blocked or pending" })).toBeVisible();
  await expect(page.getByRole("region", { name: "QA tasks in Sprint1" }).getByText("No tasks yet")).toBeVisible();
  await shoot(page, "dashboard-empty");
  noErrors();

  const none = await seedDashboardTeam({ sprints: false, tasks: false });
  const context = await browser.newContext({ baseURL });
  const fresh = await context.newPage();
  const freshErrors = watchConsole(fresh);
  await signInUi(fresh, none.dinaEmail, "password-123");
  await fresh.waitForURL(new RegExp(`/t/${none.teamId}$`));
  await expect(fresh.getByRole("heading", { name: "This team has no sprint yet" })).toBeVisible();
  await shoot(fresh, "dashboard-no-sprint");
  freshErrors();
  await context.close();
});

test("Capacity screens", async ({ page }) => {
  test.setTimeout(120_000);
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "both" });
  await signInUi(page, s.dinaEmail, "password-123");
  await page.waitForURL(new RegExp(`/t/${s.teamId}$`));
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Capacity" }).click();
  await expect(page.getByText("No capacity yet: Fajar Test. Their tasks are not in the Team row.")).toBeVisible();
  await shoot(page, "capacity");

  await page.getByRole("button", { name: "Edit my capacity" }).click();
  await page.getByRole("spinbutton", { name: "Leave days" }).fill("30");
  await page.getByRole("button", { name: "Save capacity" }).click();
  await expect(page.getByRole("alert")).toHaveText("Leave days cannot be more than working days.");
  await shoot(page, "capacity-editing");

  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("dialog", { name: "Discard unsaved changes?" }).getByRole("button", { name: "Discard changes" }).click();
  await page.getByRole("combobox", { name: "Month" }).selectOption(monthKey(-1));
  await expect(page.getByText(`Every sprint in ${monthName(-1)} is closed, so capacity is read only.`)).toBeVisible();
  await expect(page.getByRole("row", { name: /^Dina Test/ })).toBeVisible();
  await shoot(page, "capacity-closed");
  noErrors();
});

test("Capacity screen for a month without capacity", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "none" });
  await signInUi(page, s.ekaEmail, "password-123");
  await page.waitForURL(new RegExp(`/t/${s.teamId}$`));
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Capacity" }).click();
  await expect(page.getByRole("heading", { level: 2, name: `Capacity for ${monthName(0)} was not recorded` })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add my capacity" })).toBeVisible();
  await shoot(page, "capacity-empty");
  noErrors();
});

test("Export screens", async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "both" });
  await signInUi(page, s.dinaEmail, "password-123");
  await page.waitForURL(new RegExp(`/t/${s.teamId}$`));
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Export" }).click();
  await expect(page.getByText("4 tasks from 2 sprints, 3 people.")).toBeVisible();
  await shoot(page, "export-tasks");

  await page.getByRole("button", { name: "People Everyone" }).click();
  await expect(page.getByRole("checkbox", { name: "Dina Test (you)" })).toBeVisible();
  await shoot(page, "export-open");

  await page.getByRole("button", { name: "Clear" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Download CSV" }).click();
  await expect(page.getByRole("alert")).toHaveText("Choose at least one person.");
  await shoot(page, "export-error");

  await page.getByRole("button", { name: "People None selected" }).click();
  await page.getByRole("button", { name: "Select all" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("radio", { name: "Capacity" }).check();
  await expect(page.getByText("2 capacity rows from 1 month.")).toBeVisible();
  await shoot(page, "export-capacity");
  noErrors();

  const none = await seedDashboardTeam({ sprints: false, tasks: false });
  const context = await browser.newContext({ baseURL });
  const fresh = await context.newPage();
  await signInUi(fresh, none.dinaEmail, "password-123");
  await fresh.waitForURL(new RegExp(`/t/${none.teamId}$`));
  await fresh.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Export" }).click();
  await expect(fresh.getByRole("heading", { name: "This team has no sprint yet" })).toBeVisible();
  await shoot(fresh, "export-no-sprint");
  await context.close();
});
