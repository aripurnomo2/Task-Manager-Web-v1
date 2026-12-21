// Capacity reads, the one capacity write, and the maths of the Capacity table.
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserError, friendlyError } from "./errors";
import { countable, sprintsInMonth, sumHours, utilization } from "./metrics";
import { STALE } from "./people";
import type { Sprint } from "./planning";
import { monthLabel } from "./sprint-math";
import type { Owner, Task } from "./work";

const PAGE = 1000;
const COLUMNS = "member_id, month, working_days, hours_per_day, leave_days";

export type CapacityRow = { memberId: string; month: string; workingDays: number; hoursPerDay: number; leaveDays: number };
type Values = { workingDays: number; hoursPerDay: number; leaveDays: number };
type DbRow = { member_id: string; month: string; working_days: number | string; hours_per_day: number | string; leave_days: number | string };

const toRow = (r: DbRow): CapacityRow => ({
  memberId: r.member_id, month: r.month,
  workingDays: Number(r.working_days), hoursPerDay: Number(r.hours_per_day), leaveDays: Number(r.leave_days),
});

export async function listCapacityMonths(db: SupabaseClient, teamId: string, months: string[]): Promise<CapacityRow[]> {
  const out: CapacityRow[] = [];
  if (!months.length) return out;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("capacity").select(COLUMNS).eq("team_id", teamId).in("month", months)
      .order("month").order("member_id").range(from, from + PAGE - 1);
    if (error) throw error;
    const page = (data ?? []) as unknown as DbRow[];
    out.push(...page.map(toRow));
    if (page.length < PAGE) return out;
  }
}

export const listCapacity = (db: SupabaseClient, teamId: string, month: string): Promise<CapacityRow[]> =>
  listCapacityMonths(db, teamId, [month]);

export async function latestHoursPerDay(db: SupabaseClient, teamId: string, memberId: string): Promise<number | null> {
  const { data, error } = await db
    .from("capacity").select("hours_per_day").eq("team_id", teamId).eq("member_id", memberId)
    .order("month", { ascending: false }).limit(1);
  if (error) throw error;
  return data?.length ? Number(data[0].hours_per_day) : null;
}

/**
 * Update the three value columns; insert when no row exists. The column grants allow
 * exactly that, so a plain upsert (which updates every column) would be refused.
 * No row matched by an update on an existing row means RLS hid it (closed month, no access).
 */
export async function saveMyCapacity(
  db: SupabaseClient, teamId: string, memberId: string, month: string, v: Values,
): Promise<void> {
  const values = { working_days: v.workingDays, hours_per_day: v.hoursPerDay, leave_days: v.leaveDays };
  const update = async () => {
    const { data, error } = await db
      .from("capacity").update(values).eq("team_id", teamId).eq("month", month).eq("member_id", memberId).select("member_id");
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  };
  try {
    if (await update()) return;
    const { error } = await db
      .from("capacity").insert({ team_id: teamId, month, member_id: memberId, ...values });
    if (!error) return;
    // Another tab inserted first: the row exists now, so update it once more.
    if (error.code === "23505") {
      if (await update()) return;
      throw new UserError(STALE);
    }
    throw error;
  } catch (e) {
    if (e instanceof UserError) throw e;
    if ((e as { code?: string })?.code === "42501") throw new UserError(STALE);
    throw new UserError(friendlyError(e));
  }
}

/** Months with a sprint, plus the month of today, newest first. */
export function capacityMonths(sprints: Sprint[], today: string): string[] {
  return [...new Set([...sprints.map((s) => s.capacityMonth), `${today.slice(0, 7)}-01`])].sort().reverse();
}

/** True when the month has no sprint or any of its sprints is open (same as capacity_month_open). */
export function monthOpen(sprints: Sprint[], month: string): boolean {
  const list = sprints.filter((s) => s.capacityMonth === month);
  return !list.length || list.some((s) => !s.closed);
}

export type CapacityDraft = { workingDays: string; hoursPerDay: string; leaveDays: string };
type Bad = { workingDays: boolean; hoursPerDay: boolean; leaveDays: boolean };

const FILL = "Fill in working days, hours per day and leave days with numbers of 0 or more.";
const LEAVE = "Leave days cannot be more than working days.";

