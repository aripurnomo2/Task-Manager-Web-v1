import { createClient } from "@supabase/supabase-js";
import { createAccount, serviceClient, uniqueEmail } from "./support";

// Dates in the machine's local time, the same clock the browser uses for "today".
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const day = (base: Date, add: number) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + add);
export const monthStart = (offset: number) => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth() + offset, 1); };
export const monthEnd = (offset: number) => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth() + offset + 1, 0); };
/** Monday to Friday of the second week of a month, so the whole sprint counts toward that month. */
export function secondWeek(offset: number): [string, string] {
  const first = monthStart(offset);
  const monday = day(first, 7 + ((8 - first.getDay()) % 7));
  return [iso(monday), iso(day(monday, 4))];
}
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const lastMonthLabel = () => { const d = monthStart(-1); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };

export async function one<T>(q: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw error;
  return data as T;
}

export type DashboardTeam = { teamId: string; dina: string; eka: string; ekaEmail: string; dinaEmail: string; sprints: Record<string, string> };

/**
 * Dina (admin and member) makes "Billing QA"; Eka is a member. With `sprints`: QA Sprint1 last month (active, ended)
 * and Sprint2 this month; automation AutoSprint0 two months ago, AutoSprint1 last month and AutoSprint2 from today
 * for two weeks (active). With `tasks`: work in Sprint1, AutoSprint0, AutoSprint1 and AutoSprint2.
 */
export async function seedDashboardTeam(o: { sprints: boolean; tasks: boolean }): Promise<DashboardTeam> {
  const dinaEmail = uniqueEmail("dina");
  await createAccount(dinaEmail, "password-123", "Dina Test");
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await anon.auth.signInWithPassword({ email: dinaEmail, password: "password-123" });
  if (login.error) throw login.error;
  const made = await anon.rpc("create_team", { p_name: "Billing QA" });
  if (made.error) throw made.error;
  const teamId = made.data as string;
  const db = serviceClient();
  const ekaEmail = uniqueEmail("eka");
  const ekaProfile = await createAccount(ekaEmail, "password-123", "Eka Putra");
  const eka = (await one(db.from("team_members").insert({ team_id: teamId, profile_id: ekaProfile, name: "Eka Putra", is_admin: false, is_member: true }).select("id").single<{ id: string }>())).id;
  const dina = (await one(db.from("team_members").select("id").eq("team_id", teamId).eq("is_admin", true).single<{ id: string }>())).id;
  const team: DashboardTeam = { teamId, dina, eka, ekaEmail, dinaEmail, sprints: {} };
  if (!o.sprints) return team;

  const today = new Date();
  const [a0Start, a0End] = secondWeek(-2);
  const [a1Start, a1End] = secondWeek(-1);
  const sprints = await one(db.from("sprints").insert([
    { team_id: teamId, track: "qa", name: "Sprint1", start_date: iso(monthStart(-1)), end_date: iso(monthEnd(-1)), default_working_days: 21, is_active: true },
    { team_id: teamId, track: "qa", name: "Sprint2", start_date: iso(monthStart(0)), end_date: iso(monthEnd(0)), default_working_days: 21, is_active: false },
    { team_id: teamId, track: "automation", name: "AutoSprint0", start_date: a0Start, end_date: a0End, default_working_days: 5, is_active: false },
    { team_id: teamId, track: "automation", name: "AutoSprint1", start_date: a1Start, end_date: a1End, default_working_days: 5, is_active: false },
    { team_id: teamId, track: "automation", name: "AutoSprint2", start_date: iso(today), end_date: iso(day(today, 13)), default_working_days: 10, is_active: true },
  ]).select("id, name"));
  team.sprints = Object.fromEntries(sprints.map((s: { id: string; name: string }) => [s.name, s.id]));
  if (!o.tasks) return team;

  const sprint = (name: string) => team.sprints[name];
  const projects = await one(db.from("projects").insert([
    { team_id: teamId, name: "Billing", tracks: ["qa"], ticket_prefixes: ["BILL"] },
  ]).select("id, name"));
  const all = await one(db.from("projects").select("id, name").eq("team_id", teamId));
  const project = (name: string) => [...projects, ...all].find((p: { name: string }) => p.name === name)!.id;
  const tickets = await one(db.from("tickets").insert([
    { team_id: teamId, code: "BILL-2145", title: "Invoice rounding on partial refunds" },
    { team_id: teamId, code: "BILL-2146", title: "Refund email shows the wrong currency" },
    { team_id: teamId, code: "BILL-2147", title: "Coupon field keeps the old discount" },
    { team_id: teamId, code: "BILL-2148", title: "Receipt total misses the tax line" },
    { team_id: teamId, code: "AUTO-100", title: "Login regression suite" },
    { team_id: teamId, code: "AUTO-101", title: "Payment API smoke tests" },
    { team_id: teamId, code: "AUTO-102", title: "Checkout happy path script" },
    { team_id: teamId, code: "AUTO-109", title: "Old flaky report" },
  ]).select("id, code"));
  const ticket = (code: string) => tickets.find((t: { code: string }) => t.code === code)!.id;
  const qa = (o: Record<string, unknown>) => ({ team_id: teamId, track: "qa", sprint_id: sprint("Sprint1"), project_id: project("Billing"), environment: "Dev", priority: "Medium", ...o });
  const auto = (o: Record<string, unknown>) => ({ team_id: teamId, track: "automation", sprint_id: sprint("AutoSprint2"), project_id: project("Automation Test"), environment: "Dev", priority: "Medium", ...o });
  await one(db.from("work_entries").insert([
    qa({ owner_id: dina, ticket_id: ticket("BILL-2145"), status: "Done", est_hours: 4, actual_hours: 3 }),
    qa({ owner_id: eka, ticket_id: ticket("BILL-2146"), status: "Blocked", priority: "High", est_hours: 3, notes: "Waiting for the currency settings." }),
    qa({ owner_id: dina, ticket_id: ticket("BILL-2147"), status: "Done", est_hours: 2 }),
    qa({ owner_id: eka, ticket_id: ticket("BILL-2148"), status: "In Progress", est_hours: 1 }),
    qa({ owner_id: dina, sprint_id: sprint("Sprint2"), ticket_id: ticket("BILL-2148"), environment: "Prod", status: "To Do", est_hours: 2 }),
    auto({ owner_id: eka, sprint_id: sprint("AutoSprint0"), ticket_id: ticket("AUTO-109"), status: "Blocked" }),
    auto({ owner_id: eka, sprint_id: sprint("AutoSprint1"), ticket_id: ticket("AUTO-102"), status: "Pending", est_hours: 5 }),
    auto({ owner_id: dina, ticket_id: ticket("AUTO-100"), status: "Done", est_hours: 3 }),
    auto({ owner_id: eka, ticket_id: ticket("AUTO-101"), status: "Done", est_hours: 4, actual_hours: 4 }),
    auto({ owner_id: dina, ticket_id: ticket("AUTO-101"), environment: "Prod", status: "To Do", est_hours: 2 }),
    auto({ owner_id: eka, ticket_id: ticket("AUTO-100"), environment: "Prod", status: "In Progress", est_hours: 6, actual_hours: 1 }),
  ], { defaultToNull: false }).select("id"));
  return team;
}
