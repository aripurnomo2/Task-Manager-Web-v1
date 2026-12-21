import { expect, test } from "vitest";
import { readWorkbook } from "../../scripts/import/read.ts";
import { day, makeWorkbook } from "./workbook.ts";

const url = "https://example.com/BILL-1";
const qa = ["Sprint7", "Dina Test", "BILL-1", "Billing", "Dev", url, "High", "Done", day("2026-12-01"), day("2026-12-02"), 4, 3.5, "Checked twice"];
const auto = ["Sprint7", "Auto-Sprint1", "Eka Test", "AUTO-5", "Automation Test", "Dev", null, "Low", "Blocked", day("2026-12-15"), null, null, null, null];

test("both sheets are read by their headers, although the columns differ", () => {
  const book = readWorkbook(makeWorkbook({
    sheets: {
      Sprint_Backlog: [qa], Automation_backlog: [auto],
      "Salinan dari Member_Summary": [["Sprint7", "Dina Test", 1, 1, 0, 0, 0, 0, 1, 4, 3.5]],
      Capacity_Planning: [["Dina Test", 23, 6.4, null]],
    },
  }));
  expect(book.rows).toEqual([
    { sheet: "Sprint_Backlog", row: 2, sprint: "Sprint7", weekly: "", member: "Dina Test", ticket: "BILL-1", project: "Billing", environment: "Dev",
      linkText: url, linkUrl: "", priority: "High", status: "Done", start: "2026-12-01", end: "2026-12-02", est: 4, actual: 3.5, notes: "Checked twice", notesUrl: "" },
    { sheet: "Automation_backlog", row: 2, sprint: "Sprint7", weekly: "Auto-Sprint1", member: "Eka Test", ticket: "AUTO-5", project: "Automation Test",
      environment: "Dev", linkText: "", linkUrl: "", priority: "Low", status: "Blocked", start: "2026-12-15", end: null, est: null, actual: null, notes: "", notesUrl: "" },
  ]);
  expect(book.summary).toEqual([{ row: 2, sprint: "Sprint7", member: "Dina Test", tasks: 1, est: 4, actual: 3.5 }]);
  expect(book.capacity).toEqual([{ row: 2, member: "Dina Test", workingDays: 23, hoursPerDay: 6.4, leaveDays: null }]);
  expect(book.capacitySprint).toBe("Sprint7");
  expect(book.ignored).toEqual([]);
});

test("the link behind a cell is read next to its text", () => {
  const row = (link: { text: string; link: string }, notes: string | { text: string; link: string }) => [...qa.slice(0, 5), link, ...qa.slice(6, 12), notes];
  const { rows } = readWorkbook(makeWorkbook({
    sheets: { Sprint_Backlog: [
      row({ text: "Refund email", link: url }, { text: "test sheet", link: "https://example.com/sheet" }),
      row({ text: "https://example.com/short", link: url }, "-"),
    ] },
  }));
  expect(rows.map((r) => [r.linkText, r.linkUrl, r.notes, r.notesUrl])).toEqual([
    ["Refund email", url, "test sheet", "https://example.com/sheet"],
    ["https://example.com/short", url, "-", ""],
  ]);
});

test("rows that only hold a sprint label are counted, not read, and row numbers stay those of the sheet", () => {
  const book = readWorkbook(makeWorkbook({ sheets: { Sprint_Backlog: [["Sprint7"], [], qa], Automation_backlog: [["Sprint7", "Auto-Sprint1"]] } }));
  expect(book.labelOnly).toBe(2);
  expect(book.rows.map((r) => r.row)).toEqual([4]);
});

test("a date that cannot exist is marked, and a date typed as text stays text", () => {
  const { rows } = readWorkbook(makeWorkbook({ sheets: { Sprint_Backlog: [[...qa.slice(0, 8), { serial: 6693626 }, "14/12/2026", ...qa.slice(10)]] } }));
  expect([rows[0].start, rows[0].end]).toEqual(["#INVALID", "14/12/2026"]);
});

test("a filled column nobody reads is counted by name, and Excel's escaped characters become real ones", () => {
  const book = readWorkbook(makeWorkbook({ sheets: { Sprint_Backlog: [[...qa.slice(0, 12), "one_x000D_\ntwo", "extra"], [...qa, "extra"]] }, rename: { "*info": "Reviewer" } }));
  expect(book.ignored).toEqual([{ sheet: "Sprint_Backlog", column: "Reviewer", cells: 2 }]);
  expect(book.rows[0].notes).toBe("one\r\ntwo");
});

test("a column added or moved at the front stops the import, because the weekly sprint has no header to find it by", () => {
  expect(() => readWorkbook(makeWorkbook({ sheets: {}, before: { Automation_backlog: "Squad" } })))
    .toThrow("Automation_backlog: the first columns must be the sprint, the weekly sprint without a header, and QA Member");
  expect(() => readWorkbook(makeWorkbook({ sheets: {}, before: { Sprint_Backlog: "" } }))).toThrow("Sprint_Backlog: the first columns must be the sprint and QA Member");
});

test("a changed workbook stops with the name of what is missing", () => {
  expect(() => readWorkbook(makeWorkbook({ sheets: {}, rename: { Status: "State" } }))).toThrow('Sprint_Backlog: column "Status" not found');
  expect(() => readWorkbook(makeWorkbook({ sheets: {}, omit: ["Automation_backlog"] }))).toThrow('Sheet "Automation_backlog" not found');
  expect(() => readWorkbook("/tmp/no-such-workbook.xlsx")).toThrow("Workbook not found");
});
