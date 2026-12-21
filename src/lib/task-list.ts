// Filtering, searching, sorting and grouping of task lists. Pure: no React, no database.

import { plural } from "./task-format";
import { uniqueLinks } from "./links";
import { fmtDate } from "./sprint-math";
import type { ListPref } from "./prefs";
import type { Env, Owner, Priority, Status, Task } from "./work";

export type SortKey = "newest" | "oldest" | "start" | "priority" | "status" | "owner" | "ticket";

export const SORTS: Array<{ key: SortKey; label: string }> = [
  { key: "newest", label: "Newest added" },
  { key: "oldest", label: "Oldest added" },
  { key: "start", label: "Start date, latest first" },
  { key: "priority", label: "Priority, high first" },
  { key: "status", label: "Status, blocked first" },
  { key: "owner", label: "Owner, A to Z" },
  { key: "ticket", label: "Ticket, A to Z" },
];

export type Filters = {
  search: string; memberId: string; status: Status | ""; projectId: string; environment: Env | "";
  priority: Priority | ""; from: string; to: string; onlyMine: boolean; doneNoActual: boolean; sort: SortKey;
};

export const EMPTY_FILTERS: Filters = {
  search: "", memberId: "", status: "", projectId: "", environment: "", priority: "",
  from: "", to: "", onlyMine: false, doneNoActual: false, sort: "newest",
};

/** Names the search and the sorting read. */
export type NameCtx = { owners: Map<string, Owner>; sprintNames: Map<string, string> };
export type ListCtx = NameCtx & { myId: string };

export const STATUS_ORDER: Array<Status | null> = ["Blocked", "In Progress", "To Do", "Pending", "Done", null];
const PRIORITY_ORDER: Priority[] = ["High", "Medium", "Low"];

export function moreFilterCount(f: Filters): number {
  return [f.projectId, f.environment, f.priority, f.from, f.to].filter(Boolean).length
    + (f.onlyMine ? 1 : 0) + (f.doneNoActual ? 1 : 0);
}

export function hasFilters(f: Filters): boolean {
  return f.search.trim() !== "" || f.memberId !== "" || f.status !== "" || moreFilterCount(f) > 0;
}

const ownerName = (t: Task, ctx: NameCtx) => ctx.owners.get(t.ownerId)?.name ?? "";

function haystack(t: Task, ctx: NameCtx): string {
  return [
    t.ticketCode, t.ticketTitle, t.notes, ownerName(t, ctx), t.status ?? "No status",
    t.projectName, t.environment, t.priority, ctx.sprintNames.get(t.sprintId),
  ].filter(Boolean).join(" ").toLowerCase();
}

/** What to keep. null means any; "" stands for a task without that value. */
export type TaskCriteria = {
  memberIds: string[] | null;
  statuses: Array<Status | ""> | null;
  environments: Array<Env | ""> | null;
  priorities: Array<Priority | ""> | null;
  projectId: string; from: string; to: string; search: string;
  offDays: boolean; doneNoActual: boolean;
};

export function criteriaOf(f: Filters, myId: string): TaskCriteria {
  let memberIds = f.memberId ? [f.memberId] : null;
  // Only my tasks together with another member matches nobody.
  if (f.onlyMine) memberIds = !f.memberId || f.memberId === myId ? [myId] : [];
  return {
    memberIds,
    statuses: f.status ? [f.status] : null,
    environments: f.environment ? [f.environment] : null,
    priorities: f.priority ? [f.priority] : null,
    projectId: f.projectId, from: f.from, to: f.to, search: f.search,
    offDays: true, doneNoActual: f.doneNoActual,
  };
}

/** The one place that decides whether a task matches: the lists and Export both use it. */
export function matchTasks(tasks: Task[], c: TaskCriteria, ctx: NameCtx): Task[] {
  const words = c.search.toLowerCase().split(" ").filter(Boolean);
  return tasks.filter((t) => {
    if (words.length > 0) {
      const h = haystack(t, ctx);
      if (!words.every((w) => h.includes(w))) return false;
    }
    if (c.memberIds && !c.memberIds.includes(t.ownerId)) return false;
    if (c.statuses && !c.statuses.includes(t.status ?? "")) return false;
    if (c.environments && !c.environments.includes(t.environment ?? "")) return false;
    if (c.priorities && !c.priorities.includes(t.priority ?? "")) return false;
    if (c.projectId && t.projectId !== c.projectId) return false;
    if (c.from && (!t.startDate || t.startDate < c.from)) return false;
    if (c.to && (!t.startDate || t.startDate > c.to)) return false;
    if (!c.offDays && t.isOffDay) return false;
    if (c.doneNoActual && !(t.status === "Done" && t.actualHours === null)) return false;
    return true;
  });
}

export function filterTasks(tasks: Task[], f: Filters, ctx: ListCtx): Task[] {
  return matchTasks(tasks, criteriaOf(f, ctx.myId), ctx);
}

