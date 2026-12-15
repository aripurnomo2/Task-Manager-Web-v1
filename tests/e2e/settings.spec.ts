import { expect, test, type Page } from "@playwright/test";
import { createAccount, signInUi, uniqueEmail, watchConsole } from "./support";

async function openSettings(page: Page, email: string) {
  await signInUi(page, email, "password-123");
  await page.getByLabel("Team name").fill("Billing QA");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("heading", { level: 1, name: "Settings" }).waitFor();
}

test("name and theme survive a reload", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openSettings(page, email);

  await page.getByLabel("Name").fill("Dina Renamed");
  await page.getByRole("radio", { name: "Dark" }).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByLabel("Name")).toHaveValue("Dina Renamed");
  await expect(page.getByRole("complementary", { name: "Team and navigation" })).toContainText("Dina Renamed");
  noErrors();
});

test("a changed password works on the next sign in, and the theme resets after sign out", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openSettings(page, email);

  await page.getByLabel("Current password").fill("password-123");
  await page.getByLabel("New password").fill("new-password-456");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByText("Password changed.")).toBeVisible();
  await expect(page.getByLabel("Current password")).toHaveValue("");

  await page.getByRole("radio", { name: "Dark" }).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", /.+/);

  await signInUi(page, email, "new-password-456");
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  noErrors();
});

test("unsaved edits ask before leaving", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openSettings(page, email);

  await page.getByLabel("Name").fill("Dina Edited");
  const dashboard = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Dashboard" });
  await dashboard.click();
  const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Dina Edited");

  await dashboard.click();
  await page.getByRole("button", { name: "Discard and leave" }).click();
  await page.getByRole("heading", { level: 1, name: "Dashboard" }).waitFor();
  noErrors();
});

test("Choose a team greets with the renamed name", async ({ page }) => {
  const noErrors = watchConsole(page);
  const email = uniqueEmail("dina");
  await createAccount(email, "password-123", "Dina Test");
  await openSettings(page, email);

  await page.getByLabel("Name").fill("Dina Renamed");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  await page.getByRole("link", { name: "Switch team" }).click();
  await expect(page.getByText("Signed in as Dina Renamed.")).toBeVisible();
  noErrors();
});
