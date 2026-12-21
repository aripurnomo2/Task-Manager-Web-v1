import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createAccount, serviceClient, signInUi, uniqueEmail, watchConsole } from "./support";

const ALL_ITEMS = ["Dashboard", "My work", "QA tasks", "Automation", "Capacity", "Export", "Sprints", "Team", "Settings"];

async function signedIn(email: string): Promise<SupabaseClient> {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await db.auth.signInWithPassword({ email, password: "password-123" });
  if (login.error) throw login.error;
  return db;
}

/** An admin-and-member who owns a team, plus a second account that joined it as a plain member. */
async function teamWithMember() {
  const adminEmail = uniqueEmail("admin");
  await createAccount(adminEmail, "password-123", "Admin One");
  const admin = await signedIn(adminEmail);
  const team = await admin.rpc("create_team", { p_name: "Billing QA" });
  if (team.error) throw team.error;

  const memberEmail = uniqueEmail("member");
  const memberId = await createAccount(memberEmail, "password-123", "Member Two");
  const invite = await admin.rpc("create_invite", { p_team: team.data, p_name: "Member Two", p_email: memberEmail });
  if (invite.error) throw invite.error;
  const member = await signedIn(memberEmail);
  const accepted = await member.rpc("accept_invite", { p_code: invite.data });
  if (accepted.error) throw accepted.error;
  return { teamId: team.data as string, adminEmail, memberEmail, memberId };
}

// Retrying assertion: the shell may still be loading when the URL changes.
const expectItems = (page: import("@playwright/test").Page, items: string[]) =>
  expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText(items);

test("an admin and member sees every item, and the current one is marked", async ({ page }) => {
  const noErrors = watchConsole(page);
  const { teamId, adminEmail } = await teamWithMember();
  await signInUi(page, adminEmail, "password-123");
  await expect(page).toHaveURL(new RegExp(`/t/${teamId}$`));
  await expectItems(page, ALL_ITEMS);
  await expect(page.getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Progress of the whole team, for each type of work in its own sprint.")).toBeVisible();

  await page.getByRole("link", { name: "Export" }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${teamId}/export$`));
  await expect(page.getByRole("heading", { level: 1, name: "Export" })).toBeVisible();
  await expect(page.getByText("Download tasks or capacity as a CSV or Excel file.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Export" })).toHaveAttribute("aria-current", "page");
  noErrors();
});

test("a member without admin access does not see Sprints", async ({ page }) => {
  const noErrors = watchConsole(page);
  const { memberEmail } = await teamWithMember();
  await signInUi(page, memberEmail, "password-123");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
  await expectItems(page, ALL_ITEMS.filter((item) => item !== "Sprints"));
  noErrors();
});

test("a removed member who reloads the team lands on Choose a team with a message", async ({ page }) => {
  const noErrors = watchConsole(page);
  const { teamId, memberEmail, memberId } = await teamWithMember();
  await signInUi(page, memberEmail, "password-123");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

  const removed = await serviceClient().from("team_members").update({ active: false }).eq("team_id", teamId).eq("profile_id", memberId);
  if (removed.error) throw removed.error;
  await page.reload();
  await expect(page).toHaveURL(/\/teams$/);
  await expect(page.getByText("You no longer have access to that team.")).toBeVisible();
  noErrors();
});

test("the drawer opens, closes with Escape and closes when a link is followed at 390 px", async ({ page }) => {
  const noErrors = watchConsole(page);
  await page.setViewportSize({ width: 390, height: 844 });
  const { adminEmail, teamId } = await teamWithMember();
  await signInUi(page, adminEmail, "password-123");
  await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();

  const menu = page.getByRole("button", { name: "Menu", exact: true });
  const side = page.getByRole("complementary", { name: "Team and navigation" });
  await expect(side).toBeHidden();
  await menu.click();
  await expect(side).toBeVisible();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(side).toBeHidden();
  await expect(menu).toBeFocused();

  await menu.click();
  await side.getByRole("link", { name: "Export" }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${teamId}/export$`));
  await expect(side).toBeHidden();
  noErrors();
});

for (const opened of [false, true]) {
  test(`narrowing the window hides the closed drawer at once${opened ? " after it was opened and closed" : ""}`, async ({ page }) => {
    const noErrors = watchConsole(page);
    const { adminEmail } = await teamWithMember();
    if (opened) {
      await page.setViewportSize({ width: 390, height: 844 });
    } else {
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await signInUi(page, adminEmail, "password-123");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    const side = page.getByRole("complementary", { name: "Team and navigation" });
    if (opened) {
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await expect(side).toBeVisible();
      await page.keyboard.press("Escape");
      // The slide class goes away once the 0.2 s slide has run.
      await expect(page.locator("#sidebar")).not.toHaveClass(/slide/);
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await expect(side).toBeVisible();
    await page.setViewportSize({ width: 768, height: 900 });
    // Read at once, no retrying: a transition still running would show the drawer partly on the page.
    const now = await page.locator("#sidebar").evaluate((el) => ({
      right: el.getBoundingClientRect().right,
      visibility: getComputedStyle(el).visibility,
    }));
    expect(now).toEqual({ right: expect.any(Number), visibility: "hidden" });
    expect(now.right).toBeLessThanOrEqual(0);
    noErrors();
  });
}

test("narrowing right after following a sidebar link at 1440 px does not show the drawer", async ({ page }) => {
  const noErrors = watchConsole(page);
  const { adminEmail, teamId } = await teamWithMember();
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInUi(page, adminEmail, "password-123");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Capacity" }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${teamId}/capacity$`));
  await page.setViewportSize({ width: 768, height: 900 });
  const now = await page.locator("#sidebar").evaluate((el) => ({
    right: el.getBoundingClientRect().right,
    visibility: getComputedStyle(el).visibility,
  }));
  expect(now.visibility).toBe("hidden");
  expect(now.right).toBeLessThanOrEqual(0);
  noErrors();
});
