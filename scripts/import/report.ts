import { isBlank, oneLine } from "./cells.ts";
import { keyOf, type ImportPlan, type NoticeKind } from "./plan.ts";
import { checkSummary } from "./proof.ts";
import type { RawWorkbook } from "./types.ts";

// In reading order: what is missing from the app, what to check by hand, what was changed, what is only good to know.
const SECTIONS: Record<NoticeKind, string> = {
  "no sprint": "Not imported: no sprint and no usable date",
  "no member": "Not imported: no member",
  "possible double": "Possible doubles, all imported",
  "start emptied": "Start date could not be right, left empty",
  "end emptied": "End date could not be right, left empty",
  "end before start": "End date was before the start date, left empty",
  "sprint from date": "Sprint column was empty, taken from the weekly sprint or the start date",
  "off day hours": "Off day with hours, set to 0",
  "start swapped": "Start date: day and month were swapped",
  "end swapped": "End date: day and month were swapped",
  "project merged": "Project merged with another spelling",
  "several tickets": "Several tickets in one cell, kept as one task on the first",
  "text beside ticket": "Ticket cell held more than numbers, its text is in the notes",
  "ticket from link": "No ticket number, ticket taken from the Notion link",
  "ticket from name": "No ticket number, the name of the work is the ticket",
  "no ticket": "No ticket",
  "missing value": "Empty columns, left empty",
  "no priority": "No priority",
  "link text to title": "Link column held a title, moved to the title",
  "other title": "Title differs from the first one of this ticket, not used",
  "start kept outside sprint": "Start date outside the sprint, kept",
  "end kept outside sprint": "End date outside the sprint, kept",
};

const cell = (text: string | number) => String(text).replace(/\|/g, "\\|");
const table = (head: string[], rows: (string | number)[][]) =>
  [head, head.map(() => "---"), ...rows].map((r) => `| ${r.map(cell).join(" | ")} |`).join("\n");

function spellings(texts: string[]): (string | number)[][] {
  const count = new Map<string, number>();
  for (const t of texts.filter((t) => !isBlank(t)).map(oneLine)) count.set(t, (count.get(t) ?? 0) + 1);
  // One line per spelling, except when only the case differs: the import already treats those as one.
  const byKey = new Map<string, [string, number]>();
  for (const [t, n] of count) byKey.set(keyOf(t), [byKey.get(keyOf(t))?.[0] ?? t, (byKey.get(keyOf(t))?.[1] ?? 0) + n]);
  return [...byKey.values()].sort(([a], [b]) => a.localeCompare(b));
}

export function reportMarkdown(raw: RawWorkbook, plan: ImportPlan | null): string {
  const people = table(["Person", "Rows"], spellings(raw.rows.map((r) => r.member)));
  const projects = table(["Project", "Rows"], spellings(raw.rows.map((r) => r.project)));
  const parts = ["# Import report", "This file holds real team data. Keep it on this computer."];
  if (!plan) return [...parts, "## People", people, "## Projects", projects].join("\n\n") + "\n";

  const { compared, differences, notListed } = checkSummary(raw);
  parts.push(table(["What", "Count"], [
    ["Filled rows in the workbook", raw.rows.length], ["Tasks", plan.tasks.length], ["Rows not imported", plan.skipped.length],
    ["Rows with only a sprint label, ignored", raw.labelOnly], ["People", plan.members.length], ["Projects", plan.projects.length],
    ["Tickets", plan.tickets.length], ["Capacity rows", plan.capacity.length], ["Totals compared with Member_Summary", compared], ["Totals that differ", differences.length],
  ]));
  parts.push("## Sprints", table(["Type", "Sprint", "Start", "End", "Working days", "State", "Tasks"], plan.sprints.map((s) => [
    s.track === "qa" ? "QA task" : "Automation", s.name, s.start, s.end, s.workingDays, s.active ? "Active" : s.closed ? "Closed" : "Open",
    plan.tasks.filter((t) => t.track === s.track && t.sprint === s.name).length,
  ])));
  if (raw.ignored.length) parts.push("## Columns that were not read", table(["Sheet", "Column", "Filled cells"], raw.ignored.map((c) => [c.sheet, c.column, c.cells])));
  if (notListed.length) parts.push("## Not in Member_Summary, checked against the rows only",
    table(["Sprint", "Person", "Tasks", "Estimate", "Actual"], notListed.map((t) => [t.label, t.member, t.tasks, t.est, t.actual])));
  for (const [kind, title] of Object.entries(SECTIONS)) {
    const found = plan.notices.filter((n) => n.kind === kind);
    if (found.length) parts.push(`## ${title} (${found.length})`, found.map((n) => `- ${n.sheet} row ${n.row}${n.detail ? `: ${oneLine(n.detail)}` : ""}`).join("\n"));
  }
  return [...parts, "## People", people, "## Projects", projects].join("\n\n") + "\n";
}
