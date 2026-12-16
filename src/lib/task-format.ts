// Display text for tasks: hours, date ranges, plurals and sprint labels. Pure.

import { fmtDate } from "./sprint-math";

/** At most one decimal and no trailing ".0"; empty for no value. */
export function hours(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "";
  return String(Math.round(n * 10) / 10);
}

export function hoursOrDash(n: number | null): string {
  const text = hours(n);
  return text === "" ? "–" : text;
}

export function dateRange(start: string | null, end: string | null): string {
  if (start && end) return start === end ? fmtDate(start) : `${fmtDate(start)} – ${fmtDate(end)}`;
  if (start) return `From ${fmtDate(start)}`;
  if (end) return `Until ${fmtDate(end)}`;
  return "No dates";
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function sprintLabel(s: { name: string; startDate: string; endDate: string }): string {
  return `${s.name} (${fmtDate(s.startDate)} to ${fmtDate(s.endDate)})`;
}
