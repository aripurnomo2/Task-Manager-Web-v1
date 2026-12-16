import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError } from "./errors";
import { STALE } from "./people";
import type { LengthUnit, SprintLength } from "./sprint-math";

export type Track = "qa" | "automation";
export type Sprint = {
  id: string;
  track: Track;
  name: string;
  startDate: string;
  endDate: string;
  workingDays: number;
  isActive: boolean;
  closed: boolean;
  capacityMonth: string;
};
export type SprintInput = { name: string; startDate: string; endDate: string; workingDays: number };
export type Project = { id: string; name: string; tracks: Track[] };
export type WorkCount = {
  ownerId: string;
  sprintId: string;
  projectId: string | null;
  track: Track;
  total: number;
  notDone: number;
};

const TRACK_WORDS: Record<Track, string> = { qa: "QA tasks", automation: "Automation" };

type SprintRow = {
  id: string;
  track: Track;
  name: string;
  start_date: string;
  end_date: string;
  default_working_days: number | string;
  is_active: boolean;
  closed_at: string | null;
  capacity_month: string;
};

export async function listSprints(db: SupabaseClient, teamId: string): Promise<Sprint[]> {
  const { data, error } = await db
    .from("sprints")
    .select("id, track, name, start_date, end_date, default_working_days, is_active, closed_at, capacity_month")
    .eq("team_id", teamId)
    .order("start_date", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as SprintRow[]).map((r) => ({
    id: r.id,
    track: r.track,
    name: r.name,
    startDate: r.start_date,
    endDate: r.end_date,
    workingDays: Number(r.default_working_days),
    isActive: r.is_active,
    closed: r.closed_at !== null,
    capacityMonth: r.capacity_month,
  }));
}

export async function getSprintLengths(db: SupabaseClient, teamId: string): Promise<Record<Track, SprintLength>> {
  const { data, error } = await db
    .from("team_sprint_settings")
    .select("track, length_count, length_unit")
    .eq("team_id", teamId);
  if (error) throw error;
  const out: Record<Track, SprintLength> = {
    qa: { count: 1, unit: "months" },
    automation: { count: 1, unit: "weeks" },
  };
  for (const r of data ?? []) out[r.track as Track] = { count: r.length_count, unit: r.length_unit as LengthUnit };
  return out;
}

export async function saveSprintLength(
  db: SupabaseClient,
  teamId: string,
  track: Track,
  length: SprintLength,
): Promise<void> {
  // A plain upsert is refused: the grants allow updating the length columns only, not the key columns.
  const fields = { length_count: length.count, length_unit: length.unit };
  const { data, error } = await db
    .from("team_sprint_settings")
    .update(fields)
    .eq("team_id", teamId)
    .eq("track", track)
    .select("track");
  if (error) throw error;
  if (data?.length) return;
  const { error: insertError } = await db.from("team_sprint_settings").insert({ team_id: teamId, track, ...fields });
  if (insertError) throw insertError;
}

function sprintFields(input: SprintInput) {
  return {
    name: input.name.trim(),
    start_date: input.startDate,
    end_date: input.endDate,
    default_working_days: input.workingDays,
  };
}

export async function createSprint(db: SupabaseClient, teamId: string, track: Track, input: SprintInput): Promise<string> {
  const { data, error } = await db
    .from("sprints")
    .insert({ team_id: teamId, track, ...sprintFields(input) })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

async function changeSprint(db: SupabaseClient, sprintId: string, fields: Record<string, unknown>): Promise<void> {
  const { data, error } = await db.from("sprints").update(fields).eq("id", sprintId).select("id");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

export const updateSprint = (db: SupabaseClient, sprintId: string, input: SprintInput) =>
  changeSprint(db, sprintId, sprintFields(input));

export async function makeActive(db: SupabaseClient, sprintId: string): Promise<void> {
  const { error } = await db.rpc("set_active_sprint", { p_sprint: sprintId });
  // The function refuses a sprint it cannot see, which for an admin means it was deleted elsewhere.
  if (error?.code === "42501") throw new UserError(STALE);
  if (error) throw error;
}

export const closeSprint = (db: SupabaseClient, sprintId: string) =>
  changeSprint(db, sprintId, { closed_at: new Date().toISOString() });

export const reopenSprint = (db: SupabaseClient, sprintId: string) => changeSprint(db, sprintId, { closed_at: null });

export async function deleteSprint(db: SupabaseClient, sprintId: string): Promise<void> {
  const { data, error } = await db.from("sprints").delete().eq("id", sprintId).select("id");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

export async function listProjects(db: SupabaseClient, teamId: string): Promise<Project[]> {
  const { data, error } = await db.from("projects").select("id, name, tracks").eq("team_id", teamId);
  if (error) throw error;
  return (data ?? [])
    .map((r) => ({ id: r.id as string, name: r.name as string, tracks: r.tracks as Track[] }))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export async function addProject(db: SupabaseClient, teamId: string, name: string, track: Track): Promise<void> {
  const clean = name.trim();
  if (!clean) throw new UserError("Enter a project name.");
  const existing = (await listProjects(db, teamId)).find((p) => p.name.toLowerCase() === clean.toLowerCase());
  if (!existing) {
    const { error } = await db.from("projects").insert({ team_id: teamId, name: clean, tracks: [track] });
    if (error) throw error;
    return;
  }
  if (existing.tracks.includes(track)) {
    throw new UserError(`This project already exists for ${TRACK_WORDS[track]}.`);
  }
  const { data, error } = await db
    .from("projects")
    .update({ tracks: [...existing.tracks, track] })
    .eq("id", existing.id)
    .contains("tracks", existing.tracks)
    .containedBy("tracks", existing.tracks)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

export async function removeProjectFromTrack(db: SupabaseClient, project: Project, track: Track): Promise<void> {
  const q = db.from("projects");
  // Both writes match only the row as it was read (exactly these tracks), so a row another admin changed
  // in the meantime matches nothing and the list is reported as stale.
  const { data, error } =
    project.tracks.length > 1
      ? await q
          .update({ tracks: project.tracks.filter((t) => t !== track) })
          .eq("id", project.id)
          .contains("tracks", project.tracks)
          .containedBy("tracks", project.tracks)
          .select("id")
      : await q
          .delete()
          .eq("id", project.id)
          .contains("tracks", project.tracks)
          .containedBy("tracks", project.tracks)
          .select("id");
  if (error) throw error;
  if (!data?.length) throw new UserError(STALE);
}

const PAGE = 1000;

// Reads every page (the API returns at most 1000 rows per request), in the order of the group columns so pages do not overlap.
export async function workCounts(db: SupabaseClient, teamId: string): Promise<WorkCount[]> {
  const out: WorkCount[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .rpc("team_work_counts", { p_team: teamId })
      .order("sprint_id").order("owner_id").order("project_id", { nullsFirst: true }).order("track")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data ?? []) as Record<string, unknown>[];
    out.push(...page.map((r) => ({
      ownerId: r.owner_id as string,
      sprintId: r.sprint_id as string,
      projectId: (r.project_id as string | null) ?? null,
      track: r.track as Track,
      total: Number(r.total),
      notDone: Number(r.not_done),
    })));
    if (page.length < PAGE) return out;
  }
}
