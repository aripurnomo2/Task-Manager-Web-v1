import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { inject } from "vitest";

export type TestUser = { id: string; email: string; client: SupabaseClient };

const url = inject("supabaseUrl");
const anonKey = inject("supabaseAnonKey");
const serviceKey = inject("supabaseServiceKey");
const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

// Service role key: only for preparing and inspecting data.
export const service: SupabaseClient = createClient(url, serviceKey, noSession);

export function anonClient(): SupabaseClient {
  return createClient(url, anonKey, noSession);
}

export function uniqueEmail(label: string): string {
  return `${label}-${randomBytes(4).toString("hex")}@example.com`;
}

export async function newUser(label: string, opts: { email?: string; name?: string | null } = {}): Promise<TestUser> {
  const email = opts.email ?? uniqueEmail(label);
  const name = opts.name === undefined ? label : opts.name;
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: "password-123",
    email_confirm: true,
    user_metadata: name === null ? {} : { name },
  });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  const client = anonClient();
  const signIn = await client.auth.signInWithPassword({ email, password: "password-123" });
  if (signIn.error) throw new Error(`signIn failed: ${signIn.error.message}`);
  return { id: data.user.id, email, client };
}

export async function rows(query: PromiseLike<{ data: any; error: any }>): Promise<any[]> {
  const { data, error } = await query;
  if (error) throw new Error(`query failed: ${error.code} ${error.message}`);
  return data ?? [];
}

export async function code(query: PromiseLike<{ error: any }>): Promise<string | null> {
  const { error } = await query;
  return error?.code ?? null;
}
