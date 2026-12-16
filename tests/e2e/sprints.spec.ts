import { expect, test, type Page } from "@playwright/test";
import { createAccount, serviceClient, shoot, signInUi, uniqueEmail, watchConsole } from "./support";

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** Signs in a new admin, creates "Billing QA" and opens its Sprints page. Returns the team id and the admin's member id. */
async function openSprints(page: Page, email: string): Promise<{ teamId: string; memberId: string }> {
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  const teamId = page.url().split("/t/")[1];
  const member = await serviceClient().from("team_members").select("id").eq("team_id", teamId).single();
  if (member.error) throw member.error;
  await nav(page).getByRole("link", { name: "Sprints" }).click();
  await page.getByRole("heading", { level: 1, name: "Sprints" }).waitFor();
  return { teamId, memberId: member.data.id as string };
}

async function seedSprint(teamId: string, name: string, start: string, end: string, active = false, track = "qa"): Promise<string> {
  const { data, error } = await serviceClient()
    .from("sprints")
    .insert({ team_id: teamId, track, name, start_date: start, end_date: end, default_working_days: 20, is_active: active })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

test("an admin saves a sprint length and sees the hint follow it", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openSprints(page, email);
  const qa = page.locator("section", { has: page.getByRole("heading", { name: "QA task sprints" }) });

  await expect(qa.getByText("No QA task sprints yet.")).toBeVisible();
  await expect(qa.getByLabel("Number")).toHaveValue("1");
  await qa.getByLabel("Number").fill("13");
  await qa.getByRole("button", { name: "Save length" }).click();
  await expect(qa.getByRole("alert")).toHaveText("Enter a whole number from 1 to 12 months.");

  await qa.getByLabel("Number").fill("3");
  await qa.getByLabel("Unit").selectOption({ label: "working days" });
  await expect(qa.getByText(/^Next new sprint: Sprint1, .*\(3 working days\)\. Weekends are skipped\./)).toBeVisible();
  await qa.getByRole("button", { name: "Save length" }).click();
  await expect(page.getByText("QA task sprint length saved: 3 working days.")).toBeVisible();

  await page.reload();
  await expect(page.locator("section", { has: page.getByRole("heading", { name: "QA task sprints" }) }).getByLabel("Number")).toHaveValue("3");
  noErrors();
});

test("an admin makes a sprint active, closes it, reopens it and deletes another", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  // Seeded before the first visit to the page: the team made through the UI has no sprints yet.
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  const teamId = page.url().split("/t/")[1];
  await seedSprint(teamId, "Sprint1", "2026-11-01", "2026-11-30", true);
  await seedSprint(teamId, "Sprint2", "2026-12-01", "2026-12-31");
  await nav(page).getByRole("link", { name: "Sprints" }).click();
  const row = (name: string) => page.getByRole("row", { name: new RegExp(name) });

  await expect(row("Sprint1")).toContainText("Active");
  await row("Sprint2").getByRole("button", { name: "Make active Sprint2" }).click();
  const dialog = page.getByRole("dialog", { name: "Make Sprint2 the active sprint?" });
  await expect(dialog).toContainText("Everyone opens Sprint2 first. Sprint1 stays open until you close it.");
  await dialog.getByRole("button", { name: "Make Sprint2 active" }).click();
  await expect(page.getByText("Sprint2 is now the active sprint.")).toBeVisible();
  await expect(row("Sprint2")).toContainText("Active");
  await expect(row("Sprint1")).not.toContainText("Active");

  await row("Sprint1").getByRole("button", { name: "Close Sprint1" }).click();
  await page.getByRole("dialog", { name: "Close Sprint1?" }).getByRole("button", { name: "Close Sprint1" }).click();
  await expect(page.getByText("Sprint1 is closed.")).toBeVisible();
  await expect(row("Sprint1")).toContainText("Closed");

  await row("Sprint1").getByRole("button", { name: "Reopen Sprint1" }).click();
  await expect(page.getByText("Sprint1 is open again.")).toBeVisible();
  await expect(row("Sprint1")).not.toContainText("Closed");

  await expect(row("Sprint2").getByRole("button", { name: /Delete/ })).toHaveCount(0);
  await row("Sprint1").getByRole("button", { name: "Delete Sprint1" }).click();
  await page.getByRole("dialog", { name: "Delete Sprint1?" }).getByRole("button", { name: "Delete sprint" }).click();
  await expect(page.getByText("Sprint deleted: Sprint1.")).toBeVisible();
  await expect(row("Sprint1")).toHaveCount(0);
  noErrors();
});

