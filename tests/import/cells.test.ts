import { describe, expect, test } from "vitest";
import { fixDates, notionInfo, parseTicket, splitLinks } from "../../scripts/import/cells.ts";

const id = "0123456789abcdef0123456789abcdef";

describe("parseTicket", () => {
  test.each([
    ["BILL-1", "BILL-1", [], ""],
    [" bill-1 ", "bill-1", [], ""],
    ["MOB-210\nMOB-211", "MOB-210", ["MOB-211"], ""],
    ["MOB-210 / \nMOB-211", "MOB-210", ["MOB-211"], ""],
    ["MOB-210\nmob-210", "MOB-210", [], ""],
    ["MOB-1 (web) /\nMOB-2 (app)", "MOB-1", ["MOB-2"], "MOB-1 (web) / MOB-2 (app)"],
    ["BILL-9 (Point 3 AC2: Refund", "BILL-9", [], "BILL-9 (Point 3 AC2: Refund"],
    ["Payment  Gateway", "Payment Gateway", [], ""],
    ["Regression for BILL-9", "Regression for BILL-9", [], ""],
    ["-", null, [], ""],
    ["  ", null, [], ""],
    ["", null, [], ""],
  ])("%j", (cell, code, others, rest) => {
    expect(parseTicket(cell)).toEqual({ code, others, rest });
  });
});

describe("notionInfo", () => {
  test.each([
    [`https://www.notion.so/team/Refund-email-BILL-12-${id}`, { pageId: id, code: "BILL-12", title: "Refund email" }],
    [`https://www.notion.so/BILL-12-Refund-email-${id}?pvs=4`, { pageId: id, code: "BILL-12", title: "Refund email" }],
    [`https://team.notion.site/Refund-email-${id}`, { pageId: id, code: null, title: "Refund email" }],
    [`https://www.notion.so/${id}`, { pageId: id, code: null, title: null }],
    [`https://www.notion.so/team/ffffffffffffffffffffffffffffffff?v=1&p=${id}`, { pageId: id, code: null, title: null }],
    ["https://www.notion.so/%E0%A4%A", { pageId: null, code: null, title: null }],
    [`https://example.com/Refund-email-${id}`, { pageId: null, code: null, title: null }],
    ["not a link", { pageId: null, code: null, title: null }],
  ])("%s", (url, info) => {
    expect(notionInfo(url)).toEqual(info);
  });
});

describe("fixDates", () => {
  const june = { start: "2026-06-01", end: "2026-06-30" };
  const december = { start: "2026-12-01", end: "2026-12-31" };
  test.each([
    ["inside the sprint", "2026-06-02", "2026-06-03", june, "2026-06-02", "2026-06-03", []],
    ["day and month swapped", "2026-09-06", "2026-10-06", june, "2026-06-09", "2026-06-10", ["start swapped", "end swapped"]],
    ["a few days early", "2026-11-30", "2026-12-02", december, "2026-11-30", "2026-12-02", ["start kept outside sprint"]],
    ["finished late", "2026-06-29", "2026-07-02", june, "2026-06-29", "2026-07-02", ["end kept outside sprint"]],
    ["unreadable", "#INVALID", "#VALUE!", june, null, null, ["start emptied", "end emptied"]],
    ["too late or too early", "2027-02-01", "2026-04-30", december, null, null, ["start emptied", "end emptied"]],
    ["a bare number", 46000, null, december, null, null, ["start emptied"]],
    ["typed as text", "14/12/2026", "15/12/2026", december, "2026-12-14", "2026-12-15", []],
    ["a day that does not exist", "31/11/2026", null, december, null, null, ["start emptied"]],
    ["end before start", "2026-12-10", "2026-12-08", december, "2026-12-10", null, ["end before start"]],
    ["empty", null, null, december, null, null, []],
    ["no sprint", "2026-07-06", null, null, "2026-07-06", null, []],
  ] as const)("%s", (_, start, end, sprint, fixedStart, fixedEnd, notes) => {
    expect(fixDates(start, end, sprint)).toEqual({ start: fixedStart, end: fixedEnd, notes });
  });
});

describe("splitLinks", () => {
  const a = "https://example.com/a", b = "https://example.com/b";
  test.each([
    ["a plain link", a, "", a, [], null],
    ["a link that points elsewhere", a, b, b, [], null],
    ["two links in one cell", `${a}\n${b}`, "", a, [b], null],
    ["two links, the cell points to the first", `${a} ${b}`, a, a, [b], null],
    ["a title with a link behind it", "Refund email", a, a, [], "Refund email"],
    ["a title without a link", "Refund  email", "", null, [], "Refund email"],
    ["a dash", "-", "", null, [], null],
    ["nothing", "", "", null, [], null],
    ["a target that is not a web address", "Refund email", "mailto:dina@example.com", null, [], "Refund email"],
  ])("%s", (_, text, target, url, more, title) => {
    expect(splitLinks(text, target)).toEqual({ url, more, title });
  });
});