const newestFirst = (a: Task, b: Task) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
// Missing values sort last.
const rank = (i: number) => (i < 0 ? Number.MAX_SAFE_INTEGER : i);

export function sortTasks(tasks: Task[], key: SortKey, ctx: ListCtx): Task[] {
  const by = (primary: (a: Task, b: Task) => number) => (a: Task, b: Task) => primary(a, b) || newestFirst(a, b);
  const fn: Record<SortKey, (a: Task, b: Task) => number> = {
    newest: newestFirst,
    oldest: (a, b) => -newestFirst(a, b),
    start: by((a, b) => (a.startDate && b.startDate ? cmp(b.startDate, a.startDate) : a.startDate ? -1 : b.startDate ? 1 : 0)),
    priority: by((a, b) => rank(a.priority ? PRIORITY_ORDER.indexOf(a.priority) : -1) - rank(b.priority ? PRIORITY_ORDER.indexOf(b.priority) : -1)),
    status: by((a, b) => rank(STATUS_ORDER.indexOf(a.status)) - rank(STATUS_ORDER.indexOf(b.status))),
    owner: by((a, b) => cmp(ownerName(a, ctx).toLowerCase(), ownerName(b, ctx).toLowerCase())),
    ticket: by((a, b) => (a.ticketCode && b.ticketCode ? cmp(a.ticketCode.toLowerCase(), b.ticketCode.toLowerCase()) : a.ticketCode ? -1 : b.ticketCode ? 1 : 0)),
  };
  return [...tasks].sort(fn[key]);
}

export type Block = {
  key: string; kind: "ticket" | "offday" | "noticket"; code: string | null; title: string | null;
  projects: string[]; links: string[]; tasks: Task[];
};

function blockKey(t: Task): { key: string; kind: Block["kind"] } {
  if (t.isOffDay) return { key: "offday", kind: "offday" };
  if (!t.ticketId) return { key: "noticket", kind: "noticket" };
  return { key: `ticket:${t.ticketId}`, kind: "ticket" };
}

/** Block order is the position of each block's first task. */
export function groupByTicket(sorted: Task[]): Block[] {
  const map = new Map<string, Block>();
  for (const t of sorted) {
    const { key, kind } = blockKey(t);
    let b = map.get(key);
    if (!b) {
      b = { key, kind, code: kind === "ticket" ? t.ticketCode : null, title: kind === "ticket" ? t.ticketTitle : null, projects: [], links: [], tasks: [] };
      map.set(key, b);
    }
    b.tasks.push(t);
  }
  for (const b of map.values()) {
    b.projects = [...new Set(b.tasks.map((t) => t.projectName).filter((p): p is string => !!p))];
    b.links = uniqueLinks(b.tasks.flatMap((t) => [t.ticketUrl, ...t.links]));
  }
  return [...map.values()];
}

// Monday of the week holding an ISO date, as ISO, computed in UTC so no timezone shifts it.
function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(iso, -((dow + 6) % 7));
}

export function weekGroups(sorted: Task[], key: SortKey): Array<{ label: string; tasks: Task[] }> {
  const weeks = new Map<string, Task[]>();
  const none: Task[] = [];
  for (const t of sorted) {
    if (!t.startDate) { none.push(t); continue; }
    const mon = mondayOf(t.startDate);
    weeks.set(mon, [...(weeks.get(mon) ?? []), t]);
  }
  const mondays = [...weeks.keys()].sort(cmp);
  if (key !== "oldest") mondays.reverse();
  const out = mondays.map((mon) => ({
    label: `Week of ${fmtDate(mon)} to ${fmtDate(addDays(mon, 4))}`,
    tasks: weeks.get(mon)!,
  }));
  if (none.length > 0) out.push({ label: "No start date", tasks: none });
  return out;
}

export function statusGroups(tasks: Task[]): Array<{ status: Status | null; tasks: Task[] }> {
  return STATUS_ORDER
    .map((status) => ({ status, tasks: tasks.filter((t) => t.status === status).sort(newestFirst) }))
    .filter((g) => g.tasks.length > 0);
}

export function resultText(shown: Task[], total: number, filtered: boolean, ctx: ListCtx): string {
  const tickets = groupByTicket(shown).length;
  let text = `${plural(shown.length, "task", "tasks")} in ${plural(tickets, "ticket", "tickets")}`;
  const ownerIds = new Set(shown.map((t) => t.ownerId));
  if (ownerIds.size === 1) {
    const id = shown[0].ownerId;
    const name = id === ctx.myId ? "you" : ctx.owners.get(id)?.name;
    if (name) text += `, all by ${name}`;
  }
  if (filtered) text += `, filtered from ${total}`;
  return text;
}

export function startsOpen(block: Block, pref: ListPref, changed: Set<string>): boolean {
  if (block.tasks.some((t) => changed.has(t.id))) return true;
  if (pref === "all") return true;
  if (pref === "none") return false;
  return block.tasks.some((t) => t.status !== "Done");
}
