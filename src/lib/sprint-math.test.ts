import { describe, expect, it } from "vitest";
import {
  capacityMonth,
  fmtDate,
  fmtRange,
  lengthHint,
  localToday,
  lengthText,
  monthLabel,
  nextSprint,
  readLength,
  sprintStatus,
  weekdaysBetween,
  type LengthUnit,
} from "./sprint-math";

const NONE = null;

describe("nextSprint dates", () => {
  const cases: [string, string | null, number, LengthUnit, string, string, string, number][] = [
    ["month after a month end", "2027-01-31", 1, "months", "2026-12-16", "2027-02-01", "2027-02-28", 20],
    ["month across year end", "2026-12-31", 1, "months", "2026-12-16", "2027-01-01", "2027-01-31", 21],
    ["month from the 15th", "2027-01-14", 1, "months", "2026-12-16", "2027-01-15", "2027-02-14", 21],
    ["month from the 31st", "2027-01-30", 1, "months", "2026-12-16", "2027-01-31", "2027-02-27", 20],
    ["two months", "2026-12-31", 2, "months", "2026-12-16", "2027-01-01", "2027-02-28", 41],
    ["new team months", NONE, 1, "months", "2026-12-16", "2026-12-16", "2027-01-15", 23],
    ["week after a Friday", "2026-12-18", 1, "weeks", "2026-12-16", "2026-12-21", "2026-12-25", 5],
    ["week after a mid-week end", "2026-12-16", 1, "weeks", "2026-12-16", "2026-12-21", "2026-12-25", 5],
    ["two weeks", "2026-12-18", 2, "weeks", "2026-12-16", "2026-12-21", "2027-01-01", 10],
    ["new team weeks midweek", NONE, 1, "weeks", "2026-12-16", "2026-12-14", "2026-12-18", 5],
    ["new team weeks on Sunday", NONE, 1, "weeks", "2026-12-20", "2026-12-21", "2026-12-25", 5],
    ["new team weeks on Saturday", NONE, 1, "weeks", "2026-12-19", "2026-12-21", "2026-12-25", 5],
    ["ten working days", "2026-12-18", 10, "days", "2026-12-16", "2026-12-21", "2027-01-01", 10],
    ["new team days on Saturday", NONE, 5, "days", "2026-12-19", "2026-12-21", "2026-12-25", 5],
  ];
  it.each(cases)("%s", (_label, lastEnd, count, unit, today, start, end, days) => {
    const existing = lastEnd ? [{ name: "Sprint1", endDate: lastEnd }] : [];
    expect(nextSprint(existing, { count, unit }, today)).toMatchObject({
      startDate: start,
      endDate: end,
      workingDays: days,
    });
  });
});

describe("nextSprint names", () => {
  const len = { count: 1, unit: "weeks" as const };
  const name = (existing: { name: string; endDate: string }[]) =>
    nextSprint(existing, len, "2026-12-16").name;

  it("continues the numbering of the latest sprint", () => {
    expect(name([{ name: "Sprint7", endDate: "2026-12-01" }])).toBe("Sprint8");
    expect(name([{ name: "Release 3", endDate: "2026-12-01" }])).toBe("Release 4");
  });
  it("starts Sprint1 with no sprints", () => {
    expect(name([])).toBe("Sprint1");
  });
  it("skips names already taken and uses the highest number", () => {
    expect(
      name([
        { name: "Sprint9", endDate: "2026-11-01" },
        { name: "Sprint2", endDate: "2026-12-01" },
      ]),
    ).toBe("Sprint10");
  });
  it("starts a Sprint series when the latest name has no number", () => {
    expect(
      name([
        { name: "Sprint4", endDate: "2026-11-01" },
        { name: "Hardening", endDate: "2026-12-01" },
      ]),
    ).toBe("Sprint5");
    expect(name([{ name: "Hardening", endDate: "2026-12-01" }])).toBe("Sprint1");
  });
});

