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

export async function seedTicket(teamId: string, createdBy: string, code: string): Promise<string> {
  const { data, error } = await service
    .from("tickets")
    .insert({ team_id: teamId, code, title: code, created_by: createdBy })
    .select("id")
    .single();
  if (error) throw new Error(`seedTicket failed: ${error.code} ${error.message}`);
  return data.id as string;
}

export async function seedEntry(o: Record<string, unknown>): Promise<string> {
  const { data, error } = await service.from("work_entries").insert(o).select("id").single();
  if (error) throw new Error(`seedEntry failed: ${error.code} ${error.message}`);
  return data.id as string;
}

export type World = {
  a: TestUser; b: TestUser; d: TestUser; c: TestUser;
  team: string; otherTeam: string;
  mA: string; mB: string; mD: string;
  sprint: string; closedSprint: string; autoSprint: string; otherSprint: string;
  general: string; offDay: string; autoTest: string;
  ticket: string;
};

// Fresh users and teams on every call, so test files stay independent.
export async function world(): Promise<World> {
  const [a, b, d, c] = await Promise.all([newUser("wa"), newUser("wb"), newUser("wd"), newUser("wc")]);
  const team = await seedTeam(a, "Team One");
  const otherTeam = await seedTeam(c, "Team Two");
  const mA = (await rows(service.from("team_members").select("id").eq("team_id", team).eq("profile_id", a.id)))[0].id as string;
  const mB = await seedMember(team, { user: b, name: "Budi" });
  const mD = await seedMember(team, { user: d, name: "Dewi", admin: true, member: false });
  const sprint = await seedSprint(team, { name: "Sprint7", start: "2026-12-01", end: "2026-12-31", active: true });
  const closedSprint = await seedSprint(team, { name: "Sprint6", start: "2026-11-01", end: "2026-11-30", closed: true });
  const autoSprint = await seedSprint(team, { track: "automation", name: "Sprint8", start: "2026-12-14", end: "2026-12-18", active: true });
  const otherSprint = await seedSprint(otherTeam, { name: "Sprint7", start: "2026-12-01", end: "2026-12-31", active: true });
  const [general, offDay, autoTest] = await Promise.all([
    projectId(team, "General"), projectId(team, "OffDay"), projectId(team, "Automation Test"),
  ]);
  const ticket = await seedTicket(team, mA, "BILL-2145");
  return { a, b, d, c, team, otherTeam, mA, mB, mD, sprint, closedSprint, autoSprint, otherSprint, general, offDay, autoTest, ticket };
}

export function draft(w: World, over: object = {}) {
  return {
    team_id: w.team, ticket_id: w.ticket, sprint_id: w.sprint, owner_id: w.mA, track: "qa",
    project_id: w.general, environment: "Dev", status: "To Do", ...over,
  };
}
