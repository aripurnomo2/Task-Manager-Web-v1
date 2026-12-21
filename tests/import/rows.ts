import type { ImportConfig } from "../../scripts/import/plan.ts";
import type { CapacityRow, RawRow, RawWorkbook, SummaryRow } from "../../scripts/import/types.ts";

/** One invented row; `row` defaults to 2 and `book` numbers the rows itself. */
export const qaRow = (o: Partial<RawRow> = {}): RawRow => ({
  sheet: "Sprint_Backlog", row: 0, sprint: "Sprint7", weekly: "", member: "Dina Test", ticket: "BILL-1", project: "Billing", environment: "Dev",
  linkText: "", linkUrl: "", priority: "High", status: "Done", start: "2026-12-02", end: "2026-12-03", est: 4, actual: 3, notes: "", notesUrl: "", ...o,
});
export const autoRow = (o: Partial<RawRow> = {}): RawRow =>
  qaRow({ sheet: "Automation_backlog", weekly: "Auto-Sprint1", member: "Eka Test", ticket: "AUTO-5", project: "Automation Test", start: "2026-12-15", end: "2026-12-16", ...o });

export function book(rows: RawRow[], o: { summary?: SummaryRow[]; capacity?: CapacityRow[]; capacitySprint?: string } = {}): RawWorkbook {
  const next = { Sprint_Backlog: 2, Automation_backlog: 2 };
  return { rows: rows.map((r) => ({ ...r, row: r.row || next[r.sheet]++ })), labelOnly: 0, ignored: [], summary: [], capacity: [], capacitySprint: "Sprint7", ...o };
}

export const config = (o: Partial<ImportConfig> = {}): ImportConfig =>
  ({ adminName: "Dina Test", adminEmail: "dina@example.com", siteUrl: "https://qa.example.com", projectMerges: {}, inactive: [], ...o });