describe("weekdaysBetween", () => {
  it("counts inclusive weekdays", () => {
    expect(weekdaysBetween("2026-12-01", "2026-12-31")).toBe(23);
    expect(weekdaysBetween("2026-12-19", "2026-12-20")).toBe(0);
    expect(weekdaysBetween("2026-12-31", "2027-01-01")).toBe(2);
  });
  it("is 0 when end is before start", () => {
    expect(weekdaysBetween("2026-12-10", "2026-12-01")).toBe(0);
  });
});

describe("readLength", () => {
  it("rejects bad input", () => {
    for (const raw of ["", "0", "1.5", "27", "abc"]) {
      expect(readLength(raw, "weeks")).toEqual({ error: "Enter a whole number from 1 to 26 weeks." });
    }
    expect(readLength("61", "days")).toEqual({ error: "Enter a whole number from 1 to 60 working days." });
  });
  it("accepts valid input", () => {
    expect(readLength("26", "weeks")).toEqual({ count: 26, unit: "weeks" });
    expect(readLength(" 3 ", "months")).toEqual({ count: 3, unit: "months" });
  });
});

describe("text helpers", () => {
  it("lengthText", () => {
    expect(lengthText({ count: 1, unit: "months" })).toBe("1 month");
    expect(lengthText({ count: 3, unit: "weeks" })).toBe("3 weeks");
    expect(lengthText({ count: 10, unit: "days" })).toBe("10 working days");
  });
  it("lengthHint", () => {
    const next = nextSprint(
      [{ name: "Sprint8", endDate: "2027-01-31" }],
      { count: 1, unit: "months" },
      "2026-12-16",
    );
    expect(lengthHint(next, "months")).toBe(
      "Next new sprint: Sprint9, 1 Feb to 28 Feb 2027 (20 working days). Existing sprints keep their dates.",
    );
    expect(lengthHint(next, "weeks")).toContain(" Weeks run Monday to Friday. Existing");
    expect(lengthHint(next, "days")).toContain(" Weekends are skipped. Existing");
  });
  it("dates", () => {
    expect(fmtDate("2026-12-01")).toBe("1 Dec");
    expect(fmtDate("2026-12-31", true)).toBe("31 Dec 2026");
    expect(fmtRange("2026-12-01", "2026-12-31")).toBe("1 Dec – 31 Dec 2026");
    expect(monthLabel("2026-12-15")).toBe("December 2026");
  });
});

describe("sprintStatus", () => {
  const today = "2026-12-15";
  it("applies precedence", () => {
    expect(sprintStatus({ closed: true, isActive: true, startDate: "2027-01-01" }, today)).toBe("Closed");
    expect(sprintStatus({ closed: false, isActive: true, startDate: "2027-01-01" }, today)).toBe("Active");
    expect(sprintStatus({ closed: false, isActive: false, startDate: "2027-01-01" }, today)).toBe("Upcoming");
    expect(sprintStatus({ closed: false, isActive: false, startDate: today }, today)).toBe("Open");
  });
});

describe("localToday", () => {
  it("uses the local calendar date, not the UTC one", () => {
    expect(localToday(new Date(2026, 11, 31, 23, 30))).toBe("2026-12-31");
    expect(localToday(new Date(2026, 0, 5, 0, 10))).toBe("2026-01-05");
  });
});

describe("capacityMonth", () => {
  it.each([
    ["inside one month", "2026-12-01", "2026-12-31", "2026-12-01"],
    ["the month with more weekdays", "2026-11-23", "2026-12-11", "2026-12-01"],
    ["a tie goes to the later month", "2026-11-30", "2026-12-01", "2026-12-01"],
    ["across the year end", "2026-12-28", "2027-01-15", "2027-01-01"],
    ["only a weekend: the start month", "2026-12-05", "2026-12-06", "2026-12-01"],
  ])("%s", (_name, start, end, expected) => {
    expect(capacityMonth(start, end)).toBe(expected);
  });
});
