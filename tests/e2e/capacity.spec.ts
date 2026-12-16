import { expect, test, type Page } from "@playwright/test";
import { h, monthKey, monthName, pct, seedCapacityTeam, weekdays } from "./capacity-seed";
import { serviceClient, signInUi, watchConsole } from "./support";

const word = (u: number) => (u > 1 ? "overloaded" : u >= 0.7 ? "optimal" : "underutilized");
const util = (actual: number, available: number) => `${pct(actual / available)} (${word(actual / available)})`;
const row = (page: Page, name: RegExp) => page.getByRole("row", { name });

async function openCapacity(page: Page, email: string, teamId: string) {
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(new RegExp(`/t/${teamId}$`));
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Capacity" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Capacity" })).toBeVisible();
}

async function capacityRow(teamId: string, memberId: string) {
  const { data, error } = await serviceClient().from("capacity").select("working_days, hours_per_day, leave_days")
    .eq("team_id", teamId).eq("member_id", memberId).eq("month", monthKey(0));
  if (error) throw error;
  return (data ?? []).map((r) => ({ workingDays: Number(r.working_days), hoursPerDay: Number(r.hours_per_day), leaveDays: Number(r.leave_days) }));
}

test("a member adds capacity for this month and sees available hours and utilization", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "dina" });
  const days = weekdays(0);
  await openCapacity(page, s.ekaEmail, s.teamId);
  await expect(page.getByText("No capacity yet: Eka Putra, Fajar Test. Their tasks are not in the Team row.")).toBeVisible();

  await page.getByRole("button", { name: "Add my capacity" }).click();
  await expect(page.getByText("Editing your row")).toBeVisible();
  // Weekdays of the month, and Eka's hours per day from last month's row.
  await expect(page.getByRole("spinbutton", { name: "Working days" })).toBeFocused();
  await expect(page.getByRole("spinbutton", { name: "Working days" })).toHaveValue(String(days));
  await expect(page.getByRole("spinbutton", { name: "Hours per day" })).toHaveValue("7");
  await expect(page.getByRole("spinbutton", { name: "Leave days" })).toHaveValue("0");
  await page.getByRole("spinbutton", { name: "Leave days" }).fill("1");
  const available = (days - 1) * 7;
  const own = page.getByRole("row").filter({ has: page.getByRole("spinbutton") });
  await expect(own.getByRole("cell").nth(6)).toHaveText(h(available));
  await expect(own.getByRole("cell").nth(10)).toHaveText(util(175, available));

  await page.getByRole("button", { name: "Save capacity" }).click();
  await expect(page.getByText(`Capacity saved for ${monthName(0)}.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit my capacity" })).toBeVisible();
  await expect(row(page, /^Eka Putra/).getByRole("cell")).toHaveText([
    "Eka Putra You", String(days), "7", "1", "0 / 1", "0 / 0", h(available), "180", "175", h(available - 175), util(175, available),
  ]);
  await expect(page.getByText("No capacity yet: Fajar Test. Their tasks are not in the Team row.")).toBeVisible();
  expect(await capacityRow(s.teamId, s.eka)).toEqual([{ workingDays: days, hoursPerDay: 7, leaveDays: 1 }]);
  noErrors();
});

test("a member edits their row and the Team row follows while typing", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "both" });
  const days = weekdays(0);
  await openCapacity(page, s.dinaEmail, s.teamId);
  const team = row(page, /^Team/);
  const before = (days - 2) * 8 + days * 7;
  await expect(team.getByRole("cell").first()).toHaveText("Team2 of 3 people");
  await expect(team.getByRole("cell").nth(6)).toHaveText(h(before));
  await expect(team.getByRole("cell").nth(10)).toHaveText(util(148 + 175, before));

  await page.getByRole("button", { name: "Edit my capacity" }).click();
  await page.getByRole("spinbutton", { name: "Leave days" }).fill("0");
  const after = days * 8 + days * 7;
  await expect(team.getByRole("cell").nth(6)).toHaveText(h(after));
  await expect(team.getByRole("cell").nth(9)).toHaveText(h(after - 323));
  await expect(team.getByRole("cell").nth(10)).toHaveText(util(323, after));

  await page.getByRole("button", { name: "Save capacity" }).click();
  await expect(page.getByText(`Capacity saved for ${monthName(0)}.`)).toBeVisible();
  await page.reload();
  await expect(row(page, /^Team/).getByRole("cell").nth(6)).toHaveText(h(after));
  await expect(row(page, /^Dina Test/).getByRole("cell").nth(3)).toHaveText("0");
  expect(await capacityRow(s.teamId, s.dina)).toEqual([{ workingDays: days, hoursPerDay: 8, leaveDays: 0 }]);
  noErrors();
});

test("a month closed while a member edits refuses the save and turns read only", async ({ page, browser, baseURL }) => {
  // The refused insert is a 403 the browser logs; the page shows it as the STALE message.
  const noErrors = watchConsole(page, [{ text: "status of 403", url: "/rest/v1/capacity" }]);
  const s = await seedCapacityTeam({ rows: "dina" });
  await openCapacity(page, s.dinaEmail, s.teamId);
  await page.getByRole("button", { name: "Edit my capacity" }).click();
  await page.getByRole("spinbutton", { name: "Leave days" }).fill("3");

  // Gita, an admin, closes Sprint2 (the month's last open sprint) in another browser.
  const context = await browser.newContext({ baseURL });
  const admin = await context.newPage();
  const adminErrors = watchConsole(admin);
  await signInUi(admin, s.gitaEmail, "password-123");
  await expect(admin).toHaveURL(new RegExp(`/t/${s.teamId}$`));
  await admin.goto(`/t/${s.teamId}/sprints`);
  await admin.getByRole("button", { name: "Close Sprint2", exact: true }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Close Sprint2", exact: true }).click();
  await expect(admin.getByRole("row", { name: /^Sprint2/ })).toContainText("Closed");
  adminErrors();
  await context.close();

  await page.getByRole("button", { name: "Save capacity" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This was changed by someone else, and the page now shows the latest version. Check it and try again.",
  );
  await expect(page.getByText(`Every sprint in ${monthName(0)} is closed, so capacity is read only.`)).toBeVisible();
  await expect(page.getByRole("spinbutton")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /my capacity|Save capacity/ })).toHaveCount(0);
  await expect(row(page, /^Dina Test/).getByRole("cell").nth(3)).toHaveText("2");
  expect(await capacityRow(s.teamId, s.dina)).toEqual([{ workingDays: weekdays(0), hoursPerDay: 8, leaveDays: 2 }]);
  noErrors();
});

test("an Admin-only person sees the table without Edit or Add", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "dina" });
  await openCapacity(page, s.gitaEmail, s.teamId);
  await expect(row(page, /^Dina Test/)).toBeVisible();
  await expect(row(page, /^Team/)).toBeVisible();
  await expect(page.getByRole("button", { name: /my capacity/ })).toHaveCount(0);
  noErrors();
});
