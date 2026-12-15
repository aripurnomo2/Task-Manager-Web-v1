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

export async function seedTeam(owner: TestUser, name = "Team One"): Promise<string> {
  const { data, error } = await owner.client.rpc("create_team", { p_name: name });
  if (error) throw new Error(`create_team failed: ${error.code} ${error.message}`);
  return data as string;
}

export async function seedMember(
  teamId: string,
  o: { user?: TestUser; name: string; admin?: boolean; member?: boolean; active?: boolean },
): Promise<string> {
  const { data, error } = await service
    .from("team_members")
    .insert({
      team_id: teamId,
      profile_id: o.user?.id ?? null,
      name: o.name,
      is_admin: o.admin ?? false,
      is_member: o.member ?? true,
      active: o.active ?? true,
    })
    .select("id")
    .single();
  if (error) throw new Error(`seedMember failed: ${error.code} ${error.message}`);
  return data.id as string;
}

export async function invite(
  admin: TestUser,
  teamId: string,
  o: { name: string; email: string; admin?: boolean; member?: boolean; memberId?: string },
): Promise<string> {
  const { data, error } = await admin.client.rpc("create_invite", {
    p_team: teamId,
    p_name: o.name,
    p_email: o.email,
    p_is_admin: o.admin ?? false,
    p_is_member: o.member ?? true,
    p_member: o.memberId ?? null,
  });
  if (error) throw new Error(`create_invite failed: ${error.code} ${error.message}`);
  return data as string;
}

export async function projectId(teamId: string, name: string): Promise<string> {
  const { data, error } = await service.from("projects").select("id").eq("team_id", teamId).eq("name", name).single();
  if (error) throw new Error(`projectId failed: ${error.code} ${error.message}`);
  return data.id as string;
}

export async function seedProject(
  teamId: string,
  o: { name: string; tracks?: ("qa" | "automation")[]; active?: boolean },
): Promise<string> {
  const { data, error } = await service
    .from("projects")
    .insert({ team_id: teamId, name: o.name, tracks: o.tracks ?? ["qa"], active: o.active ?? true })
    .select("id")
    .single();
  if (error) throw new Error(`seedProject failed: ${error.code} ${error.message}`);
  return data.id as string;
}

export async function seedSprint(
  teamId: string,
  o: { track?: "qa" | "automation"; name: string; start: string; end: string; active?: boolean; closed?: boolean },
): Promise<string> {
  const { data, error } = await service
    .from("sprints")
    .insert({
      team_id: teamId,
      track: o.track ?? "qa",
      name: o.name,
      start_date: o.start,
      end_date: o.end,
      default_working_days: 20,
      is_active: o.active ?? false,
      closed_at: o.closed ? new Date().toISOString() : null,
    })
    .select("id")
    .single();
  if (error) throw new Error(`seedSprint failed: ${error.code} ${error.message}`);
  return data.id as string;
}
