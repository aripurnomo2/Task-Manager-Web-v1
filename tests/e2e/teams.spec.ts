import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { createAccount, signInUi, uniqueEmail, watchConsole } from "./support";

async function adminWithInvite(inviteEmail: string, teamName = "Billing QA") {
  const email = uniqueEmail("admin");
  await createAccount(email, "password-123", "Admin One");
  const db: SupabaseClient = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await db.auth.signInWithPassword({ email, password: "password-123" });
  if (login.error) throw login.error;
  const team = await db.rpc("create_team", { p_name: teamName });
  if (team.error) throw team.error;
  const invite = await db.rpc("create_invite", { p_team: team.data, p_name: "Dina", p_email: inviteEmail });
  if (invite.error) throw invite.error;
  return { teamId: team.data as string, code: invite.data as string };
}

test("a new account creates a team and lands in it", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("creator");
  await createAccount(email, "password-123", "Creator");
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(/\/teams$/);
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]{36}$/);
  noErrors();
});

test("an invite link works from signed out through Create an account to Join team", async ({ page }) => {
  const noErrors = watchConsole(page);
  const invitee = uniqueEmail("dina");
  const { teamId, code } = await adminWithInvite(invitee);

  await page.goto(`/join/${code}`);
  await expect(page.getByText("You are invited to join")).toContainText("Billing QA");
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name").fill("Dina Test");
  await page.getByLabel("Work email").fill(invitee);
  await page.getByLabel("Password", { exact: true }).fill("password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/teams\?invite=/);
  await expect(page.getByText("Invited as member")).toBeVisible();
  await page.getByRole("button", { name: "Join team" }).click();
  await expect(page).toHaveURL(new RegExp(`/t/${teamId}$`));

  await page.goto(`/join/${code}`);
  await expect(page.getByText("This invite link was already used or cancelled.")).toBeVisible();
  noErrors();
});

test("another email sees the wrong-email text and no Join button", async ({ page }) => {
  const noErrors = watchConsole(page);
  const invitee = uniqueEmail("dina");
  const { code } = await adminWithInvite(invitee);
  const other = uniqueEmail("other");
  await createAccount(other, "password-123", "Other Person");
  await signInUi(page, other, "password-123");
  await expect(page).toHaveURL(/\/teams$/);
  await page.goto(`/join/${code}`);
  await expect(page.getByText(`This invite is for ${invitee}. Sign out and use that email to join.`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Join team" })).toHaveCount(0);
  noErrors();
});
