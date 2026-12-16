import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError } from "./errors";
import type { Project, Track } from "./planning";

export type Env = "Created" | "Dev" | "Prod";
export type Status = "To Do" | "In Progress" | "Done" | "Blocked" | "Pending";
export type Priority = "Low" | "Medium" | "High";
export const STATUSES: Status[] = ["To Do", "In Progress", "Done", "Blocked", "Pending"];
export const PRIORITIES: Priority[] = ["High", "Medium", "Low"];
export const ENVS: Env[] = ["Created", "Dev", "Prod"];
export const OWN_ONLY = "You can only edit your own tasks in open sprints.";

export type Task = {
  id: string; sprintId: string; track: Track; ownerId: string;
  ticketId: string | null; ticketCode: string | null; ticketTitle: string | null; ticketUrl: string | null;
  projectId: string | null; projectName: string | null; isOffDay: boolean;
  environment: Env | null; priority: Priority | null; status: Status | null;
  startDate: string | null; endDate: string | null; estHours: number | null; actualHours: number | null;
  links: string[]; notes: string | null; createdAt: string;
};
export type Owner = { memberId: string; name: string; isYou: boolean; isMember: boolean; active: boolean };
export type ProjectDetail = Project & { prefixes: string[]; active: boolean };
export type TaskInput = {
  ticketCode: string | null; title: string | null; url: string | null; sprintId: string; track: Track;
  projectId: string; environment: Env | null; priority: Priority; status: Status;
  startDate: string | null; endDate: string | null; estHours: number | null; actualHours: number | null;
  links: string[]; notes: string | null;
};
export type TicketPrefill = {
  code: string; title: string | null; url: string | null; track: Track | null; projectId: string | null; taskCount: number;
};
export type InlineEdit = { id: string; status?: Status | null; actualHours?: number | null };

const PAGE = 1000;

type TaskRow = {
  id: string; sprint_id: string; track: Track; owner_id: string; ticket_id: string | null; project_id: string | null;
  environment: Env | null; priority: Priority | null; status: Status | null;
  start_date: string | null; end_date: string | null; est_hours: number | string | null; actual_hours: number | string | null;
  links: string[] | null; notes: string | null; created_at: string;
  tickets: { code: string; title: string | null; url: string | null } | null;
  projects: { name: string } | null;
};

const TASK_COLUMNS =
  "id, sprint_id, track, owner_id, ticket_id, project_id, environment, priority, status, start_date, end_date, est_hours, actual_hours, links, notes, created_at, tickets(code, title, url), projects(name)";

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

function toTask(r: TaskRow): Task {
  return {
    id: r.id, sprintId: r.sprint_id, track: r.track, ownerId: r.owner_id,
    ticketId: r.ticket_id, ticketCode: r.tickets?.code ?? null, ticketTitle: r.tickets?.title ?? null, ticketUrl: r.tickets?.url ?? null,
    projectId: r.project_id, projectName: r.projects?.name ?? null, isOffDay: (r.projects?.name ?? "").toLowerCase() === "offday",
    environment: r.environment, priority: r.priority, status: r.status,
    startDate: r.start_date, endDate: r.end_date, estHours: num(r.est_hours), actualHours: num(r.actual_hours),
    links: r.links ?? [], notes: r.notes, createdAt: r.created_at,
  };
}

// Reads every page (the API returns at most 1000 rows per request), newest first.
async function readTasks(
  db: SupabaseClient,
  teamId: string,
  f: { sprintIds?: string[]; track?: Track; ownerId?: string; ticketId?: string },
): Promise<Task[]> {
  const out: Task[] = [];
  for (let from = 0; ; from += PAGE) {
    let b = db.from("work_entries").select(TASK_COLUMNS).eq("team_id", teamId);
    if (f.sprintIds) b = b.in("sprint_id", f.sprintIds);
    if (f.track) b = b.eq("track", f.track);
    if (f.ownerId) b = b.eq("owner_id", f.ownerId);
    if (f.ticketId) b = b.eq("ticket_id", f.ticketId);
    const q = b
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + PAGE - 1);
    const { data, error } = await q;
    if (error) throw error;
    const page = (data ?? []) as unknown as TaskRow[];
    out.push(...page.map(toTask));
    if (page.length < PAGE) return out;
  }
}

