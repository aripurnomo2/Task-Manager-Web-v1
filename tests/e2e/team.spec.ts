import { expect, test, type Page } from "@playwright/test";
import { createAccount, serviceClient, signInUi, uniqueEmail, watchConsole } from "./support";

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** Signs in a new admin, creates "Billing QA" and opens its Team page. Returns the team id. */
async function openTeam(page: Page, email: string): Promise<string> {
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  const teamId = page.url().split("/t/")[1];
  await nav(page).getByRole("link", { name: "Team" }).click();
  await page.getByRole("heading", { level: 1, name: "Team" }).waitFor();
  return teamId;
}

/** A second account that is already a member of the team (service role seeding). */
async function addMember(teamId: string, name: string, email: string, isAdmin = false): Promise<string> {
  const id = await createAccount(email, "password-123", name);
  const { error } = await serviceClient().from("team_members").insert({ team_id: teamId, profile_id: id, name, is_admin: isAdmin, is_member: true });
  if (error) throw error;
  return id;
}

test("an admin renames the team and the sidebar follows", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openTeam(page, email);

  await page.locator("#team-name").fill("Payments QA");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Team name saved.")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Team and navigation" })).toContainText("Payments QA");
  await expect(page.getByText(/People in Payments QA and the projects/)).toBeVisible();
  noErrors();
});

test("the last admin cannot drop Admin; with a second admin the page turns read only", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  const teamId = await openTeam(page, email);
  await addMember(teamId, "Eka Putra", uniqueEmail("eka"));
  await page.reload();
  await expect(page.getByText("Eka Putra")).toBeVisible();

  await page.getByRole("button", { name: "Edit access for Dina Test" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Admin" }).uncheck();
  await page.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "needs at least one admin" })).toHaveText("Billing QA needs at least one admin. Give someone else Admin first.");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();

  await page.getByRole("button", { name: "Edit access for Eka Putra" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Admin" }).check();
  await page.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByText("Access saved: Eka Putra is now an admin and member.")).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Sprints" })).toBeVisible();

  await page.getByRole("button", { name: "Edit access for Dina Test" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Admin" }).uncheck();
  await page.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByText("Access saved: Dina Test is now a member.")).toBeVisible();
  await expect(page.getByText("Only admins can change this page.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Edit access/ })).toHaveCount(0);
  await expect(page.locator("#team-name")).toHaveCount(0);
  await expect(nav(page).getByRole("link", { name: "Sprints" })).toHaveCount(0);
  noErrors();
});

test("removing a member sends them to Choose a team with the no-access toast", async ({ page, browser, baseURL }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  const teamId = await openTeam(page, email);
  const ekaEmail = uniqueEmail("eka");
  await addMember(teamId, "Eka Putra", ekaEmail);
  await page.reload();

  const other = await browser.newContext({ baseURL });
  const eka = await other.newPage();
  await signInUi(eka, ekaEmail, "password-123");
  await eka.waitForURL(new RegExp(`/t/${teamId}$|/teams$`));

  await page.getByRole("button", { name: "Remove Eka Putra" }).click();
  await page.getByRole("dialog", { name: "Remove Eka Putra from Billing QA?" }).getByRole("button", { name: "Remove member" }).click();
  await expect(page.getByText("Eka Putra was removed from Billing QA.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Eka Putra/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Eka Putra/ })).toHaveCount(0);

  await eka.goto(`/t/${teamId}`);
  await expect(eka.getByText("You no longer have access to that team.")).toBeVisible();
  await expect(eka.getByRole("heading", { name: "Choose a team" })).toBeVisible();
  await other.close();
  noErrors();
});

test("Link email on a member without an account shows the invited state", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  const teamId = await openTeam(page, email);
  const { error } = await serviceClient().from("team_members").insert({ team_id: teamId, profile_id: null, name: "Budi Santoso", is_member: true });
  if (error) throw error;
  await page.reload();

  const row = page.getByRole("row", { name: /Budi Santoso/ }).first();
  await expect(row).toContainText("No account yet");
  await row.getByRole("button", { name: "Link an email to Budi Santoso" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Email" }).fill("not-an-email");
  await page.getByRole("dialog").getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter an email address" })).toBeVisible();
  const budi = uniqueEmail("budi");
  await page.getByRole("dialog").getByRole("textbox", { name: "Email" }).fill(budi);
  await page.getByRole("dialog").getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByText("Invite created for Budi Santoso. Copy its link and send it to them.")).toBeVisible();
  await expect(row).toContainText(budi);
  await expect(row).toContainText("(invited, has not joined yet)");
  await expect(row.getByRole("button", { name: /Link an email/ })).toHaveCount(0);
  noErrors();
});

test("an admin invites someone, copies the link, and they join with it", async ({ page, browser, baseURL }) => {
  const noErrors = watchConsole(page);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openTeam(page, email);
  const ekaEmail = uniqueEmail("eka");
  await createAccount(ekaEmail, "password-123", "Eka Putra");

  await page.locator("#invite-name").fill("Eka Putra");
  await page.locator("#invite-email").fill(`  ${ekaEmail.toUpperCase()} `);
  await page.getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByText("Invite created for Eka Putra. Copy its link and send it to them.")).toBeVisible();
  const invited = page.getByRole("row", { name: /Eka Putra/ });
  await expect(page.getByRole("heading", { name: "Pending invitations" })).toBeVisible();

  // The same email again is refused before any request.
  await page.locator("#invite-name").fill("Eka Two");
  await page.locator("#invite-email").fill(ekaEmail);
  await page.getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already has an invite" })).toHaveText("This email already has an invite.");
  await page.locator("#invite-name").fill("");
  await page.locator("#invite-email").fill("");

  await invited.getByRole("button", { name: "Copy the invite link for Eka Putra" }).click();
  await expect(page.getByText("Invite link copied. Send it to Eka Putra.")).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/\/join\/[A-Z0-9]{12}$/);

  const other = await browser.newContext({ baseURL });
  const eka = await other.newPage();
  await eka.goto(link);
  await eka.getByLabel("Work email").fill(ekaEmail);
  await eka.getByLabel("Password", { exact: true }).fill("password-123");
  await eka.getByRole("button", { name: "Sign in" }).click();
  await eka.getByRole("button", { name: "Join team" }).click();
  await eka.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  await other.close();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Pending invitations" })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Eka Putra/ })).toContainText(ekaEmail);
  noErrors();
});

test("cancelling an invite removes it from the list", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openTeam(page, email);
  await page.locator("#invite-name").fill("Citra Dewi");
  await page.locator("#invite-email").fill(uniqueEmail("citra"));
  await page.getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByText("Invite created for Citra Dewi.")).toBeVisible();
  await page.getByRole("row", { name: /Citra Dewi/ }).getByRole("button", { name: "Cancel invite" }).click();
  await expect(page.getByText("Invite cancelled.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pending invitations" })).toHaveCount(0);
  noErrors();
});

