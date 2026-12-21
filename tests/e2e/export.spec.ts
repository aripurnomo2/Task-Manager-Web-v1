import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { monthName, seedCapacityTeam } from "./capacity-seed";
import { serviceClient, signInUi, watchConsole } from "./support";

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });
// Git ignores this folder; the files stay after the run so they can be opened in a spreadsheet program.
const OUT = "test-results/export";

async function open(page: Page, email: string, teamId: string, link: string) {
  await signInUi(page, email, "password-123");
  await page.waitForURL(new RegExp(`/t/${teamId}$`));
  await nav(page).getByRole("link", { name: link }).click();
  await expect(page.getByRole("heading", { level: 1, name: link })).toBeVisible();
}

/** Presses Download, keeps the file under `as`, and returns the suggested name and the text. */
async function download(page: Page, as: string) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Download/ }).click()]);
  await file.saveAs(`${OUT}/${as}`);
  await expect(page.getByText(`Downloaded ${file.suggestedFilename()}`)).toBeVisible();
  return { name: file.suggestedFilename(), text: await readFile(`${OUT}/${as}`, "utf8") };
}

test("Export these downloads the tasks the list shows", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "both" });
  await open(page, s.dinaEmail, s.teamId, "QA tasks");
  await expect(page.getByText("3 tasks in 2 tickets")).toBeVisible();
  await page.getByRole("button", { name: "More filters" }).click();
  await page.getByRole("combobox", { name: "Environment" }).selectOption("Dev");
  await expect(page.getByText("2 tasks in 2 tickets")).toBeVisible();

  await page.getByRole("button", { name: "Export these" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Export" })).toBeVisible();
  await expect(page.getByText("2 tasks from 1 sprint, 2 people.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Environment Dev" })).toBeVisible();

  const { name, text } = await download(page, "list.csv");
  expect(name).toMatch(/^billing-qa-tasks-sprint2-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = text.trimEnd().split("\r\n");
  expect(lines[0]).toBe("\uFEFFSprint,Type,Ticket,Title,Project,Owner,Environment,Status,Priority,Start date,End date,Estimate (h),Actual (h),Ticket link,Other links,Notes");
  expect(lines.slice(1).map((l) => l.split(",")[2]).sort()).toEqual(["BILL-2145", "BILL-2146"]);
  noErrors();
});

test("an admin without Member access downloads tasks and capacity", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedCapacityTeam({ rows: "both" });
  // Text a spreadsheet could misread: a formula, quotes, a comma, two lines and letters outside ASCII.
  const { error } = await serviceClient().from("work_entries").update({ notes: '=1+1 "quoted", Ünï 測試\nsecond line' })
    .eq("team_id", s.teamId).eq("owner_id", s.fajar);
  expect(error).toBeNull();
  await open(page, s.gitaEmail, s.teamId, "Export");
  await expect(page.getByText("4 tasks from 2 sprints, 3 people.")).toBeVisible();

  const csv = await download(page, "tasks.csv");
  expect(csv.text).toContain('"\'=1+1 ""quoted"", Ünï 測試\nsecond line"');
  await page.getByRole("radio", { name: "Excel (.xlsx)" }).check();
  expect((await download(page, "tasks.xlsx")).name).toMatch(/^billing-qa-tasks-2-sprints-.*\.xlsx$/);

  await page.getByRole("radio", { name: "Capacity" }).check();
  await expect(page.getByText("2 capacity rows from 1 month.")).toBeVisible();
  await page.getByRole("button", { name: `Months ${monthName(0)}` }).click();
  await page.getByRole("checkbox", { name: monthName(-1) }).check();
  await page.keyboard.press("Escape");
  await expect(page.getByText("4 capacity rows from 2 months.")).toBeVisible();
  expect((await download(page, "capacity.xlsx")).name).toMatch(/^billing-qa-capacity-2-months-.*\.xlsx$/);
  await page.getByRole("radio", { name: "CSV" }).check();
  expect((await download(page, "capacity.csv")).text.trimEnd().split("\r\n")).toHaveLength(5);
  noErrors();
});

test("the Download bar never covers the field that has the keyboard focus", async ({ page }) => {
  const s = await seedCapacityTeam({ rows: "both" });
  await page.setViewportSize({ width: 390, height: 700 });
  await signInUi(page, s.dinaEmail, "password-123");
  await page.waitForURL(new RegExp(`/t/${s.teamId}$`));
  await page.goto(`/t/${s.teamId}/export`);
  await expect(page.getByText("4 tasks from 2 sprints, 3 people.")).toBeVisible();
  await page.getByRole("radio", { name: "Tasks" }).focus();
  const covered: string[] = [];
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      if (!el.closest(".exp-row")) return null;
      const field = el.getBoundingClientRect();
      const bar = document.querySelector(".exp-foot")!.getBoundingClientRect();
      return { name: el.closest("label")?.textContent?.trim() ?? el.textContent!.trim(), hidden: field.bottom > bar.top };
    });
    if (!at) break;
    if (at.hidden) covered.push(at.name);
  }
  expect(covered).toEqual([]);
});
