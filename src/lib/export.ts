// What Export downloads: the criteria, the rows, the count and the file name. Pure: no React, no database.
import { capacityTable, type CapacityLine, type CapacityRow } from "./capacity";
import type { Cell } from "./export-file";
import type { Sprint, Track } from "./planning";
import { monthLabel } from "./sprint-math";
import { plural } from "./task-format";
import { EMPTY_FILTERS, criteriaOf, matchTasks, type Filters, type TaskCriteria } from "./task-list";
import type { Owner, Task } from "./work";

export type ExportCriteria = TaskCriteria & {
  what: "tasks" | "capacity";
  format: "csv" | "xlsx";
  /** Sprint ids of both types. */
  sprintIds: string[];
  /** First days, "2026-12-01". */
  months: string[];
  tracks: Track[];
};

/** Tasks of sprintsToRead, and for capacity the rows of the chosen months. */
export type ExportData = { tasks: Task[]; owners: Owner[]; capacity: CapacityRow[] };

export const TASK_COLUMNS = [
  "Sprint", "Type", "Ticket", "Title", "Project", "Owner", "Environment", "Status", "Priority", "Start date", "End date",
  "Estimate (h)", "Actual (h)", "Ticket link", "Other links", "Notes",
];
export const CAPACITY_COLUMNS = [
  "Month", "Member", "Working days", "Hours per day", "Leave days", "Available (h)", "Estimate (h)", "Actual (h)", "Remaining (h)", "Utilization (%)",
];
const TYPE_NAME: Record<Track, string> = { qa: "QA task", automation: "Automation" };

export function defaultCriteria(qa: Sprint | null, automation: Sprint | null, today: string): ExportCriteria {
  return {
    ...criteriaOf(EMPTY_FILTERS, ""),
    what: "tasks", format: "csv",
    sprintIds: [qa, automation].filter((s) => s !== null).map((s) => s.id),
    months: [(qa ?? automation)?.capacityMonth ?? `${today.slice(0, 7)}-01`],
    tracks: ["qa", "automation"],
  };
}

/** The tasks a QA tasks or Automation list shows: its sprint, its type and every filter. */
export function criteriaFromList(sprint: Sprint, f: Filters, myId: string): ExportCriteria {
  return {
    ...criteriaOf(f, myId),
    what: "tasks", format: "csv", sprintIds: [sprint.id], months: [sprint.capacityMonth], tracks: [sprint.track],
  };
}

/** Sprints to read: the chosen ones whose type is chosen; for capacity, every sprint of the chosen months. */
export function sprintsToRead(c: ExportCriteria, sprints: Sprint[]): Sprint[] {
  return c.what === "capacity"
    ? sprints.filter((s) => c.months.includes(s.capacityMonth))
    : sprints.filter((s) => c.sprintIds.includes(s.id) && c.tracks.includes(s.track));
}

function chosenTasks(c: ExportCriteria, sprints: Sprint[], data: ExportData): Task[] {
  const ordered = sprintsToRead(c, sprints)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || b.track.localeCompare(a.track) || a.name.localeCompare(b.name));
  const place = new Map(ordered.map((s, i) => [s.id, i]));
  const ctx = { owners: new Map(data.owners.map((o) => [o.memberId, o])), sprintNames: new Map(sprints.map((s) => [s.id, s.name])) };
  return matchTasks(data.tasks.filter((t) => place.has(t.sprintId)), c, ctx).sort((a, b) =>
    place.get(a.sprintId)! - place.get(b.sprintId)! || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function chosenCapacity(c: ExportCriteria, sprints: Sprint[], data: ExportData): Array<CapacityLine & { month: string }> {
  return [...c.months].sort().flatMap((month) =>
    capacityTable(month, sprints, data.tasks, data.capacity.filter((r) => r.month === month), data.owners).lines
      .filter((l) => !c.memberIds || c.memberIds.includes(l.memberId))
      .map((l) => ({ ...l, month })));
}

/** Header row first. */
export function exportRows(c: ExportCriteria, sprints: Sprint[], data: ExportData): Cell[][] {
  if (c.what === "capacity") {
    return [CAPACITY_COLUMNS, ...chosenCapacity(c, sprints, data).map((l): Cell[] => [
      monthLabel(l.month), l.name, l.workingDays, l.hoursPerDay, l.leaveDays,
      l.available, l.estimate, l.actual, l.remaining, Math.round(l.utilization * 100),
    ])];
  }
  const sprintName = new Map(sprints.map((s) => [s.id, s.name]));
  const ownerName = new Map(data.owners.map((o) => [o.memberId, o.name]));
  return [TASK_COLUMNS, ...chosenTasks(c, sprints, data).map((t): Cell[] => [
    sprintName.get(t.sprintId) ?? null, TYPE_NAME[t.track], t.isOffDay ? null : t.ticketCode, t.ticketTitle, t.projectName,
    ownerName.get(t.ownerId) ?? "Unknown person", t.environment, t.status, t.priority, t.startDate, t.endDate,
    t.estHours, t.actualHours, t.ticketUrl, t.links.join(" ") || null, t.notes,
  ])];
}

/** How many rows the file will hold. With count 0 the text says what to choose. */
export function exportSummary(c: ExportCriteria, sprints: Sprint[], data: ExportData): { count: number; text: string } {
  const choose = (text: string) => ({ count: 0, text });
  if (c.what === "capacity") {
    if (!c.months.length) return choose("Choose at least one month.");
    if (c.memberIds?.length === 0) return choose("Choose at least one person.");
    const lines = chosenCapacity(c, sprints, data);
    if (!lines.length) return choose("No capacity rows match. Capacity is only recorded for some months.");
    const months = new Set(lines.map((l) => l.month)).size;
    return { count: lines.length, text: `${plural(lines.length, "capacity row", "capacity rows")} from ${plural(months, "month", "months")}.` };
  }
  if (!c.tracks.length) return choose("Choose QA tasks, Automation, or both.");
  if (!sprintsToRead(c, sprints).length) return choose("Choose at least one sprint.");
  if (c.memberIds?.length === 0) return choose("Choose at least one person.");
  if (c.statuses?.length === 0) return choose("Choose at least one status.");
  if (c.environments?.length === 0) return choose("Choose at least one environment.");
  if (c.priorities?.length === 0) return choose("Choose at least one priority.");
  const tasks = chosenTasks(c, sprints, data);
  if (!tasks.length) return choose("No tasks match these criteria. Choose more sprints, people or statuses.");
  const from = plural(new Set(tasks.map((t) => t.sprintId)).size, "sprint", "sprints");
  const by = plural(new Set(tasks.map((t) => t.ownerId)).size, "person", "people");
  return { count: tasks.length, text: `${plural(tasks.length, "task", "tasks")} from ${from}, ${by}.` };
}

const slug = (s: string, empty: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || empty;

export function exportFileName(teamName: string, c: ExportCriteria, sprints: Sprint[], today: string): string {
  const read = sprintsToRead(c, sprints);
  const part = c.what === "capacity"
    ? c.months.length === 1 ? c.months[0].slice(0, 7) : `${c.months.length}-months`
    : read.length === 1 ? slug(read[0].name, "sprint") : `${read.length}-sprints`;
  return `${slug(teamName, "team")}-${c.what}-${part}-${today}.${c.format}`;
}
