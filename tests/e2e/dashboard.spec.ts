import { expect, test, type Page } from "@playwright/test";
import { lastMonthLabel, seedDashboardTeam } from "./dashboard-seed";
import { signInUi, watchConsole } from "./support";

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });
const attention = (page: Page) => page.locator("section.section").filter({ has: page.getByRole("heading", { level: 2, name: "Needs attention" }) });

async function openDashboard(page: Page, email: string, teamId: string) {
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(new RegExp(`/t/${teamId}$`));
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
}

test("a member sees both panels, Needs attention and the done tasks without actual hours", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedDashboardTeam({ sprints: true, tasks: true });
  await openDashboard(page, s.ekaEmail, s.teamId);

  // Sprint1 was last month (ended); AutoSprint2 starts today with half of its tasks done.
  const qa = page.getByRole("region", { name: "QA tasks in Sprint1" });
  await expect(qa.getByText("Sprint ended")).toBeVisible();
  await expect(qa.getByText("50% of tasks were done.")).toBeVisible();
  await expect(qa.getByRole("img", { name: "100% of working days used" })).toBeVisible();
  await expect(qa.getByText("2 / 4")).toBeVisible();
  await expect(qa.getByRole("img", { name: "Blocked 1, In Progress 1, Done 2" })).toBeVisible();
  await expect(qa.getByText("10 h estimated, 3 h actual")).toBeVisible();
  const au = page.getByRole("region", { name: "Automation in AutoSprint2" });
  await expect(au.getByText("On track")).toBeVisible();
  await expect(au.getByText("2 / 4")).toBeVisible();
  await expect(au.getByRole("img", { name: "In Progress 1, To Do 1, Done 2" })).toBeVisible();
  await expect(au.getByText("15 h estimated, 5 h actual")).toBeVisible();
  // Eka is not an admin: no Add new task, no edit controls anywhere on the dashboard.
  await expect(page.getByRole("button", { name: /^(Edit|Add new task)/ })).toHaveCount(0);

  // BILL-2146 (Sprint1) and AUTO-102 (AutoSprint1, last month) need attention; AUTO-109 is two months old.
  const section = attention(page);
  await expect(section.getByText(
    `Blocked and pending tasks in the sprints selected above and in every automation sprint of ${lastMonthLabel()}. 2 done tasks have no actual hours yet: 1 in QA tasks, 1 in Automation.`,
  )).toBeVisible();
  await expect(section.locator("article.tgroup")).toHaveCount(2);
  await expect(section.getByRole("link", { name: "AUTO-109" })).toHaveCount(0);
  await expect(section.getByRole("link", { name: "AUTO-102" })).toBeVisible();

  await section.getByRole("link", { name: "BILL-2146" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "BILL-2146 Refund email shows the wrong currency" })).toBeVisible();
  await page.getByRole("button", { name: "Back to Dashboard" }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${s.teamId}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

  await attention(page).getByRole("link", { name: "1 in Automation" }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${s.teamId}/automation$`));
  await expect(page.getByRole("checkbox", { name: "Done without actual hours" })).toBeChecked();
  await expect(page.locator(".result-line [role=status]")).toHaveText("1 task in 1 ticket, all by Dina Test, filtered from 4");
  await expect(page.locator("article.tgroup")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "AUTO-100", exact: true })).toBeVisible();
  noErrors();
});

test("the QA sprint chosen on the dashboard is the one QA tasks opens", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedDashboardTeam({ sprints: true, tasks: true });
  await openDashboard(page, s.ekaEmail, s.teamId);
  await page.getByRole("region", { name: "QA tasks in Sprint1" }).getByText("Sprint ended").waitFor();

  await page.getByLabel("Sprint", { exact: true }).selectOption(s.sprints.Sprint2);
  const qa = page.getByRole("region", { name: "QA tasks in Sprint2" });
  await expect(qa.getByText("0 / 1")).toBeVisible();
  await expect(qa.getByRole("img", { name: "To Do 1" })).toBeVisible();

  await nav(page).getByRole("link", { name: /QA tasks/ }).click();
  await expect(page.getByLabel("Sprint", { exact: true })).toHaveValue(s.sprints.Sprint2);
  await expect(page.locator(".result-line [role=status]")).toHaveText("1 task in 1 ticket, all by Dina Test");
  noErrors();
});
