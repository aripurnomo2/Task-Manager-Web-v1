// Sprint length and date helpers. Pure: dates are ISO "YYYY-MM-DD" strings and all
// arithmetic is done in UTC, so the local time zone never shifts a day.

export type LengthUnit = "days" | "weeks" | "months";
export type SprintLength = { count: number; unit: LengthUnit };

export const LENGTH_LIMITS: Record<LengthUnit, { one: string; many: string; max: number }> = {
  days: { one: "working day", many: "working days", max: 60 },
  weeks: { one: "week", many: "weeks", max: 26 },
  months: { one: "month", many: "months", max: 12 },
};

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function parseISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function toISO(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, n: number): void {
  d.setUTCDate(d.getUTCDate() + n);
}

function isWeekend(d: Date): boolean {
  const w = d.getUTCDay();
  return w === 0 || w === 6;
}

export function weekdaysBetween(start: string, end: string): number {
  if (end < start) return 0;
  const d = parseISO(start);
  const last = parseISO(end);
  let n = 0;
  for (; d <= last; addDays(d, 1)) if (!isWeekend(d)) n++;
  return n;
}

/** First day of the month holding most Monday to Friday days of the range; the later month on a tie. Mirrors the database's sprint_capacity_month. */
export function capacityMonth(start: string, end: string): string {
  const counts = new Map<string, number>();
  for (const d = parseISO(start), last = parseISO(end); d <= last; addDays(d, 1)) {
    if (isWeekend(d)) continue;
    const key = `${toISO(d).slice(0, 7)}-01`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best = `${start.slice(0, 7)}-01`;
  let top = 0;
  for (const [month, n] of counts) if (n > top || (n === top && month > best)) { best = month; top = n; }
  return best;
}

export function readLength(raw: string, unit: LengthUnit): SprintLength | { error: string } {
  const { many, max } = LENGTH_LIMITS[unit];
  const text = raw.trim();
  const count = Number(text);
  if (!text || !Number.isInteger(count) || count < 1 || count > max) {
    return { error: `Enter a whole number from 1 to ${max} ${many}.` };
  }
  return { count, unit };
}

export function lengthText({ count, unit }: SprintLength): string {
  const u = LENGTH_LIMITS[unit];
  return `${count} ${count === 1 ? u.one : u.many}`;
}

export function fmtDate(iso: string, withYear = false): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]}${withYear ? ` ${y}` : ""}`;
}

export function fmtRange(start: string, end: string): string {
  return `${fmtDate(start)} – ${fmtDate(end, true)}`;
}

export function monthLabel(iso: string): string {
  return `${MONTHS_LONG[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

export type NextSprint = { name: string; startDate: string; endDate: string; workingDays: number };

export function nextSprint(
  existing: { name: string; endDate: string }[],
  length: SprintLength,
  today: string,
): NextSprint {
  const latest = existing.reduce<{ name: string; endDate: string } | null>(
    (best, s) => (!best || s.endDate >= best.endDate ? s : best),
    null,
  );
  const start = parseISO(latest ? latest.endDate : today);
  if (latest) addDays(start, 1);
  const dow = start.getUTCDay();
  const n = length.count;
  let end: Date;

  if (length.unit === "months") {
    // From the 1st: whole calendar months. From another day: the day before the same date n months later.
    const y = start.getUTCFullYear();
    const m = start.getUTCMonth();
    const day = start.getUTCDate();
    const lastDay = new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate();
    end = day === 1 ? new Date(Date.UTC(y, m + n, 0)) : new Date(Date.UTC(y, m + n, Math.min(day, lastDay) - 1));
  } else if (length.unit === "weeks") {
    // Weeks run Monday to Friday. Start on the next Monday, except a new team on a
    // weekday, which starts on this week's Monday.
    if (latest || dow === 0 || dow === 6) {
      if (dow !== 1) addDays(start, (8 - dow) % 7);
    } else {
      addDays(start, 1 - dow);
    }
    end = new Date(start);
    addDays(end, 7 * n - 3);
  } else {
    while (isWeekend(start)) addDays(start, 1);
    end = new Date(start);
    for (let counted = 1; counted < n; ) {
      addDays(end, 1);
      if (!isWeekend(end)) counted++;
    }
  }

  const startDate = toISO(start);
  const endDate = toISO(end);

  // Continue the numbering of the latest sprint's prefix; without a trailing number, a "Sprint" series.
  const trailing = (name: string) => /^(.*?)(\d+)$/.exec(name);
  const prefix = (latest && trailing(latest.name)?.[1]) || "Sprint";
  const taken = new Set(existing.map((s) => s.name));
  let num = 1;
  for (const s of existing) {
    const m = trailing(s.name);
    if (m && m[1] === prefix) num = Math.max(num, Number(m[2]) + 1);
    else if (prefix === "Sprint" && m && s.name.startsWith("Sprint")) num = Math.max(num, Number(m[2]) + 1);
  }
  while (taken.has(`${prefix}${num}`)) num++;

  return { name: `${prefix}${num}`, startDate, endDate, workingDays: weekdaysBetween(startDate, endDate) };
}

export function lengthHint(next: NextSprint, unit: LengthUnit): string {
  const days = next.workingDays === 1 ? "1 working day" : `${next.workingDays} working days`;
  const note = unit === "weeks" ? " Weeks run Monday to Friday." : unit === "days" ? " Weekends are skipped." : "";
  return `Next new sprint: ${next.name}, ${fmtDate(next.startDate)} to ${fmtDate(next.endDate, true)} (${days}).${note} Existing sprints keep their dates.`;
}

export function sprintStatus(
  s: { closed: boolean; isActive: boolean; startDate: string },
  today: string,
): "Closed" | "Active" | "Upcoming" | "Open" {
  if (s.closed) return "Closed";
  if (s.isActive) return "Active";
  return s.startDate > today ? "Upcoming" : "Open";
}

/** The browser's local date as "YYYY-MM-DD" (toISOString would give the UTC date). */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
