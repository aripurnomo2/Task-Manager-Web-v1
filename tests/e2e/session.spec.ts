import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createAccount, serviceClient, signInUi, uniqueEmail, watchConsole } from "./support";

async function signedIn(email: string): Promise<SupabaseClient> {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await db.auth.signInWithPassword({ email, password: "password-123" });
  if (login.error) throw login.error;
  return db;
}

async function adminWithTeam(teamName: string) {
  const email = uniqueEmail("admin");
  await createAccount(email, "password-123", "Admin One");
  const db = await signedIn(email);
  const team = await db.rpc("create_team", { p_name: teamName });
  if (team.error) throw team.error;
  return { db, email, teamId: team.data as string };
}

test("signing out in one tab sends a second tab to Sign in on its next navigation", async ({ context, page }) => {
  const email = uniqueEmail("tabs");
  await createAccount(email, "password-123", "Two Tabs");
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(/\/teams$/);

  const other = await context.newPage();
  await other.goto("/teams");
  await other.getByRole("button", { name: "Sign out" }).click();
  await expect(other).toHaveURL(/\/sign-in$/);

  await page.goto("/teams");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a session survives a reload", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("reload");
  await createAccount(email, "password-123", "Reloader");
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(/\/teams$/);
  await page.reload();
  await expect(page).toHaveURL(/\/teams$/);
  await expect(page.getByRole("heading", { name: "Choose a team" })).toBeVisible();
  noErrors();
});

test("an old link to a team the user is not in goes to Choose a team with a message", async ({ page }) => {
  const noErrors = watchConsole(page);
  const stranger = await adminWithTeam("Other QA");
  const email = uniqueEmail("outsider");
  await createAccount(email, "password-123", "Outsider");
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(/\/teams$/);
  await page.goto(`/t/${stranger.teamId}`);
  await expect(page).toHaveURL(/\/teams$/);
  await expect(page.getByText("You no longer have access to that team.")).toBeVisible();
  noErrors();
});

test("a pasted invite code with spaces and lower case finds the invitation", async ({ page }) => {
  const noErrors = watchConsole(page);
  const invitee = uniqueEmail("dina");
  const { db, teamId } = await adminWithTeam("Billing QA");
  const invite = await db.rpc("create_invite", { p_team: teamId, p_name: "Dina", p_email: invitee });
  if (invite.error) throw invite.error;
  await createAccount(invitee, "password-123", "Dina Test");
  await signInUi(page, invitee, "password-123");
  await expect(page).toHaveURL(/\/teams$/);

  const messy = String(invite.data).toLowerCase().replace(/(.{4})/g, "$1 ").trim();
  await page.getByLabel("Invite link or code").fill(messy);
  await page.getByRole("button", { name: "Find invitation" }).click();
  await expect(page.getByText("Invited as member")).toBeVisible();
  await expect(page.getByRole("button", { name: "Join team" })).toBeVisible();
  noErrors();
});

test("double-clicking Create team makes exactly one team", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("twice");
  const userId = await createAccount(email, "password-123", "Double Clicker");
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(/\/teams$/);
  let createRequests = 0;
  page.on("request", (req) => { if (req.url().includes("/rpc/create_team")) createRequests += 1; });
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).dblclick();
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  await page.waitForLoadState("networkidle");
  expect(createRequests).toBe(1);
  // Hold the count over a short window so a late second request would still be caught.
  const db = serviceClient();
  let max = 0;
  for (let i = 0; i < 5; i++) {
    const rows = await db.from("team_members").select("team_id").eq("profile_id", userId);
    if (rows.error) throw rows.error;
    max = Math.max(max, rows.data.length);
    await page.waitForTimeout(100);
  }
  expect(max).toBe(1);
  noErrors();
});

test("Sign out still ends the session on this device when the server cannot be reached", async ({ page }) => {
  const email = uniqueEmail("offline");
  await createAccount(email, "password-123", "Off Line");
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();

  await page.route("**/auth/v1/logout**", (route) => route.abort());
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  // Read once: a retrying assertion would pass as soon as the toast times out.
  await page.waitForTimeout(500);
  expect(await page.locator(".toast-region").innerText()).toBe("");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});
