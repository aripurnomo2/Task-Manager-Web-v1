// Turns the rows of the workbook into the rows of the app (PRD section 8). Error texts never name a person.
import { fixDates, isBlank, notionInfo, oneLine, parseTicket, readDate, samePage, splitLinks, type DateNote } from "./cells.ts";
import { sprintDefs, sprintMonth, sprintName, type SprintDef, type SprintUse, type Track } from "./sprints.ts";
import type { Cell, RawRow, RawWorkbook } from "./types.ts";

export type ImportConfig = { adminName: string; adminEmail: string; siteUrl: string; projectMerges: Record<string, string>; inactive: string[] };

export type NoticeKind =
  | "no member" | "sprint from date" | "no sprint" | "no priority" | "no ticket" | "ticket from link" | "ticket from name" | "several tickets" | "text beside ticket"
  | "missing value" | "link text to title" | "other title" | "possible double" | "off day hours" | "project merged" | DateNote;
export type Notice = { kind: NoticeKind; sheet: string; row: number; detail: string };

export type TaskDef = {
  n: number; member: string; track: Track; sprint: string; ticket: string | null; project: string | null; environment: string | null;
  priority: string | null; status: string | null; start: string | null; end: string | null; est: number | null; actual: number | null;
  links: string[]; notes: string | null;
};
export type ImportPlan = {
  members: { name: string; admin: boolean; active: boolean }[];
  projects: { name: string; tracks: Track[]; prefixes: string[] }[];
  sprints: SprintDef[];
  tickets: { code: string; title: string | null; url: string | null; createdBy: string }[];
  tasks: TaskDef[];
  capacity: { month: string; member: string; workingDays: number; hoursPerDay: number; leaveDays: number }[];
  notices: Notice[];
  skipped: RawRow[];
};

const OFFDAY = "OffDay", AUTOMATION = "Automation Test";
const ENVIRONMENTS = ["Created", "Dev", "Prod"], PRIORITIES = ["Low", "Medium", "High"], STATUSES = ["To Do", "In Progress", "Done", "Blocked", "Pending"];

export const keyOf = (text: string) => oneLine(text).toLowerCase();
export const isOffDay = (project: string) => /^off[\s-]*day$/i.test(project.trim());
export const trackOf = (r: RawRow): Track => (r.sheet === "Automation_backlog" || keyOf(r.project) === keyOf(AUTOMATION) ? "automation" : "qa");
/** The rows with the project spellings of the config applied. Everything that looks at a project looks at these. */
export function mergeProjects(rows: RawRow[], merges: Record<string, string>): RawRow[] {
  const to = new Map(Object.entries(merges).map(([from, name]) => [keyOf(from), name]));
  return rows.map((r) => ({ ...r, project: to.get(keyOf(r.project)) ?? r.project }));
}
const place = (r: { sheet: string; row: number }) => `${r.sheet} row ${r.row}`;

/** Remembers the first spelling of a name and returns it for every later one. */
function spellings(): { (text: string): string; has(text: string): boolean; all(): string[] } {
  const first = new Map<string, string>();
  const of = (text: string) => {
    const key = keyOf(text);
    if (!first.has(key)) first.set(key, oneLine(text));
    return first.get(key)!;
  };
  return Object.assign(of, { has: (text: string) => first.has(keyOf(text)), all: () => [...first.values()] });
}

function sprintUse(r: RawRow): SprintUse | null {
  // The text itself is not shown: in a shifted row it can be a name.
  const read = (text: string, weekly: boolean) => {
    const name = sprintName(text, weekly);
    if (!name) throw new Error(`${place(r)}: the ${weekly ? "weekly " : ""}sprint is not one the import knows`);
    return name;
  };
  if (!r.sprint) return null;
  const label = read(r.sprint, false);
  return { track: trackOf(r), name: r.weekly ? read(r.weekly, true) : label, label };
}

function findSprints(rows: RawRow[]): SprintDef[] {
  const first = new Map<string, { label: string; row: RawRow }>();
  const used: SprintUse[] = [];
  for (const r of rows) {
    const use = sprintUse(r);
    if (!use) continue;
    const known = first.get(`${use.track} ${use.name}`);
    if (known && known.label !== use.label)
      throw new Error(`"${use.name}" is under ${known.label} (${place(known.row)}) and ${use.label} (${place(r)}). The totals need one label per sprint.`);
    if (!known) first.set(`${use.track} ${use.name}`, { label: use.label, row: r });
    used.push(use);
  }
  return sprintDefs(used);
}

function hours(r: RawRow, cell: Cell): number | null {
  if (cell !== null && (typeof cell !== "number" || cell < 0)) throw new Error(`${place(r)}: hours must be a number of 0 or more`);
  return cell;
}

const hoursText = (r: RawRow) => `estimate ${r.est ?? "empty"}, actual ${r.actual ?? "empty"}`;
const isNumber = (ticket: string) => /^[A-Za-z][A-Za-z0-9]*-\d+$/.test(ticket);