export async function listTasks(
  db: SupabaseClient,
  teamId: string,
  q: { sprintIds: string[]; track?: Track; ownerId?: string },
): Promise<Task[]> {
  if (!q.sprintIds.length) return [];
  return readTasks(db, teamId, q);
}

export async function listOwners(db: SupabaseClient, teamId: string): Promise<Owner[]> {
  const { data: session } = await db.auth.getSession();
  const me = session.session?.user.id ?? null;
  const { data, error } = await db
    .from("team_members")
    .select("id, name, profile_id, is_member, active, profiles!team_members_profile_id_fkey(display_name)")
    .eq("team_id", teamId);
  if (error) throw error;
  type Row = { id: string; name: string; profile_id: string | null; is_member: boolean; active: boolean; profiles: { display_name: string } | null };
  return ((data ?? []) as unknown as Row[])
    .map((r) => ({
      memberId: r.id,
      name: r.profiles?.display_name ?? r.name,
      isYou: !!me && r.profile_id === me,
      isMember: r.is_member,
      active: r.active,
    }))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export async function listProjectDetails(db: SupabaseClient, teamId: string): Promise<ProjectDetail[]> {
  const { data, error } = await db.from("projects").select("id, name, tracks, ticket_prefixes, active").eq("team_id", teamId);
  if (error) throw error;
  return (data ?? [])
    .map((r) => ({
      id: r.id as string, name: r.name as string, tracks: r.tracks as Track[],
      prefixes: (r.ticket_prefixes ?? []) as string[], active: r.active as boolean,
    }))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

// Case-insensitive exact match: escape the characters ilike treats as wildcards.
const exactPattern = (code: string) => code.replace(/[\\%_]/g, "\\$&");

async function findTicket(db: SupabaseClient, teamId: string, code: string) {
  const { data, error } = await db
    .from("tickets")
    .select("id, code, title, url")
    .eq("team_id", teamId)
    .ilike("code", exactPattern(code.trim()))
    .limit(1);
  if (error) throw error;
  const t = data?.[0];
  return t ? { id: t.id as string, code: t.code as string, title: (t.title ?? null) as string | null, url: (t.url ?? null) as string | null } : null;
}

export async function getTicket(db: SupabaseClient, teamId: string, code: string) {
  const t = await findTicket(db, teamId, code);
  if (!t) return null;
  const tasks = await readTasks(db, teamId, { ticketId: t.id });
  return { ...t, tasks };
}

export async function ticketPrefill(db: SupabaseClient, teamId: string, code: string): Promise<TicketPrefill | null> {
  const t = await getTicket(db, teamId, code);
  if (!t) return null;
  const last = t.tasks.find((x) => !x.isOffDay);
  return {
    code: t.code, title: t.title, url: t.url,
    track: last?.track ?? null, projectId: last?.projectId ?? null, taskCount: t.tasks.length,
  };
}

function ownOnly(error: { code?: string } | null): never | void {
  if (!error) return;
  if (error.code === "42501") throw new UserError(OWN_ONLY);
  throw error;
}

export async function saveTask(db: SupabaseClient, teamId: string, id: string | null, input: TaskInput): Promise<string> {
  const { data, error } = await db.rpc("save_task", {
    p_team: teamId,
    p_id: id,
    p_task: {
      ticket_code: input.ticketCode, title: input.title, url: input.url, sprint_id: input.sprintId, track: input.track,
      project_id: input.projectId, environment: input.environment, priority: input.priority, status: input.status,
      start_date: input.startDate, end_date: input.endDate, est_hours: input.estHours, actual_hours: input.actualHours,
      links: input.links, notes: input.notes,
    },
  });
  ownOnly(error);
  return data as string;
}

export async function deleteTask(db: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await db.from("work_entries").delete().eq("id", id).select("id");
  ownOnly(error);
  if (!data?.length) throw new UserError(OWN_ONLY);
}

export async function saveInlineEdits(db: SupabaseClient, edits: InlineEdit[]): Promise<number> {
  const payload = edits.map((e) => ({
    id: e.id,
    ...(e.status !== undefined ? { status: e.status } : {}),
    ...(e.actualHours !== undefined ? { actual_hours: e.actualHours } : {}),
  }));
  const { data, error } = await db.rpc("save_inline_edits", { p_edits: payload });
  ownOnly(error);
  return Number(data);
}
