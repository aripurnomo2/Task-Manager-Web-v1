// The team's sprint calendar, read from the names in the workbook.
import { weekdaysBetween } from "../../src/lib/sprint-math.ts";

export type Track = "qa" | "automation";
export type SprintUse = { track: Track; name: string; label: string };
/** `label` is the sprint column of the workbook, which its own totals are grouped by. */
export type SprintDef = SprintUse & { start: string; end: string; workingDays: number; active: boolean; closed: boolean };

const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
const numberOf = (name: string) => Number(/\d+$/.exec(name)?.[0]);
const isWeekly = (name: string) => name.startsWith("Auto-");
/** Automation left the monthly sprints in the week of 14 December 2026, in the middle of Sprint7. */
const LAST_MONTHLY_AUTOMATION = 7;

/** "Sprint7" for "sprint 7", or null for a name that is not a sprint of that kind. */
export function sprintName(text: string, weekly: boolean): string | null {
  const n = (weekly ? /^auto-sprint\s*(\d+)$/i : /^sprint\s*(\d+)$/i).exec(text.trim())?.[1];
  return n && Number(n) > 0 ? `${weekly ? "Auto-Sprint" : "Sprint"}${Number(n)}` : null;
}

/** Sprint1 is June 2026 and every number after it is the next month. */
export function sprintMonth(name: string): string {
  return iso(2026, 4 + numberOf(name), 1);
}

function dates({ track, name }: SprintUse): { start: string; end: string } {
  const n = numberOf(name);
  if (isWeekly(name)) return { start: iso(2026, 11, 14 + 7 * (n - 1)), end: iso(2026, 11, 18 + 7 * (n - 1)) };
  if (track === "automation" && n === LAST_MONTHLY_AUTOMATION) return { start: "2026-12-01", end: "2026-12-11" };
  return { start: sprintMonth(name), end: iso(2026, 5 + n, 0) };
}

export function sprintDefs(used: SprintUse[]): SprintDef[] {
  const order = (s: SprintUse) => (s.track === "qa" ? 0 : isWeekly(s.name) ? 2 : 1) * 1000 + numberOf(s.name);
  const all = [...new Map(used.map((s) => [`${s.track} ${s.name}`, s])).values()].sort((a, b) => order(a) - order(b));
  return all.map((s) => {
    // The list is in calendar order, so the last sprint of a type is the current one.
    const active = s === all.findLast((x) => x.track === s.track);
    const closed = !active && (s.track === "qa" || (!isWeekly(s.name) && numberOf(s.name) < LAST_MONTHLY_AUTOMATION));
    const { start, end } = dates(s);
    return { ...s, start, end, workingDays: weekdaysBetween(start, end), active, closed };
  });
}
