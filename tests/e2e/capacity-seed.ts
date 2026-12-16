import { createClient } from "@supabase/supabase-js";
import { createAccount, serviceClient, uniqueEmail } from "./support";
import { MONTHS, day, iso, monthEnd, monthStart, one, secondWeek } from "./dashboard-seed";

/** "YYYY-MM-01" and "December 2026" for this month (0) or last month (-1), in the machine's local time like the browser. */
export const monthKey = (offset: number) => iso(monthStart(offset));
export const monthName = (offset: number) => { const d = monthStart(offset); return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
/** Monday to Friday in the month: the default working days of a new row. */
export function weekdays(offset: number): number {
  let n = 0;
  for (let d = monthStart(offset); d <= monthEnd(offset); d = day(d, 1)) if (d.getDay() % 6 !== 0) n += 1;
  return n;
}
/** The app's hours text: at most one decimal. */
export const h = (n: number) => String(Math.round(n * 10) / 10);
export const pct = (x: number) => `${Math.round(x * 100)}%`;

export type CapacityTeam = {
  teamId: string; dina: string; eka: string; fajar: string;
  dinaEmail: string; ekaEmail: string; gitaEmail: string; sprints: Record<string, string>;
};

/**
 * "Billing QA": Dina (admin and member, makes the team), Eka and Fajar (members), Gita (admin only).
 * Last month: Sprint1 and AutoSprint1, both closed, with a row for Dina and Eka. This month: Sprint2 (open, active)
 * and AutoSprint2 (closed), so Sprint2 is the month's last open sprint. Tasks this month for Dina (148 h actual),
 * Eka (175 h) and Fajar (no capacity row). `rows` picks who has a row this month: Dina 8 h a day with 2 leave days,
 * Eka 7 h a day.
 */
export async function seedCapacityTeam(o: { rows: "none" | "dina" | "both" }): Promise<CapacityTeam> {
  const dinaEmail = uniqueEmail("dina");
  await createAccount(dinaEmail, "password-123", "Dina Test");
  const anon = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await anon.auth.signInWithPassword({ email: dinaEmail, password: "password-123" });
  if (login.error) throw login.error;
  const made = await anon.rpc("create_team", { p_name: "Billing QA" });
  if (made.error) throw made.error;
  const teamId = made.data as string;
  const db = serviceClient();

  const person = async (tag: string, name: string, access: { is_admin: boolean; is_member: boolean }) => {
    const email = uniqueEmail(tag);
    const profile = await createAccount(email, "password-123", name);
    const id = (await one(db.from("team_members").insert({ team_id: teamId, profile_id: profile, name, ...access }).select("id").single<{ id: string }>())).id;
    return { email, id };
  };
  const eka = await person("eka", "Eka Putra", { is_admin: false, is_member: true });
  const fajar = await person("fajar", "Fajar Test", { is_admin: false, is_member: true });
  const gita = await person("gita", "Gita Admin", { is_admin: true, is_member: false });
  const dina = (await one(db.from("team_members").select("id").eq("team_id", teamId).eq("profile_id", login.data.user!.id).single<{ id: string }>())).id;

  const closed = new Date().toISOString();
  const [a1Start, a1End] = secondWeek(-1);
  const [a2Start, a2End] = secondWeek(0);
  const sprints = await one(db.from("sprints").insert([
    { team_id: teamId, track: "qa", name: "Sprint1", start_date: iso(monthStart(-1)), end_date: iso(monthEnd(-1)), default_working_days: weekdays(-1), closed_at: closed },
    { team_id: teamId, track: "automation", name: "AutoSprint1", start_date: a1Start, end_date: a1End, default_working_days: 5, closed_at: closed },
    { team_id: teamId, track: "qa", name: "Sprint2", start_date: iso(monthStart(0)), end_date: iso(monthEnd(0)), default_working_days: weekdays(0) },
    { team_id: teamId, track: "automation", name: "AutoSprint2", start_date: a2Start, end_date: a2End, default_working_days: 5, closed_at: closed },
  ]).select("id, name"));
  const sprint = Object.fromEntries(sprints.map((s: { id: string; name: string }) => [s.name, s.id])) as Record<string, string>;

  const projects = await one(db.from("projects").select("id, name").eq("team_id", teamId));
  const project = (name: string) => projects.find((p: { name: string }) => p.name === name)!.id;
  const tickets = await one(db.from("tickets").insert([
    { team_id: teamId, code: "BILL-2145", title: "Invoice rounding on partial refunds" },
    { team_id: teamId, code: "BILL-2146", title: "Refund email shows the wrong currency" },
    { team_id: teamId, code: "AUTO-100", title: "Login regression suite" },
  ]).select("id, code"));
  const ticket = (code: string) => tickets.find((t: { code: string }) => t.code === code)!.id;
  const qa = (o: Record<string, unknown>) => ({ team_id: teamId, track: "qa", sprint_id: sprint.Sprint2, project_id: project("General"), environment: "Dev", priority: "Medium", ...o });
  const auto = (o: Record<string, unknown>) => ({ team_id: teamId, track: "automation", sprint_id: sprint.AutoSprint2, project_id: project("Automation Test"), environment: "Dev", priority: "Medium", ...o });
  await one(db.from("work_entries").insert([
    qa({ owner_id: dina, ticket_id: ticket("BILL-2145"), status: "Done", est_hours: 150, actual_hours: 140 }),
    auto({ owner_id: dina, ticket_id: ticket("AUTO-100"), status: "Done", est_hours: 10, actual_hours: 8 }),
    qa({ owner_id: eka.id, ticket_id: ticket("BILL-2146"), status: "In Progress", est_hours: 180, actual_hours: 175 }),
    qa({ owner_id: fajar.id, ticket_id: ticket("BILL-2146"), environment: "Prod", status: "To Do", est_hours: 6 }),
    qa({ owner_id: dina, sprint_id: sprint.Sprint1, ticket_id: ticket("BILL-2145"), status: "Done", est_hours: 20, actual_hours: 18 }),
    auto({ owner_id: eka.id, sprint_id: sprint.AutoSprint1, ticket_id: ticket("AUTO-100"), status: "Done", est_hours: 8, actual_hours: 8 }),
  ], { defaultToNull: false }).select("id"));

  const cap = (member: string, offset: number, hoursPerDay: number, leave: number) =>
    ({ team_id: teamId, month: monthKey(offset), member_id: member, working_days: weekdays(offset), hours_per_day: hoursPerDay, leave_days: leave });
  const rows = [cap(dina, -1, 8, 1), cap(eka.id, -1, 7, 0)];
  if (o.rows !== "none") rows.push(cap(dina, 0, 8, 2));
  if (o.rows === "both") rows.push(cap(eka.id, 0, 7, 0));
  await one(db.from("capacity").insert(rows).select("member_id"));

  return { teamId, dina, eka: eka.id, fajar: fajar.id, dinaEmail, ekaEmail: eka.email, gitaEmail: gita.email, sprints: sprint };
}