test("a sprint that got a task after the page loaded cannot be deleted", async ({ page }) => {
  const noErrors = watchConsole(page, [{ text: "status of 409", url: "/rest/v1/sprints" }]);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  const teamId = page.url().split("/t/")[1];
  const member = await serviceClient().from("team_members").select("id").eq("team_id", teamId).single();
  if (member.error) throw member.error;
  await seedSprint(teamId, "Sprint1", "2026-11-01", "2026-11-30", true);
  const spare = await seedSprint(teamId, "Sprint2", "2026-12-01", "2026-12-31");
  await nav(page).getByRole("link", { name: "Sprints" }).click();
  const row = (name: string) => page.getByRole("row", { name: new RegExp(name) });
  await expect(row("Sprint2").getByRole("button", { name: "Delete Sprint2" })).toBeVisible();

  // Another admin logs a task in Sprint2 while this page is open.
  const task = await serviceClient().from("work_entries").insert({
    team_id: teamId, sprint_id: spare, owner_id: member.data.id, track: "qa", status: "In Progress",
  });
  if (task.error) throw task.error;

  await row("Sprint2").getByRole("button", { name: "Delete Sprint2" }).click();
  await page.getByRole("dialog", { name: "Delete Sprint2?" }).getByRole("button", { name: "Delete sprint" }).click();
  await expect(page.getByText("This is still in use, so it cannot be removed.")).toBeVisible();
  await expect(row("Sprint2")).toBeVisible();
  await expect(row("Sprint2").getByRole("button", { name: /Delete/ })).toHaveCount(0);
  await expect(row("Sprint2")).toContainText("1");
  noErrors();
});

test("a new team creates its first QA task sprint from the defaults, then renames it", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openSprints(page, email);
  const row = (name: string) => page.getByRole("row", { name: new RegExp(name) });

  await page.getByRole("button", { name: "New QA task sprint" }).click();
  const dialog = page.getByRole("dialog", { name: "New QA task sprint" });
  await expect(dialog.getByLabel("Name")).toHaveValue("Sprint1");
  await expect(dialog.getByLabel("Name")).toBeFocused();
  await dialog.getByRole("button", { name: "Create sprint" }).click();
  await expect(page.getByText("Sprint created: Sprint1.")).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(row("Sprint1")).toContainText("Active");

  await row("Sprint1").getByRole("button", { name: "Edit Sprint1" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Sprint1" });
  await edit.getByLabel("Name").fill("Release 1");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved: Release 1.")).toBeVisible();
  await expect(row("Release 1")).toContainText("Active");
  noErrors();
});

test("the first sprint made on the Sprints page shows on QA tasks without a reload", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openSprints(page, email);
  await nav(page).getByRole("link", { name: /QA tasks/ }).click();
  await expect(page.getByRole("heading", { name: "This team has no sprint yet" })).toBeVisible();

  await page.getByRole("link", { name: "Create sprint" }).click();
  await page.getByRole("button", { name: "New QA task sprint" }).click();
  await page.getByRole("dialog", { name: "New QA task sprint" }).getByRole("button", { name: "Create sprint" }).click();
  await expect(page.getByText("Sprint created: Sprint1.")).toBeVisible();

  await nav(page).getByRole("link", { name: /QA tasks/ }).click();
  await expect(page.getByRole("heading", { name: "No QA tasks in Sprint1 yet" })).toBeVisible();
  await expect(page.getByLabel("Sprint", { exact: true })).toHaveValue(/.+/);
  await expect(page.getByRole("button", { name: "Add new task" })).toBeVisible();
  await shoot(page, "tasks-qa-first-sprint");

  // Closing it on the Sprints page makes QA tasks read only at once.
  await nav(page).getByRole("link", { name: "Sprints" }).click();
  await page.getByRole("row", { name: /Sprint1/ }).getByRole("button", { name: "Close Sprint1" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close Sprint1" }).click();
  await expect(page.getByText("Sprint1 is closed.")).toBeVisible();
  await nav(page).getByRole("link", { name: /QA tasks/ }).click();
  await expect(page.getByRole("note")).toContainText("Sprint1 is closed.");
  await expect(page.getByRole("button", { name: "Add new task" })).toBeHidden();
  noErrors();
});
