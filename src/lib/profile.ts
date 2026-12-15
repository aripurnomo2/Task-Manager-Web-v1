import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTH_COPY } from "./auth";
import { UserError } from "./errors";

export type Profile = { id: string; displayName: string; email: string };

export async function getProfile(db: SupabaseClient): Promise<Profile> {
  const { data: sess } = await db.auth.getSession();
  const id = sess.session?.user.id;
  if (!id) throw new UserError("Sign in to continue.");
  const { data, error } = await db.from("profiles").select("id, display_name, email").eq("id", id).single();
  if (error) throw error;
  return { id: data.id, displayName: data.display_name, email: data.email };
}

export async function updateDisplayName(db: SupabaseClient, name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) throw new UserError(AUTH_COPY.blankName);
  const { data: sess } = await db.auth.getSession();
  const id = sess.session?.user.id;
  if (!id) throw new UserError("Sign in to continue.");
  const { error } = await db.from("profiles").update({ display_name: clean }).eq("id", id);
  if (error) throw error;
}
