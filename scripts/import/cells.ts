// The cleaning rules for single cells (PRD section 8). Pure functions, no knowledge of the other rows.
import type { Cell } from "./types.ts";

export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
export const isBlank = (text: string) => /^[-\s]*$/.test(text);

/** The first ticket number is the ticket. A cell without a number is the name of the work. */
export function parseTicket(cell: string): { code: string | null; others: string[]; rest: string } {
  const text = oneLine(cell);
  if (isBlank(text)) return { code: null, others: [], rest: "" };
  const number = /[A-Za-z][A-Za-z0-9]*-\d+/g;
  const [code, ...more] = text.match(number) ?? [];
  if (!code || !text.startsWith(code)) return { code: text, others: [], rest: "" };
  const seen = new Set([code.toLowerCase()]);
  const others = more.filter((c) => !seen.has(c.toLowerCase()) && seen.add(c.toLowerCase()));
  const extra = /[^\s/,;&+-]/.test(text.replace(number, ""));
  return { code, others, rest: extra ? text : "" };
}

/** Page id, ticket number and title from a Notion address such as .../Refund-email-BILL-12-<32 hex>. */
export function notionInfo(url: string): { pageId: string | null; code: string | null; title: string | null } {
  const none = { pageId: null, code: null, title: null };
  let slug: string, page: string | null, isView: boolean;
  try {
    const at = new URL(url);
    if (!/(^|\.)notion\.(so|site|com)$/.test(at.hostname)) return none;
    page = at.searchParams.get("p");
    isView = at.searchParams.has("v");
    slug = decodeURIComponent(at.pathname.split("/").at(-1) ?? "");
  } catch {
    return none;
  }
  // "p" is the page opened on top of a list; the path is then the list, not the ticket.
  if (page && /^[0-9a-f]{32}$/.test(page)) return { pageId: page, code: null, title: null };
  const [, words, pageId] = /^(.*?)-?([0-9a-f]{32})$/.exec(slug) ?? [];
  // A view of something without a title is a list. A ticket page can have a view too, but it carries its title.
  if (!pageId || (!words && isView)) return none;
  const code = /(?:^|-)([A-Z][A-Z0-9]*-\d+)(?=-|$)/.exec(words)?.[1] ?? null;
  const title = oneLine((code ? words.replace(code, "") : words).replace(/-+/g, " "));
  return { pageId, code, title: title || null };
}

export type DateNote =
  | "start swapped" | "end swapped" | "start kept outside sprint" | "end kept outside sprint"
  | "start emptied" | "end emptied" | "end before start";

type Range = { start: string; end: string };

// The spreadsheet starts in June 2026. A date before this, or long after its sprint, is a typing mistake, not work.
const EARLIEST = "2026-05-01", LATEST = "2027-01-31";
function latest(sprint: Range | null): string {
  if (!sprint) return LATEST;
  const monthLater = new Date(Date.parse(`${sprint.end}T00:00:00Z`) + 31 * 86_400_000).toISOString().slice(0, 10);
  return monthLater > LATEST ? monthLater : LATEST;
}

export function readDate(cell: Cell): string | null {
  const text = String(cell);
  const typed = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  const iso = typed ? `${typed[3]}-${typed[2].padStart(2, "0")}-${typed[1].padStart(2, "0")}` : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

function fixDate(cell: Cell, sprint: Range | null, swap: boolean): { date: string | null; note: "swapped" | "kept outside sprint" | "emptied" | null } {
  if (cell === null) return { date: null, note: null };
  const date = readDate(cell);
  if (!date) return { date: null, note: "emptied" };
  const inside = (d: string) => !sprint || (d >= sprint.start && d <= sprint.end);
  if (inside(date)) return { date, note: null };
  if (swap) {
    const [y, m, d] = date.split("-");
    const swapped = readDate(`${y}-${d}-${m}`);
    if (swapped && inside(swapped)) return { date: swapped, note: "swapped" };
  }
  if (date < EARLIEST || date > latest(sprint)) return { date: null, note: "emptied" };
  return { date, note: "kept outside sprint" };
}

export function fixDates(start: Cell, end: Cell, sprint: Range | null): { start: string | null; end: string | null; notes: DateNote[] } {
  let a = fixDate(start, sprint, true), b = fixDate(end, sprint, true);
  const typedStart = readDate(start), typedEnd = readDate(end);
  // Two dates in the right order are not a mix-up of day and month if swapping turns them around.
  if (a.date && b.date && b.date < a.date && typedStart && typedEnd && typedStart <= typedEnd) {
    a = fixDate(start, sprint, false);
    b = fixDate(end, sprint, false);
  }
  const notes: DateNote[] = [];
  if (a.note) notes.push(`start ${a.note}`);
  if (b.note) notes.push(`end ${b.note}`);
  if (a.date && b.date && b.date < a.date) return { start: a.date, end: null, notes: [...notes, "end before start"] };
  return { start: a.date, end: b.date, notes };
}

export function samePage(a: string, b: string): boolean {
  const page = notionInfo(a).pageId;
  return (!!page && page === notionInfo(b).pageId) || a.replace(/[?#].*$/, "") === b.replace(/[?#].*$/, "");
}

/** The ticket link, further links from the same cell, and the text that is not a link. */
export function splitLinks(text: string, target: string): { url: string | null; more: string[]; title: string | null } {
  const web = /https?:\/\/\S+?(?=https?:\/\/|\s|$)/gi;
  let urls = text.match(web) ?? [];
  // The cell opens its target. The address it shows is kept as well, unless it is the same page.
  if (/^https?:\/\//i.test(target)) urls = [target, ...urls.filter((u) => !samePage(u, target))];
  const [url = null, ...more] = [...new Set(urls)];
  const title = oneLine(text.replace(web, ""));
  return { url, more, title: isBlank(title) ? null : title };
}