/** A typed number of 0 or more, or null for an empty, negative or unreadable field. */
export function readNumber(text: string): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function readCapacityDraft(d: CapacityDraft, bad: Bad): Values | { error: string } {
  const workingDays = bad.workingDays ? null : readNumber(d.workingDays);
  const hoursPerDay = bad.hoursPerDay ? null : readNumber(d.hoursPerDay);
  const leaveDays = bad.leaveDays ? null : readNumber(d.leaveDays);
  if (workingDays === null || hoursPerDay === null || leaveDays === null) return { error: FILL };
  if (leaveDays > workingDays) return { error: LEAVE };
  return { workingDays, hoursPerDay, leaveDays };
}

export function draftNumbers(d: CapacityDraft): Values {
  return {
    workingDays: readNumber(d.workingDays) ?? 0,
    hoursPerDay: readNumber(d.hoursPerDay) ?? 0,
    leaveDays: readNumber(d.leaveDays) ?? 0,
  };
}

export type CapacityLine = {
  memberId: string; name: string; isYou: boolean;
  workingDays: number; hoursPerDay: number; leaveDays: number;
  qaDone: string; autoDone: string;
  available: number; estimate: number; actual: number; remaining: number; utilization: number;
};
type TeamLine = Omit<CapacityLine, "memberId" | "name" | "isYou" | "workingDays" | "hoursPerDay" | "leaveDays">;

const doneOf = (tasks: Task[]) => tasks.filter((t) => t.status === "Done").length;

export function capacityTable(month: string, sprints: Sprint[], tasks: Task[], rows: CapacityRow[], owners: Owner[]): {
  counted: Sprint[]; lines: CapacityLine[]; team: TeamLine; recorded: number; people: number; missing: string[];
} {
  const counted = sprintsInMonth(sprints, month);
  const ids = new Set(counted.map((s) => s.id));
  const inMonth = countable(tasks.filter((t) => ids.has(t.sprintId)));
  const byOwner = new Map<string, Task[]>();
  for (const t of inMonth) byOwner.set(t.ownerId, [...(byOwner.get(t.ownerId) ?? []), t]);
  const nameOf = (id: string) => owners.find((o) => o.memberId === id)?.name ?? "Unknown person";

  const lines = rows.map((r): CapacityLine => {
    const mine = byOwner.get(r.memberId) ?? [];
    const qa = mine.filter((t) => t.track === "qa");
    const auto = mine.filter((t) => t.track === "automation");
    const available = Math.max(0, (r.workingDays - r.leaveDays) * r.hoursPerDay);
    const actual = sumHours(mine, "actualHours");
    return {
      memberId: r.memberId, name: nameOf(r.memberId), isYou: owners.find((o) => o.memberId === r.memberId)?.isYou ?? false,
      workingDays: r.workingDays, hoursPerDay: r.hoursPerDay, leaveDays: r.leaveDays,
      qaDone: `${doneOf(qa)} / ${qa.length}`, autoDone: `${doneOf(auto)} / ${auto.length}`,
      available, estimate: sumHours(mine, "estHours"), actual, remaining: available - actual,
      utilization: utilization(actual, available),
    };
  }).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  const sum = (key: "available" | "estimate" | "actual") => lines.reduce((s, l) => s + l[key], 0);
  const done = (key: "qaDone" | "autoDone") => {
    const parts = lines.map((l) => l[key].split(" / ").map(Number));
    return `${parts.reduce((s, p) => s + p[0], 0)} / ${parts.reduce((s, p) => s + p[1], 0)}`;
  };
  const available = sum("available");
  const actual = sum("actual");
  const team: TeamLine = {
    qaDone: done("qaDone"), autoDone: done("autoDone"),
    available, estimate: sum("estimate"), actual, remaining: available - actual,
    utilization: utilization(actual, available),
  };

  const withRow = new Set(rows.map((r) => r.memberId));
  const missing = [...byOwner.keys()].filter((id) => !withRow.has(id)).map(nameOf).sort((a, b) => a.localeCompare(b));
  return { counted, lines, team, recorded: withRow.size, people: new Set([...withRow, ...byOwner.keys()]).size, missing };
}

export function sprintsNote(counted: Sprint[], month: string): string {
  const label = monthLabel(month);
  if (!counted.length) return `No sprint falls in ${label} yet, so there are no hours to count.`;
  const names = (track: Sprint["track"]) =>
    counted.filter((s) => s.track === track).sort((a, b) => a.startDate.localeCompare(b.startDate)).map((s) => s.name).join(", ");
  const parts = [
    names("qa") && `QA task ${names("qa")}`,
    names("automation") && `automation ${names("automation")}`,
  ].filter(Boolean);
  return `Estimate and actual count every task in the sprints of ${label}: ${parts.join(" and ")}.`;
}
