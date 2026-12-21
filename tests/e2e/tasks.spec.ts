import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createAccount, serviceClient, shoot, signInUi, uniqueEmail, watchConsole } from "./support";

const nav = (page: Page) => page.getByRole("navigation", { name: "Main" });
// The refused save is an HTTP error that the browser logs; the page shows the message itself.
const REFUSED = { text: "status of 403", url: "/rest/v1/rpc/save_inline_edits" };

type Seeded = { teamId: string; sprintId: string; billingId: string; dina: { email: string; memberId: string } };

/** Dina creates "Billing QA" (default projects come with it); the service role adds a Billing project and an active Sprint1. */
async function seedTeam(): Promise<Seeded> {
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await anon.auth.signInWithPassword({ email, password: "password-123" });
  if (login.error) throw login.error;
  const team = await anon.rpc("create_team", { p_name: "Billing QA" });
  if (team.error) throw team.error;
  const teamId = team.data as string;
  const db = serviceClient();
  const member = await db.from("team_members").select("id").eq("team_id", teamId).single();
  if (member.error) throw member.error;
  const billing = await db.from("projects").insert({ team_id: teamId, name: "Billing", tracks: ["qa"], ticket_prefixes: ["BILL"] }).select("id").single();
  if (billing.error) throw billing.error;
  const sprint = await db.from("sprints").insert({
    team_id: teamId, track: "qa", name: "Sprint1", start_date: "2026-12-01", end_date: "2026-12-31", default_working_days: 23, is_active: true,
  }).select("id").single();
  if (sprint.error) throw sprint.error;
  return { teamId, sprintId: sprint.data.id, billingId: billing.data.id, dina: { email, memberId: member.data.id } };
}

async function addMember(teamId: string, name: string, isAdmin = false): Promise<{ email: string; memberId: string }> {
  const email = uniqueEmail(name.split(" ")[0].toLowerCase());
  const id = await createAccount(email, "password-123", name);
  const { data, error } = await serviceClient().from("team_members")
    .insert({ team_id: teamId, profile_id: id, name, is_admin: isAdmin, is_member: true }).select("id").single();
  if (error) throw error;
  return { email, memberId: data.id };
}

/** One ticket per code and one Dev task per ticket for the owner, all To Do. Returns the task ids by code. */
async function seedTasks(s: Seeded, ownerId: string, codes: string[]): Promise<Record<string, string>> {
  const db = serviceClient();
  const tickets = await db.from("tickets").insert(codes.map((code) => ({ team_id: s.teamId, code, title: `Invoice check ${code}` }))).select("id, code");
  if (tickets.error) throw tickets.error;
  const out: Record<string, string> = {};
  for (const t of tickets.data) {
    const row = await db.from("work_entries").insert({
      team_id: s.teamId, sprint_id: s.sprintId, owner_id: ownerId, track: "qa", ticket_id: t.id, project_id: s.billingId,
      environment: "Dev", status: "To Do", priority: "Medium", est_hours: 4, start_date: "2026-12-02", end_date: "2026-12-04",
    }).select("id").single();
    if (row.error) throw row.error;
    out[t.code] = row.data.id;
  }
  return out;
}

async function openQa(page: Page, email: string, teamId: string) {
  await signInUi(page, email, "password-123");
  await page.waitForURL(/\/t\/|\/teams/);
  await page.goto(`/t/${teamId}/qa`);
  await page.getByRole("heading", { level: 1, name: "QA tasks" }).waitFor();
}

async function secondPage(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL });
  return { context, page: await context.newPage() };
}

const task = async (id: string) => {
  const { data, error } = await serviceClient().from("work_entries").select("status, actual_hours").eq("id", id).single();
  if (error) throw error;
  return { status: data.status as string, actual: data.actual_hours === null ? null : Number(data.actual_hours) };
};

