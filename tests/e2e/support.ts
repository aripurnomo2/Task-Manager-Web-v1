import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

const WIDTHS = [1440, 768, 390] as const;
const THEMES = ["light", "dark"] as const;

export function serviceClient(): SupabaseClient {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function uniqueEmail(tag: string): string {
  return `${tag}-${randomUUID().slice(0, 8)}@example.com`;
}

/** Creates a confirmed account with the service role and returns its user id. */
export async function createAccount(email: string, password: string, name: string): Promise<string> {
  const { data, error } = await serviceClient().auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { name },
  });
  if (error) throw error;
  return data.user.id;
}

export async function signInUi(page: Page, email: string, password: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Fails the test when the app logs a console error or throws. Call before navigating. `allowed` lists message texts and request URLs a test provokes on purpose (the browser logs every failed request). */
export function watchConsole(page: Page, allowed: { text: string; url: string }[] = []): () => void {
  const problems: string[] = [];
  // The browser logs a rejected sign-in (HTTP 400 from the token endpoint) as a console error; the page already shows that to the user.
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const expected = msg.text().includes("status of 400") && msg.location().url.includes("/auth/v1/token");
    if (!expected && !allowed.some((a) => msg.text().includes(a.text) && msg.location().url.includes(a.url))) problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  return () => expect(problems, "console errors").toEqual([]);
}

/** Saves test-results/screens/<name>-<width>-<theme>.png for 1440, 768 and 390 px in light and dark. */
export async function shoot(page: Page, name: string) {
  const original = page.viewportSize();
  for (const width of WIDTHS) {
    for (const colorScheme of THEMES) {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      // Earlier clicks may have scrolled the page; a sticky header would then land mid-sheet.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
      await page.screenshot({ path: `test-results/screens/${name}-${width}-${colorScheme}.png`, fullPage: true });
    }
  }
  if (original) await page.setViewportSize(original);
  await page.emulateMedia({ colorScheme: "light" });
}
