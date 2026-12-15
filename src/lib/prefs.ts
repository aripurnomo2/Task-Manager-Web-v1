export type ThemePref = "system" | "light" | "dark";
export type ListPref = "smart" | "all" | "none";
export type Prefs = { theme: ThemePref; lists: ListPref };

const DEFAULTS: Prefs = { theme: "system", lists: "smart" };
const key = (userId: string) => `qa-prefs:${userId}`;

export function loadPrefs(userId: string): Prefs {
  try {
    const raw = localStorage.getItem(key(userId));
    if (!raw) return { ...DEFAULTS };
    const p = JSON.parse(raw) as Partial<Prefs> | null;
    return {
      theme: p?.theme === "light" || p?.theme === "dark" || p?.theme === "system" ? p.theme : DEFAULTS.theme,
      lists: p?.lists === "smart" || p?.lists === "all" || p?.lists === "none" ? p.lists : DEFAULTS.lists,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePrefs(userId: string, prefs: Prefs): void {
  try {
    localStorage.setItem(key(userId), JSON.stringify(prefs));
  } catch {
    // Storage unavailable: the choice lasts until the page closes.
  }
}

export function applyTheme(theme: ThemePref): void {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}
