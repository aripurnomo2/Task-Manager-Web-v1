import { describe, expect, test } from "vitest";
import { planImport } from "../../scripts/import/plan.ts";
import { checkSummary, expectedTotals, recount } from "../../scripts/import/proof.ts";
import { reportMarkdown } from "../../scripts/import/report.ts";
import type { SummaryRow } from "../../scripts/import/types.ts";
import { autoRow, book, config, qaRow } from "./rows.ts";

const line = (o: Partial<SummaryRow> = {}): SummaryRow => ({ row: 2, sprint: "Sprint7", member: "Dina Test", tasks: 2, est: 8, actual: 6, ...o });
const rows = [qaRow(), qaRow({ member: "dina test", ticket: "BILL-2" }), autoRow({ est: 0.1, actual: 0.2 }), autoRow({ ticket: "AUTO-6", est: 0.2, actual: null }),
  qaRow({ project: "OffDay", ticket: "", est: 8, actual: 8, member: "Eka Test" }), qaRow({ member: "" })];
const eka = line({ row: 3, member: "Eka Test", tasks: 3, est: 8.3, actual: 8.2 });

test("the recount adds both sheets under one sprint and reads names without case", () => {
  expect(recount(book(rows))).toEqual([
    { label: "Sprint7", member: "Dina Test", tasks: 2, est: 8, actual: 6 },
    { label: "Sprint7", member: "Eka Test", tasks: 3, est: 8.3, actual: 8.2 },
  ]);
});

describe("the summary sheet", () => {
  test("agrees", () => {
    expect(checkSummary(book(rows, { summary: [line(), eka] }))).toEqual({ compared: 2, differences: [], notListed: [] });
  });
  test("a changed number is named by sheet row, not by person", () => {
    expect(checkSummary(book(rows, { summary: [line({ actual: 7 }), eka] })).differences)
      .toEqual(["Member_Summary row 2 (Sprint7): the sheet says 2 tasks, 8 h estimate, 7 h actual; the rows give 2 tasks, 8 h estimate, 6 h actual"]);
  });
  test("a result that was never calculated is not taken as zero", () => {
    expect(checkSummary(book(rows, { summary: [line({ row: 4, tasks: null }), eka] })).differences)
      .toEqual(["Member_Summary row 4: no stored result, open and save the workbook in Google Sheets or Excel"]);
  });
  test("a person or sprint it leaves out is named, and an empty combination is fine", () => {
    expect(checkSummary(book(rows, { summary: [line(), line({ row: 5, sprint: "Sprint1", tasks: 0, est: 0, actual: 0 })] })))
      .toEqual({ compared: 2, differences: [], notListed: [{ label: "Sprint7", member: "Eka Test", tasks: 3, est: 8.3, actual: 8.2 }] });
  });
  test("a summary row under a sprint that is not one is not echoed", () => {
    expect(checkSummary(book(rows, { summary: [line({ sprint: "Dina Test" })] })).differences[0]).toMatch(/^Member_Summary row 2 \(unknown sprint\): the sheet says/);
  });
  test("an empty sheet is a difference, not a pass", () => {
    expect(checkSummary(book(rows)).differences).toEqual(["Member_Summary has no rows to compare with"]);
  });
});

test("the expected totals leave out off days and add the row placed by its date", () => {
  const raw = book([...rows, qaRow({ sprint: "", ticket: "BILL-3", est: 1, actual: 1 }), qaRow({ sprint: "", start: null, ticket: "BILL-4" })]);
  expect(expectedTotals(raw, planImport(raw, config()), {})).toEqual([
    { label: "Sprint7", member: "Dina Test", tasks: 3, est: 9, actual: 7 },
    { label: "Sprint7", member: "Eka Test", tasks: 2, est: 0.3, actual: 0.2 },
  ]);
});

test("a person is one name on both sides, whatever their first row is", () => {
  const raw = book([qaRow({ member: "dina test", project: "Leave", ticket: "" }), qaRow()]);
  const merges = { Leave: "OffDay" }, plan = planImport(raw, config({ projectMerges: merges }));
  expect(plan.members.map((m) => m.name)).toEqual(["dina test"]);
  expect(expectedTotals(raw, plan, merges)).toEqual([{ label: "Sprint7", member: "dina test", tasks: 1, est: 4, actual: 3 }]);
});

test("the report names columns that were not read", () => {
  const raw = { ...book(rows), ignored: [{ sheet: "Sprint_Backlog", column: "Reviewer", cells: 3 }] };
  expect(reportMarkdown(raw, planImport(raw, config()))).toContain("## Columns that were not read\n\n| Sheet | Column | Filled cells |\n| --- | --- | --- |\n| Sprint_Backlog | Reviewer | 3 |");
});

test("the report lists every case with its count and place", () => {
  const raw = book([...rows, qaRow({ sprint: "", start: null })], { summary: [line(), eka] });
  const text = reportMarkdown(raw, planImport(raw, config()));
  expect(text).toContain("| Tasks | 5 |");
  expect(text).toContain("| Rows not imported | 2 |");
  expect(text).toContain("## Off day with hours, set to 0 (1)\n\n- Sprint_Backlog row 4: estimate 8 and actual 8 set to 0");
  expect(text).toContain("## Not imported: no sprint and no usable date (1)\n\n- Sprint_Backlog row 6: estimate 4, actual 3");
  expect(text).toContain("## Not imported: no member (1)");
  expect(text).not.toContain("undefined");
});

test("without a config the report shows the names to choose from", () => {
  const text = reportMarkdown(book([...rows, qaRow({ project: "Biling", member: "Eka Test" })]), null);
  expect(text).toContain("| Dina Test | 2 |");
  expect(text).toContain("| Eka Test | 4 |");
  expect(text).toContain("| Biling | 1 |");
  expect(text).toContain("| Billing | 3 |");
});