test("a member adds a task with a new ticket and another adds to it in lower case", async ({ page, browser, baseURL }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  await openQa(page, s.dina.email, s.teamId);
  await expect(page.getByRole("heading", { name: "No QA tasks in Sprint1 yet" })).toBeVisible();

  await page.getByRole("button", { name: "Add new task" }).click();
  const form = page.getByRole("dialog", { name: "New task" });
  await form.getByLabel("Ticket", { exact: true }).fill("BILL-2145");
  await form.getByLabel("Title", { exact: true }).fill("Invoice rounding");
  await expect(form.getByText("New ticket. It is created when you add the task.")).toBeVisible();
  await form.getByLabel("Project").selectOption({ label: "Billing" });
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByText("Task added: BILL-2145 Dev.")).toBeVisible();
  await expect(form).toBeHidden();
  const block = page.locator("article.tgroup");
  await expect(block).toHaveCount(1);
  await expect(block.getByRole("link", { name: "BILL-2145" })).toBeVisible();
  await expect(block).toContainText("Invoice rounding");
  await expect(page.getByRole("status").filter({ hasText: "1 task in 1 ticket, all by you" })).toBeVisible();

  const eka = await addMember(s.teamId, "Eka Putra");
  const second = await secondPage(browser, baseURL);
  const ekaErrors = watchConsole(second.page);
  await openQa(second.page, eka.email, s.teamId);
  await second.page.getByRole("button", { name: "Add new task" }).click();
  const ekaForm = second.page.getByRole("dialog", { name: "New task" });
  await ekaForm.getByLabel("Ticket", { exact: true }).fill("bill-2145");
  await expect(ekaForm.getByText("Known ticket with 1 task. Type, title, link and project were filled in.")).toBeVisible();
  await expect(ekaForm.getByLabel("Title", { exact: true })).toHaveValue("Invoice rounding");
  await ekaForm.getByLabel("Environment").selectOption("Prod");
  await ekaForm.getByRole("button", { name: "Add task" }).click();
  await expect(second.page.getByText("Task added: bill-2145 Prod.")).toBeVisible();
  const joined = second.page.locator("article.tgroup");
  await expect(joined).toHaveCount(1);
  await expect(joined.getByRole("link", { name: "BILL-2145" })).toBeVisible();
  await expect(joined.locator(".rows > li")).toHaveCount(2);
  ekaErrors();
  await second.context.close();

  await page.reload();
  await expect(page.locator("article.tgroup")).toHaveCount(1);
  await expect(page.locator("article.tgroup .rows > li")).toHaveCount(2);
  const tickets = await serviceClient().from("tickets").select("code").eq("team_id", s.teamId);
  expect(tickets.data).toEqual([{ code: "BILL-2145" }]);
  noErrors();
});

test("inline status and actual hours save per row and with Save all; a negative actual is refused", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  const ids = await seedTasks(s, s.dina.memberId, ["BILL-2145", "BILL-2146"]);
  await openQa(page, s.dina.email, s.teamId);

  await page.getByLabel("Status of BILL-2145 Dev").selectOption("In Progress");
  await expect(page.getByRole("button", { name: "Edit BILL-2145 Dev" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save BILL-2145 Dev" }).click();
  await expect(page.getByText("Saved BILL-2145 Dev.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit BILL-2145 Dev" })).toBeVisible();
  expect(await task(ids["BILL-2145"])).toEqual({ status: "In Progress", actual: null });

  await page.getByLabel("Actual hours for BILL-2146 Dev").fill("-1");
  await page.getByRole("button", { name: "Save BILL-2146 Dev" }).click();
  await expect(page.getByText("Actual hours must be 0 or more. Fix the highlighted field, then save.")).toBeVisible();
  await expect(page.getByLabel("Actual hours for BILL-2146 Dev")).toHaveAttribute("aria-invalid", "true");
  expect(await task(ids["BILL-2146"])).toEqual({ status: "To Do", actual: null });

  await page.getByLabel("Actual hours for BILL-2146 Dev").fill("2.5");
  await page.getByLabel("Status of BILL-2145 Dev").selectOption("Done");
  await expect(page.getByText("2 unsaved changes")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add new task" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save all" }).click();
  await expect(page.getByText("Changes saved: 2 tasks.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add new task" })).toBeVisible();
  expect(await task(ids["BILL-2145"])).toEqual({ status: "Done", actual: null });
  expect(await task(ids["BILL-2146"])).toEqual({ status: "To Do", actual: 2.5 });
  noErrors();
});