function choice(r: RawRow, field: string, text: string, allowed: string[]): string | null {
  if (isBlank(text)) return null;
  const value = allowed.find((a) => keyOf(a) === keyOf(text));
  if (!value) throw new Error(`${place(r)}: the ${field} is not one the import knows`);
  return value;
}

export function planImport(raw: RawWorkbook, config: ImportConfig): ImportPlan {
  const notices: Notice[] = [], skipped: RawRow[] = [], tasks: TaskDef[] = [];
  const note = (r: RawRow, kind: NoticeKind, detail = "") => notices.push({ kind, sheet: r.sheet, row: r.row, detail });

  const rows = mergeProjects(raw.rows, config.projectMerges);
  const owned = rows.filter((r) => !isBlank(r.member));
  const sprints = findSprints(owned);
  const member = spellings(), project = spellings(), code = spellings();
  project(AUTOMATION);
  project(OFFDAY);

  const written = new Set([AUTOMATION, OFFDAY, ...raw.rows.filter((r) => !isBlank(r.member)).map((r) => r.project)].map(keyOf));
  if (Object.entries(config.projectMerges).flat().some((name) => !written.has(keyOf(name)))) throw new Error("config.json: projectMerges has a project that is not in the workbook");

  // Tickets by Notion page, from every row that has one, wherever it stands. A page that several tickets link to says nothing.
  const numbers = new Map<string, Set<string>>(), names = new Map<string, Set<string>>();
  for (const r of owned) {
    const ticket = parseTicket(r.ticket).code, page = notionInfo(splitLinks(r.linkText, r.linkUrl).url ?? "").pageId;
    if (!ticket || !page) continue;
    const by = isNumber(ticket) ? numbers : names;
    by.set(page, (by.get(page) ?? new Set()).add(code(ticket)));
  }
  const onlyOne = (found: Set<string> | undefined) => (found?.size === 1 ? [...found][0] : null);

  const tickets = new Map<string, ImportPlan["tickets"][number]>();
  const tracks = new Map<string, Set<Track>>([[AUTOMATION, new Set()], [OFFDAY, new Set<Track>(["qa", "automation"])]]);
  const prefixUse = new Map<string, Map<string, number>>();
  const seenRow = new Map<string, RawRow>();
  const inAutomation = new Map<string, RawRow>();
  const workKey = (r: RawRow) => `${keyOf(r.member)}|${keyOf(r.ticket)}`;
  for (const r of owned) if (r.sheet === "Automation_backlog" && !isBlank(r.ticket) && !inAutomation.has(workKey(r))) inAutomation.set(workKey(r), r);

  rows.forEach((r, n) => {
    if (isBlank(r.member)) {
      note(r, "no member", hoursText(r));
      return void skipped.push(r);
    }
    const track = trackOf(r), use = sprintUse(r);
    const weekly = use ? null : sprintName(r.weekly, true);
    let sprint = use ? sprints.find((s) => s.track === track && s.name === use.name) : sprints.find((s) => s.track === track && s.name === weekly);
    if (sprint && weekly) note(r, "sprint from date", sprint.label);
    if (!sprint) {
      const start = readDate(r.start);
      const fits = start ? sprints.filter((s) => s.track === track && s.start <= start && start <= s.end) : [];
      if (fits.length !== 1) {
        note(r, "no sprint", hoursText(r));
        return void skipped.push(r);
      }
      sprint = fits[0];
      note(r, "sprint from date", sprint.label);
    }

    const owner = member(r.member), off = isOffDay(r.project);
    const typed = raw.rows[n].project, projectName = isBlank(r.project) ? null : off ? OFFDAY : project(r.project);
    if (typed !== r.project) note(r, "project merged", `${oneLine(typed)} to ${projectName}`);
    if (projectName) tracks.set(projectName, (tracks.get(projectName) ?? new Set()).add(track));

    const environment = choice(r, "environment", r.environment, ENVIRONMENTS), status = choice(r, "status", r.status, STATUSES);
    const priority = choice(r, "priority", r.priority, PRIORITIES);
    const missing = [!projectName && "project", !off && !environment && "environment", !status && "status"].filter(Boolean);
    if (missing.length) note(r, "missing value", missing.join(", "));
    if (!priority) note(r, "no priority");

    let est = hours(r, r.est), actual = hours(r, r.actual);
    if (off) {
      if (est || actual) note(r, "off day hours", `estimate ${est ?? 0} and actual ${actual ?? 0} set to 0`);
      est = actual = 0;
    }

    const dates = fixDates(r.start, r.end, sprint);
    for (const d of dates.notes) note(r, d, `start ${r.start ?? "empty"}, end ${r.end ?? "empty"}, ${sprint.name}`);

    const link = splitLinks(r.linkText, r.linkUrl), cell = parseTicket(r.ticket), notion = notionInfo(link.url ?? "");
    if (link.title) note(r, "link text to title");
    let ticket = cell.code;
    if (off) ticket = null;
    else if (!ticket) {
      const page = notion.pageId ?? "";
      ticket = onlyOne(numbers.get(page)) ?? notion.code ?? onlyOne(names.get(page)) ?? (notion.title && oneLine(notion.title.slice(0, 60)));
      note(r, ticket ? "ticket from link" : "no ticket", ticket ?? "");
    } else if (!isNumber(ticket)) note(r, "ticket from name", ticket);
    if (cell.others.length) note(r, "several tickets", [cell.code, ...cell.others].join(", "));

    const beside = off ? cell.rest || oneLine(r.ticket) : cell.rest;
    if (beside && !isBlank(beside)) note(r, "text beside ticket", beside);

    const links = [...link.more], notes: string[] = [];
    if (cell.others.length && !off) notes.push(`Also covers ${cell.others.join(", ")}.`);
    if (beside && !isBlank(beside)) notes.push(`Ticket cell: ${beside}.`);
    if (ticket) {
      ticket = code(ticket);
      const title = link.title ?? notion.title, known = tickets.get(ticket);
      if (!known) tickets.set(ticket, { code: ticket, title, url: link.url, createdBy: owner });
      else {
        if (link.title && known.title && keyOf(link.title) !== keyOf(known.title)) note(r, "other title", link.title);
        known.title ??= title;
        if (link.url && !known.url) known.url = link.url;
        else if (link.url && known.url && !samePage(link.url, known.url)) links.unshift(link.url);
      }
      const prefix = /^([A-Za-z][A-Za-z0-9]*)-\d+$/.exec(ticket)?.[1].toUpperCase();
      if (prefix && projectName) {
        const count = prefixUse.get(prefix) ?? new Map<string, number>();
        prefixUse.set(prefix, count.set(projectName, (count.get(projectName) ?? 0) + 1));
      }
    } else {
      // Without a ticket there is no place for the title and the link but the task itself.
      if (link.title) notes.push(link.title);
      if (link.url) links.unshift(link.url);
    }
    if (!isBlank(r.notes)) notes.push(r.notes.trim());
    if (/^https?:\/\//i.test(r.notesUrl) && !r.notes.includes(r.notesUrl)) links.push(r.notesUrl);

    const twin = r.sheet === "Sprint_Backlog" && !isBlank(r.ticket) && track === "automation" ? inAutomation.get(workKey(r)) : undefined;
    const same = JSON.stringify({ ...r, row: 0 }), before = seenRow.get(same);
    if (twin) note(r, "possible double", `same person and ticket as ${place(twin)}`);
    if (before) note(r, "possible double", `same as ${place(before)}`);
    else seenRow.set(same, r);

    tasks.push({
      n, member: owner, track, sprint: sprint.name, ticket, project: projectName, environment, priority, status,
      start: dates.start, end: dates.end, est, actual, links: [...new Set(links)], notes: notes.join(" ") || null,
    });
  });

  const people = raw.capacity.map((c) => member(c.member));
  if (raw.capacity.length && !sprintName(raw.capacitySprint, false)) throw new Error("Capacity_Planning: the selected sprint is not a sprint name");
  const capacity = raw.capacity.map((c, i) => {
    const { workingDays, hoursPerDay, leaveDays } = c;
    if (typeof workingDays !== "number" || typeof hoursPerDay !== "number" || (leaveDays !== null && typeof leaveDays !== "number"))
      throw new Error(`Capacity_Planning row ${c.row}: working days and hours per day must be numbers`);
    return { month: sprintMonth(sprintName(raw.capacitySprint, false)!), member: people[i], workingDays, hoursPerDay, leaveDays: leaveDays ?? 0 };
  });

  if (!member.has(config.adminName)) throw new Error("config.json: adminName is not a person in the workbook");
  if (config.inactive.some((name) => !member.has(name))) throw new Error("config.json: inactive has a name that is not in the workbook");
  const inactive = new Set(config.inactive.map(keyOf)), admin = keyOf(config.adminName);
  if (inactive.has(admin)) throw new Error("config.json: the admin cannot be inactive");

  const prefixes = new Map<string, string[]>();
  for (const [prefix, count] of prefixUse) {
    const [name] = [...count].reduce((best, next) => (next[1] > best[1] ? next : best));
    prefixes.set(name, [...(prefixes.get(name) ?? []), prefix]);
  }
  return {
    members: member.all().map((name) => ({ name, admin: keyOf(name) === admin, active: !inactive.has(keyOf(name)) })),
    projects: [...tracks].filter(([name, set]) => name === OFFDAY || set.size).sort(([a], [b]) => a.localeCompare(b))
      .map(([name, set]) => ({ name, tracks: (["qa", "automation"] as const).filter((t) => set.has(t)), prefixes: (prefixes.get(name) ?? []).sort() })),
    sprints, tickets: [...tickets.values()], tasks, capacity, notices, skipped,
  };
}
