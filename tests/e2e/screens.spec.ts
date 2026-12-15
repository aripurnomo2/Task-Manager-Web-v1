import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createAccount, shoot, signInUi, uniqueEmail, watchConsole } from "./support";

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
