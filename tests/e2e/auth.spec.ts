import { expect, test } from "@playwright/test";
import { createAccount, signInUi, uniqueEmail, watchConsole } from "./support";

test("creates an account through the form and lands on Choose a team", async ({ page }) => {
  const noErrors = watchConsole(page);
  await page.goto("/create-account");
  await page.getByLabel("Name").fill("Dina Test");
  await page.getByLabel("Work email").fill(uniqueEmail("signup"));
  await page.getByLabel("Password", { exact: true }).fill("password-123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/teams$/);
  noErrors();
});

test("a wrong password shows the shared message", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("wrong");
  await createAccount(email, "password-123", "Wrong Pass");
  await signInUi(page, email, "not-the-password");
  await expect(page.getByRole("alert").filter({ hasText: "Email or password is not right." })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
  noErrors();
});

test("signing in with a valid account leaves Sign in", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("ok");
  await createAccount(email, "password-123", "Valid User");
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(/\/teams$/);
  noErrors();
});

test("a session that vanishes sends the visitor to Sign in", async ({ page }) => {
  const email = uniqueEmail("stale");
  await createAccount(email, "password-123", "Stale Session");
  await signInUi(page, email, "password-123");
  await expect(page).toHaveURL(/\/teams$/);
  await page.evaluate(() => localStorage.clear());
  await page.goto("/teams");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("an invite link reaches Sign in with the code kept", async ({ page }) => {
  await page.goto("/join/ab12-cd34-ef56");
  await expect(page).toHaveURL(/\/sign-in\?invite=AB12CD34EF56$/);
});

test("an unknown address shows Page not found", async ({ page }) => {
  await page.goto("/nowhere");
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
