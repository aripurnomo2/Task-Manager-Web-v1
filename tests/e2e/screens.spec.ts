import { createClient } from "@supabase/supabase-js";
import { test } from "@playwright/test";
import { createAccount, shoot, uniqueEmail, watchConsole } from "./support";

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
