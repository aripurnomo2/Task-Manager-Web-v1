// Counts taken straight from the rows of the workbook, so a mistake in plan.ts cannot hide itself.
import { isBlank, oneLine } from "./cells.ts";
import { isOffDay, keyOf, mergeProjects, type ImportPlan } from "./plan.ts";
import { sprintName } from "./sprints.ts";
import type { RawRow, RawWorkbook } from "./types.ts";

export type Total = { label: string; member: string; tasks: number; est: number; actual: number };

/** Hours are compared to 6 decimals, because 0.1 + 0.2 is not 0.3 in a computer. */
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const num = (v: unknown) => (typeof v === "number" ? v : 0);

function count(rows: RawRow[], labelOf: (r: RawRow) => string | null): Total[] {
  const names = new Map<string, string>(), totals = new Map<string, Total>();
  for (const r of rows) {
    const label = labelOf(r), key = keyOf(r.member);
    if (isBlank(r.member) || !label) continue;
    if (!names.has(key)) names.set(key, oneLine(r.member));
    const t = totals.get(`${label}|${key}`) ?? { label, member: names.get(key)!, tasks: 0, est: 0, actual: 0 };
    totals.set(`${label}|${key}`, { ...t, tasks: t.tasks + 1, est: t.est + num(r.est), actual: t.actual + num(r.actual) });
  }
  return [...totals.values()].map((t) => ({ ...t, est: round(t.est), actual: round(t.actual) }))
    .sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }) || a.member.localeCompare(b.member));
}

const labelOf = (r: { sprint: string }) => sprintName(r.sprint, false);

/** The same count as the formulas of the summary sheet: every row with a sprint and a member. */
export function recount(raw: RawWorkbook): Total[] {
  return count(raw.rows, labelOf);
}

export function checkSummary(raw: RawWorkbook): { compared: number; differences: string[]; notListed: Total[] } {
  const own = new Map(recount(raw).map((t) => [`${t.label}|${keyOf(t.member)}`, t]));
  const differences: string[] = raw.summary.length ? [] : ["Member_Summary has no rows to compare with"];
  const say = (t: { tasks: number; est: number; actual: number }) => `${t.tasks} tasks, ${t.est} h estimate, ${t.actual} h actual`;
  const listed = new Set<string>();
  for (const s of raw.summary) {
    const label = labelOf(s) ?? "unknown sprint", key = `${label}|${keyOf(s.member)}`;
    listed.add(key);
    if (typeof s.tasks !== "number" || typeof s.est !== "number" || typeof s.actual !== "number") {
      differences.push(`Member_Summary row ${s.row}: no stored result, open and save the workbook in Google Sheets or Excel`);
      continue;
    }
    const sheet = { tasks: s.tasks, est: round(s.est), actual: round(s.actual) }, rows = own.get(key) ?? { tasks: 0, est: 0, actual: 0 };
    if (say(sheet) !== say(rows)) differences.push(`Member_Summary row ${s.row} (${label}): the sheet says ${say(sheet)}; the rows give ${say(rows)}`);
  }
  return { compared: raw.summary.length, differences, notListed: [...own].filter(([key]) => !listed.has(key)).map(([, t]) => t) };
}

/** What the app must show after the import: no off days, plus the rows that got their sprint from the start date. */
export function expectedTotals(raw: RawWorkbook, plan: ImportPlan, merges: Record<string, string>): Total[] {
  const placed = new Map(plan.notices.filter((n) => n.kind === "sprint from date").map((n) => [`${n.sheet} ${n.row}`, n.detail]));
  const rows = mergeProjects(raw.rows, merges).filter((r) => !isOffDay(r.project));
  // The database compares names letter by letter, so both sides use the spelling the plan chose.
  const names = new Map(plan.members.map((m) => [keyOf(m.name), m.name]));
  return count(rows, (r) => labelOf(r) ?? placed.get(`${r.sheet} ${r.row}`) ?? null).map((t) => ({ ...t, member: names.get(keyOf(t.member)) ?? t.member }));
}
