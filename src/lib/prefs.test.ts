import { afterEach, describe, expect, it } from "vitest";
import { applyTheme, loadPrefs, savePrefs } from "./prefs";

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe("prefs", () => {
  it("gives defaults when nothing is stored", () => {
    expect(loadPrefs("u1")).toEqual({ theme: "system", lists: "smart" });
  });
  it("round trips", () => {
    savePrefs("u1", { theme: "dark", lists: "all" });
    expect(loadPrefs("u1")).toEqual({ theme: "dark", lists: "all" });
  });
  it("keeps users apart", () => {
    savePrefs("u1", { theme: "dark", lists: "none" });
    expect(loadPrefs("u2")).toEqual({ theme: "system", lists: "smart" });
  });
  it("gives defaults for corrupt JSON", () => {
    localStorage.setItem("qa-prefs:u1", "{nope");
    expect(loadPrefs("u1")).toEqual({ theme: "system", lists: "smart" });
  });
  it("applies and clears the theme", () => {
    applyTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    applyTheme("system");
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});