test("a sprint closed by an admin refuses the member's Save all and the list turns read only", async ({ page, browser, baseURL }) => {
  const s = await seedTeam();
  const eka = await addMember(s.teamId, "Eka Putra");
  const ids = await seedTasks(s, eka.memberId, ["BILL-2145", "BILL-2146"]);
  const noErrors = watchConsole(page, [REFUSED]);
  await openQa(page, eka.email, s.teamId);
  await page.getByLabel("Status of BILL-2145 Dev").selectOption("Done");
  await page.getByLabel("Status of BILL-2146 Dev").selectOption("Blocked");
  await expect(page.getByText("2 unsaved changes")).toBeVisible();

  const admin = await secondPage(browser, baseURL);
  const adminErrors = watchConsole(admin.page);
  await signInUi(admin.page, s.dina.email, "password-123");
  await admin.page.waitForURL(/\/t\//);
  await admin.page.goto(`/t/${s.teamId}/sprints`);
  await admin.page.getByRole("row", { name: /Sprint1/ }).getByRole("button", { name: "Close Sprint1" }).click();
  await admin.page.getByRole("dialog", { name: "Close Sprint1?" }).getByRole("button", { name: "Close Sprint1" }).click();
  await expect(admin.page.getByText("Sprint1 is closed.")).toBeVisible();
  adminErrors();
  await admin.context.close();

  await page.getByRole("button", { name: "Save all" }).click();
  await expect(page.getByText("You can only edit your own tasks in open sprints.")).toBeVisible();
  await expect(page.getByRole("note")).toContainText("Sprint1 is closed. Tasks and capacity are read only.");
  await expect(page.getByLabel(/^Status of/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save all" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add new task" })).toHaveCount(0);
  expect(await task(ids["BILL-2145"])).toEqual({ status: "To Do", actual: null });
  expect(await task(ids["BILL-2146"])).toEqual({ status: "To Do", actual: null });
  noErrors();
});

test("the sidebar open count follows a status that goes to Done", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  await seedTasks(s, s.dina.memberId, ["BILL-2145", "BILL-2146"]);
  await openQa(page, s.dina.email, s.teamId);
  const link = nav(page).getByRole("link", { name: /QA tasks/ });
  await expect(link).toContainText("2 open");
  await expect(nav(page).getByRole("link", { name: /My work/ })).toContainText("2 open");

  await page.getByLabel("Status of BILL-2145 Dev").selectOption("Done");
  await page.getByRole("button", { name: "Save BILL-2145 Dev" }).click();
  await expect(page.getByText("Saved BILL-2145 Dev.")).toBeVisible();
  await expect(link).toContainText("1 open");
  await expect(nav(page).getByRole("link", { name: /My work/ })).toContainText("1 open");
  noErrors();
});

test("changing the sprint with edits asks first, and leaving the page asks too", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  await seedTasks(s, s.dina.memberId, ["BILL-2145"]);
  const other = await serviceClient().from("sprints").insert({
    team_id: s.teamId, track: "qa", name: "Sprint2", start_date: "2027-01-01", end_date: "2027-01-31", default_working_days: 21,
  }).select("id").single();
  if (other.error) throw other.error;
  await openQa(page, s.dina.email, s.teamId);
  await page.getByLabel("Status of BILL-2145 Dev").selectOption("Done");

  await page.getByLabel("Sprint", { exact: true }).selectOption({ label: "Sprint2 (1 Jan to 31 Jan)" });
  const ask = page.getByRole("dialog", { name: "Discard unsaved changes?" });
  await expect(ask).toContainText("You have 1 unsaved change. They will be lost.");
  await ask.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Sprint", { exact: true })).toHaveValue(s.sprintId);
  await expect(page.getByRole("button", { name: "Save BILL-2145 Dev" })).toBeVisible();

  await nav(page).getByRole("link", { name: "Settings" }).click();
  const leave = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(leave).toBeVisible();
  await leave.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "QA tasks" })).toBeVisible();

  await page.getByLabel("Sprint", { exact: true }).selectOption({ label: "Sprint2 (1 Jan to 31 Jan)" });
  await page.getByRole("dialog", { name: "Discard unsaved changes?" }).getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByRole("heading", { name: "No QA tasks in Sprint2 yet" })).toBeVisible();
  noErrors();
});

