import type { SupabaseClient } from "@supabase/supabase-js";
import { friendlyError } from "./errors";

export type AuthResult = { ok: true } | { ok: false; message: string };

export const AUTH_COPY = {
  wrongLogin: "Email or password is not right.",
  alreadyRegistered: "An account with this email already exists. Sign in instead.",
  shortPassword: "Use at least 8 characters.",
  blankName: "Enter your name. It shows on your tasks.",
  badEmail: "Enter your email address.",
  rateLimited: "Too many attempts. Wait a few minutes and try again.",
  wrongCurrent: "Your current password is not right.",
  samePassword: "Use a new password that is different from your current one.",
} as const;

const fail = (message: string): AuthResult => ({ ok: false, message });

function authMessage(error: { code?: string; status?: number }): string {
  if (error.code === "invalid_credentials") return AUTH_COPY.wrongLogin;
  if (error.code === "user_already_exists" || error.code === "email_exists") return AUTH_COPY.alreadyRegistered;
  if (error.code === "same_password") return AUTH_COPY.samePassword;
  if (error.status === 429 || error.code === "over_request_rate_limit") return AUTH_COPY.rateLimited;
  return friendlyError(error);
}

async function attempt(run: () => PromiseLike<{ error: { code?: string; status?: number } | null }>): Promise<AuthResult> {
  try {
    const { error } = await run();
    return error ? fail(authMessage(error)) : { ok: true };
  } catch (e) {
    return fail(friendlyError(e));
  }
}

export function signIn(db: SupabaseClient, email: string, password: string): Promise<AuthResult> {
  return attempt(() => db.auth.signInWithPassword({ email: email.trim(), password }));
}

export async function signUp(db: SupabaseClient, name: string, email: string, password: string): Promise<AuthResult> {
  const cleanName = name.trim();
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanName) return fail(AUTH_COPY.blankName);
  if (!cleanEmail || !cleanEmail.includes("@")) return fail(AUTH_COPY.badEmail);
  if (password.length < 8) return fail(AUTH_COPY.shortPassword);
  return attempt(() =>
    db.auth.signUp({ email: cleanEmail, password, options: { data: { name: cleanName } } }),
  );
}

export async function changePassword(db: SupabaseClient, email: string, current: string, next: string): Promise<AuthResult> {
  if (next.length < 8) return fail(AUTH_COPY.shortPassword);
  try {
    const check = await db.auth.signInWithPassword({ email, password: current });
    if (check.error) {
      return fail(check.error.code === "invalid_credentials" ? AUTH_COPY.wrongCurrent : authMessage(check.error));
    }
  } catch (e) {
    return fail(friendlyError(e));
  }
  return attempt(() => db.auth.updateUser({ password: next }));
}

export async function signOut(db: SupabaseClient): Promise<void> {
  const { error } = await db.auth.signOut();
  if (!error) return;
  // The revoke request failed (offline): supabase-js keeps the session, so clear this device anyway.
  // The local scope removes the session before its own revoke request, so it can report the same
  // network error after it has already signed this device out; only a session that remains is a failure.
  const local = await db.auth.signOut({ scope: "local" });
  if (local.error && (await db.auth.getSession()).data.session) throw local.error;
}