test("projects: add one and remove it; a project with a task shows In use", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  const userId = await createAccount(email, "password-123", "Dina Test");
  const teamId = await openTeam(page, email);
  const qa = page.getByRole("heading", { name: "QA tasks" }).locator("xpath=following-sibling::div[1]");

  await page.locator("#project-name").fill("Payments");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByText("Project added: Payments.")).toBeVisible();
  await expect(qa.getByRole("row", { name: /Payments/ })).toBeVisible();

  await page.locator("#project-name").fill("payments ");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByText("This project already exists for QA tasks.")).toBeVisible();
  await page.locator("#project-name").fill("");

  await qa.getByRole("button", { name: "Remove Payments from QA tasks" }).click();
  await page.getByRole("dialog", { name: "Remove the project Payments?" }).getByRole("button", { name: "Remove project" }).click();
  await expect(page.getByText("Project removed: Payments.")).toBeVisible();
  await expect(qa.getByRole("row", { name: /Payments/ })).toHaveCount(0);

  // A project with a task: seeded by the service role, which skips the required-field rule.
  const db = serviceClient();
  const project = await db.from("projects").insert({ team_id: teamId, name: "Checkout", tracks: ["qa"] }).select("id").single();
  if (project.error) throw project.error;
  const member = await db.from("team_members").select("id").eq("team_id", teamId).eq("profile_id", userId).single();
  if (member.error) throw member.error;
  const sprint = await db.from("sprints").insert({ team_id: teamId, track: "qa", name: "Sprint 1", start_date: "2026-12-01", end_date: "2026-12-31", default_working_days: 20, is_active: true }).select("id").single();
  if (sprint.error) throw sprint.error;
  const task = await db.from("work_entries").insert({ team_id: teamId, sprint_id: sprint.data.id, owner_id: member.data.id, track: "qa", project_id: project.data.id });
  if (task.error) throw task.error;
  await page.reload();
  const checkout = qa.getByRole("row", { name: /Checkout/ });
  await expect(checkout).toContainText("In use");
  await expect(checkout.getByRole("button")).toHaveCount(0);
  await expect(qa.getByRole("row", { name: /OffDay/ })).toContainText("OffDay (no ticket, 0 hours)");
  await expect(qa.getByRole("row", { name: /OffDay/ }).getByRole("button")).toHaveCount(0);
  noErrors();
});

