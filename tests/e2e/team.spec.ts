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

  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Payments QA");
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
  await page.getByRole("checkbox", { name: "Admin" }).uncheck();
  await page.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "needs at least one admin" })).toHaveText("Billing QA needs at least one admin. Give someone else Admin first.");
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Edit access for Eka Putra" }).click();
  await page.getByRole("checkbox", { name: "Admin" }).check();
  await page.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByText("Access saved: Eka Putra is now an admin and member.")).toBeVisible();
  await expect(nav(page).getByRole("link", { name: "Sprints" })).toBeVisible();

  await page.getByRole("button", { name: "Edit access for Dina Test" }).click();
  await page.getByRole("checkbox", { name: "Admin" }).uncheck();
  await page.getByRole("button", { name: "Save access" }).click();
  await expect(page.getByText("Access saved: Dina Test is now a member.")).toBeVisible();
  await expect(page.getByText("Only admins can change this page.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Edit access/ })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveCount(0);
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

  const row = page.getByRole("row", { name: /Budi Santoso/ });
  await expect(row).toContainText("No account yet");
  await row.getByRole("button", { name: "Link an email to Budi Santoso" }).click();
  await page.getByRole("textbox", { name: "Email" }).fill("not-an-email");
  await page.getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter an email address" })).toBeVisible();
  const budi = uniqueEmail("budi");
  await page.getByRole("textbox", { name: "Email" }).fill(budi);
  await page.getByRole("button", { name: "Create invite" }).click();
  await expect(page.getByText("Invite created for Budi Santoso. Copy its link and send it to them.")).toBeVisible();
  await expect(row).toContainText(budi);
  await expect(row).toContainText("(invited, has not joined yet)");
  await expect(row.getByRole("button", { name: /Link an email/ })).toHaveCount(0);
  noErrors();
});
