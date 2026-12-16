import { describe, expect, it } from "vitest";
import { dateRange, hours, hoursOrDash, plural, sprintLabel } from "./task-format";

describe("hours", () => {
  it("formats at most one decimal with no trailing .0", () => {
    expect(hours(2)).toBe("2");
    expect(hours(2.54)).toBe("2.5");
    expect(hours(0)).toBe("0");
    expect(hours(null)).toBe("");
    expect(hours(NaN)).toBe("");
  });
});

describe("hoursOrDash", () => {
  it("shows an en dash when empty", () => {
    expect(hoursOrDash(null)).toBe("–");
    expect(hoursOrDash(1.5)).toBe("1.5");
  });
});

describe("dateRange", () => {
  it("formats the range forms", () => {
    expect(dateRange(null, null)).toBe("No dates");
    expect(dateRange("2026-12-01", "2026-12-01")).toBe("1 Dec");
    expect(dateRange("2026-12-01", "2026-12-04")).toBe("1 Dec – 4 Dec");
    expect(dateRange("2026-12-01", null)).toBe("From 1 Dec");
    expect(dateRange(null, "2026-12-04")).toBe("Until 4 Dec");
  });
});

describe("plural", () => {
  it("picks the singular only for one", () => {
    expect(plural(1, "task", "tasks")).toBe("1 task");
    expect(plural(0, "task", "tasks")).toBe("0 tasks");
    expect(plural(3, "task", "tasks")).toBe("3 tasks");
  });
});

describe("sprintLabel", () => {
  it("joins the name and the short date range", () => {
    expect(sprintLabel({ name: "Sprint7", startDate: "2026-12-01", endDate: "2026-12-31" })).toBe("Sprint7 (1 Dec to 31 Dec)");
  });
});