test("removing a person drops their pending invite, and inviting them again brings back their row and tasks", async ({ page, browser, baseURL }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  const teamId = await openTeam(page, email);
  const db = serviceClient();

  // A member without an account gets a Link email invite, then is removed: the invite goes with them.
  const budi = await db.from("team_members").insert({ team_id: teamId, profile_id: null, name: "Budi Santoso", is_member: true }).select("id").single();
  if (budi.error) throw budi.error;
  await page.reload();
  const budiRow = page.getByRole("row", { name: /Budi Santoso/ }).first();
  await budiRow.getByRole("button", { name: "Link an email to Budi Santoso" }).click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Email" }).fill(uniqueEmail("budi"));
  await page.getByRole("dialog").getByRole("button", { name: "Create invite" }).click();
  await expect(budiRow).toContainText("(invited, has not joined yet)");
  await expect(page.getByRole("heading", { name: "Pending invitations" })).toBeVisible();
  await budiRow.getByRole("button", { name: "Remove Budi Santoso" }).click();
  await page.getByRole("dialog", { name: "Remove Budi Santoso from Billing QA?" }).getByRole("button", { name: "Remove member" }).click();
  await expect(page.getByText("Budi Santoso was removed from Billing QA.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Budi Santoso/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Pending invitations" })).toHaveCount(0);
  const left = await db.from("team_invites").select("code").eq("team_id", teamId);
  if (left.error) throw left.error;
  expect(left.data).toHaveLength(0);

  // A member with an account and a task is removed, then invited again under another name.
  const ekaEmail = uniqueEmail("eka");
  const ekaId = await addMember(teamId, "Eka Putra", ekaEmail);
  const memberRow = await db.from("team_members").select("id").eq("team_id", teamId).eq("profile_id", ekaId).single();
  if (memberRow.error) throw memberRow.error;
  const sprint = await db.from("sprints").insert({ team_id: teamId, track: "qa", name: "Sprint 1", start_date: "2026-12-01", end_date: "2026-12-31", default_working_days: 20, is_active: true }).select("id").single();
  if (sprint.error) throw sprint.error;
  const task = await db.from("work_entries").insert({ team_id: teamId, sprint_id: sprint.data.id, owner_id: memberRow.data.id, track: "qa" });
  if (task.error) throw task.error;
  await page.reload();
  await expect(page.getByRole("row", { name: /Eka Putra/ }).getByRole("cell", { name: "1", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Remove Eka Putra" }).click();
  await page.getByRole("dialog", { name: "Remove Eka Putra from Billing QA?" }).getByRole("button", { name: "Remove member" }).click();
  await expect(page.getByText("Eka Putra was removed from Billing QA.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Eka Putra/ })).toHaveCount(0);

  await page.locator("#invite-name").fill("Eka Renamed");
  await page.locator("#invite-email").fill(ekaEmail);
  await page.getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByText("Invite created for Eka Renamed.")).toBeVisible();
  const invite = await db.from("team_invites").select("code").eq("team_id", teamId).eq("email", ekaEmail).single();
  if (invite.error) throw invite.error;

  const other = await browser.newContext({ baseURL });
  const eka = await other.newPage();
  await eka.goto(`/join/${invite.data.code}`);
  await eka.getByLabel("Work email").fill(ekaEmail);
  await eka.getByLabel("Password", { exact: true }).fill("password-123");
  await eka.getByRole("button", { name: "Sign in" }).click();
  await eka.getByRole("button", { name: "Join team" }).click();
  await eka.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  await other.close();

  await page.reload();
  await expect(page.getByRole("row", { name: /Eka/ })).toHaveCount(1);
  const row = page.getByRole("row", { name: /Eka Putra/ });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("cell", { name: "1", exact: true })).toBeVisible();
  await expect(page.getByText("Eka Renamed")).toHaveCount(0);
  noErrors();
});