test("My work groups a member's tasks by status and saves a status change", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  const ids = await seedTasks(s, s.dina.memberId, ["BILL-2145", "BILL-2146"]);
  const db = serviceClient();
  const done = await db.from("work_entries").update({ status: "Done" }).eq("id", ids["BILL-2146"]).select("id");
  if (done.error) throw done.error;
  const autoSprint = await db.from("sprints").insert({
    team_id: s.teamId, track: "automation", name: "AutoSprint1", start_date: "2026-12-01", end_date: "2026-12-11", default_working_days: 9, is_active: true,
  }).select("id").single();
  if (autoSprint.error) throw autoSprint.error;
  const ticket = await db.from("tickets").insert({ team_id: s.teamId, code: "AUTO-100", title: "Login regression suite" }).select("id").single();
  if (ticket.error) throw ticket.error;
  const automation = await db.from("projects").select("id").eq("team_id", s.teamId).eq("name", "Automation Test").single();
  if (automation.error) throw automation.error;
  const added = await db.from("work_entries").insert({
    team_id: s.teamId, sprint_id: autoSprint.data.id, owner_id: s.dina.memberId, track: "automation", ticket_id: ticket.data.id,
    project_id: automation.data.id, environment: "Dev", status: "In Progress", priority: "Medium", est_hours: 6,
  });
  if (added.error) throw added.error;

  await signInUi(page, s.dina.email, "password-123");
  await page.waitForURL(/\/t\/|\/teams/);
  await page.goto(`/t/${s.teamId}/my-work`);
  await expect(page.getByRole("heading", { level: 1, name: "My work" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "QA tasks (2)" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Automation (1)" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["To Do 1", "Done 1"]);

  await page.getByLabel("Status of BILL-2145 Dev").selectOption("Done");
  await page.getByRole("button", { name: "Save BILL-2145 Dev" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Done 2"]);
  expect((await task(ids["BILL-2145"])).status).toBe("Done");

  await page.getByRole("radio", { name: "Automation (1)" }).check();
  await expect(page.getByRole("heading", { level: 2, name: "In Progress 1" })).toBeVisible();
  noErrors();
});

test("an Admin only account sees the Admin only state on My work", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  const email = uniqueEmail("budi");
  const id = await createAccount(email, "password-123", "Budi Admin");
  const row = await serviceClient().from("team_members").insert({ team_id: s.teamId, profile_id: id, name: "Budi Admin", is_admin: true, is_member: false });
  if (row.error) throw row.error;
  await signInUi(page, email, "password-123");
  await page.waitForURL(/\/t\/|\/teams/);
  await page.goto(`/t/${s.teamId}/my-work`);
  await expect(page.getByRole("heading", { name: "You have Admin access only" })).toBeVisible();
  await expect(page.getByText("Logging tasks needs Member access. An admin can add it on the Team page.")).toBeVisible();
  await page.getByRole("link", { name: "Open Team" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Team" })).toBeVisible();
  noErrors();
});

test("a ticket opened from the filtered QA list goes Back to the same filters and scroll position", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  const codes = Array.from({ length: 24 }, (_, i) => `BILL-${2120 + i}`);
  await seedTasks(s, s.dina.memberId, [...codes, "CHK-310", "CHK-311"]);
  await openQa(page, s.dina.email, s.teamId);
  const line = page.locator(".result-line [role=status]");
  await expect(line).toHaveText("26 tasks in 26 tickets, all by you");
  await page.getByRole("searchbox", { name: "Search" }).fill("BILL-21");
  await expect(line).toHaveText("24 tasks in 24 tickets, all by you, filtered from 26");

  const link = page.getByRole("link", { name: "BILL-2122", exact: true });
  await link.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(300);
  await link.click();
  await expect(page.getByRole("heading", { level: 1, name: "BILL-2122 Invoice check BILL-2122" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/t/${s.teamId}/ticket/BILL-2122$`));
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "QA tasks" })).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(2);

  await page.getByRole("button", { name: "Back to QA tasks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "QA tasks" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search" })).toHaveValue("BILL-21");
  await expect(line).toHaveText("24 tasks in 24 tickets, all by you, filtered from 26");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled - 2);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrolled)).toBeLessThan(2);
  noErrors();
});

test("Add new task on a ticket page fills in the ticket and the history grows", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  await seedTasks(s, s.dina.memberId, ["BILL-2145"]);
  await signInUi(page, s.dina.email, "password-123");
  await page.waitForURL(/\/t\/|\/teams/);
  await page.goto(`/t/${s.teamId}/ticket/bill-2145`);
  await expect(page.getByRole("heading", { level: 1, name: "BILL-2145 Invoice check BILL-2145" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "History" })).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(2);

  await page.getByRole("button", { name: "Add new task" }).click();
  const form = page.getByRole("dialog", { name: "New task from BILL-2145" });
  await expect(form.getByLabel("Ticket", { exact: true })).toHaveValue("BILL-2145");
  await expect(form.getByLabel("Title", { exact: true })).toHaveValue("Invoice check BILL-2145");
  await expect(form.getByLabel("Project")).toHaveValue(s.billingId);
  await expect(form.getByText("Known ticket with 1 task.", { exact: true })).toBeVisible();
  await form.getByLabel("Environment").selectOption("Prod");
  await form.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByText("Task added: BILL-2145 Prod.")).toBeVisible();
  await expect(form).toBeHidden();
  await expect(page.getByRole("row")).toHaveCount(3);
  await expect(page.getByText("4 est, 0 actual")).toBeVisible();

  await page.getByRole("button", { name: "Back to QA tasks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "QA tasks" })).toBeVisible();
  await expect(page.locator("article.tgroup .rows > li")).toHaveCount(2);
  noErrors();
});

test("a direct visit to an unknown ticket says it is not in this team", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  await signInUi(page, s.dina.email, "password-123");
  await page.waitForURL(/\/t\/|\/teams/);
  await page.goto(`/t/${s.teamId}/ticket/NOPE-1`);
  await expect(page.getByRole("heading", { name: "Ticket NOPE-1 is not in this team" })).toBeVisible();
  await expect(page.getByText("It may belong to another team, or it was typed wrong.")).toBeVisible();
  await page.getByRole("link", { name: "Back to QA tasks" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "QA tasks" })).toBeVisible();
  noErrors();
});

test("an imported task without ticket, project, environment, status and priority is listed, edited inline and needs every field in the form", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  const db = serviceClient();
  const imported = await db.from("work_entries").insert({
    team_id: s.teamId, sprint_id: s.sprintId, owner_id: s.dina.memberId, track: "qa", ticket_id: null, project_id: null,
    environment: null, status: null, priority: null, est_hours: 3,
  }).select("id").single();
  if (imported.error) throw imported.error;
  const id = imported.data.id as string;
  await openQa(page, s.dina.email, s.teamId);

  const block = page.locator("article.tgroup");
  await expect(block).toHaveCount(1);
  await expect(block).toContainText("No ticket");
  await expect(block).toContainText("Imported without a ticket");
  await expect(block).toContainText("No project");
  await expect(block).toContainText("No environment");
  await expect(page.getByLabel("Status of task without a ticket")).toHaveValue("");
  await expect(page.getByLabel("Status of task without a ticket").locator("option:checked")).toHaveText("No status");
  await expect(page.locator(".result-line [role=status]")).toHaveText("1 task in 1 ticket, all by you");
  await expect(nav(page).getByRole("link", { name: /QA tasks/ })).toContainText("1 open");

  // Opened as is, the form names all five missing fields and sends nothing.
  await page.getByRole("button", { name: "Edit task without a ticket" }).click();
  const form = page.getByRole("dialog", { name: "Edit task without a ticket" });
  await expect(form.getByText("This task was imported without a ticket. Enter its ticket to save it.")).toBeVisible();
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toHaveText("Enter a ticket. Choose a project. Choose an environment. Choose a status. Choose a priority.");
  await shoot(page, "task-form-imported");
  await form.getByRole("button", { name: "Cancel" }).click();
  await expect(form).toBeHidden();

  await page.getByLabel("Status of task without a ticket").selectOption("In Progress");
  await page.getByLabel("Actual hours for task without a ticket").fill("1.5");
  await page.getByRole("button", { name: "Save task without a ticket" }).click();
  await expect(page.getByText("Saved task without a ticket.")).toBeVisible();
  expect(await task(id)).toEqual({ status: "In Progress", actual: 1.5 });

  await page.getByRole("button", { name: "Edit task without a ticket" }).click();
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toHaveText("Enter a ticket. Choose a project. Choose an environment. Choose a priority.");
  await form.getByLabel("Project").selectOption({ label: "Billing" });
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toHaveText("Enter a ticket. Choose an environment. Choose a priority.");
  await form.getByLabel("Priority").selectOption("Low");
  await form.getByLabel("Ticket", { exact: true }).fill("BILL-2150");
  await form.getByLabel("Title", { exact: true }).fill("Refund rounding");
  await expect(form.getByText("New ticket. It is created when you add the task.")).toBeVisible();
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(form.getByRole("alert")).toHaveText("Choose an environment.");
  const row = await db.from("work_entries").select("ticket_id, project_id, environment").eq("id", id).single();
  expect(row.data).toEqual({ ticket_id: null, project_id: null, environment: null });

  await form.getByLabel("Environment").selectOption("Dev");
  await form.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved: BILL-2150 Dev.")).toBeVisible();
  await expect(form).toBeHidden();
  await expect(block).toHaveCount(1);
  await expect(block.getByRole("link", { name: "BILL-2150" })).toBeVisible();
  await expect(block).toContainText("Refund rounding");
  await expect(block).toContainText("Billing");
  await expect(page.getByText("Imported without a ticket")).toHaveCount(0);
  expect(await task(id)).toEqual({ status: "In Progress", actual: 1.5 });
  noErrors();
});

test("Save all with one invalid row saves none, and saves both once it is fixed", async ({ page }) => {
  const noErrors = watchConsole(page);
  const s = await seedTeam();
  const ids = await seedTasks(s, s.dina.memberId, ["BILL-2145", "BILL-2146"]);
  await openQa(page, s.dina.email, s.teamId);

  await page.getByLabel("Status of BILL-2145 Dev").selectOption("Done");
  await page.getByLabel("Actual hours for BILL-2146 Dev").fill("-1");
  await expect(page.getByText("2 unsaved changes")).toBeVisible();
  await page.getByRole("button", { name: "Save all" }).click();
  await expect(page.getByText("Actual hours must be 0 or more. Fix the highlighted field, then save.")).toBeVisible();
  await expect(page.getByLabel("Actual hours for BILL-2146 Dev")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Status of BILL-2145 Dev")).toHaveValue("Done");
  await expect(page.getByText("2 unsaved changes")).toBeVisible();
  expect(await task(ids["BILL-2145"])).toEqual({ status: "To Do", actual: null });
  expect(await task(ids["BILL-2146"])).toEqual({ status: "To Do", actual: null });

  await page.getByLabel("Actual hours for BILL-2146 Dev").fill("3");
  await page.getByRole("button", { name: "Save all" }).click();
  await expect(page.getByText("Changes saved: 2 tasks.")).toBeVisible();
  expect(await task(ids["BILL-2145"])).toEqual({ status: "Done", actual: null });
  expect(await task(ids["BILL-2146"])).toEqual({ status: "To Do", actual: 3 });
  noErrors();
});
