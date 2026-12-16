// Shared numbers for the Dashboard and Capacity pages. Pure: today is passed in.
import type { Sprint } from "./planning";
import { fmtDate, weekdaysBetween } from "./sprint-math";
import { STATUS_ORDER } from "./task-list";
import { plural } from "./task-format";
import type { Status, Task } from "./work";

/** Tasks that count as work: OffDay entries are never counted. */
export function countable(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.isOffDay);
}

/** Sum of one hours column over every status; missing hours count as 0 and OffDay tasks as 0 hours. */
export function sumHours(tasks: Task[], key: "estHours" | "actualHours"): number {
  return countable(tasks).reduce((sum, t) => sum + (t[key] ?? 0), 0);
}

export function statusCounts(tasks: Task[]): Array<{ status: Status | null; count: number }> {
  const list = countable(tasks);
  return STATUS_ORDER
    .map((status) => ({ status, count: list.filter((t) => t.status === status).length }))
    .filter((s) => s.count > 0);
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

export type Verdict = {
  word: string; sentence: string; tone: "good" | "behind" | null;
  elapsed: number; total: number; done: number; count: number; timeP: number; workP: number;
};

export function verdict(sprint: Sprint, tasks: Task[], today: string): Verdict {
  const list = countable(tasks);
  const total = weekdaysBetween(sprint.startDate, sprint.endDate) || 1;
  const elapsed = sprint.closed
    ? total
    : today < sprint.startDate ? 0 : weekdaysBetween(sprint.startDate, today > sprint.endDate ? sprint.endDate : today);
  const done = list.filter((t) => t.status === "Done").length;
  const count = list.length;
  const timeP = elapsed / total;
  const workP = count ? done / count : 0;
  const starts = `The sprint starts ${fmtDate(sprint.startDate)}.`;
  let word: string;
  let sentence: string;
  let tone: Verdict["tone"] = null;
  if (!count) {
    word = "No tasks yet";
    // Nobody can add a task to a closed sprint, so it only says the sprint is closed (below).
    sentence = today < sprint.startDate ? starts : sprint.closed ? "" : "Add the first task to start tracking.";
  } else if (today < sprint.startDate) {
    word = "Not started";
    sentence = `${plural(count, "task is", "tasks are")} planned. ${starts}`;
  } else if (elapsed >= total) {
    word = "Sprint ended";
    sentence = `${pct(workP)} of tasks were done.`;
  } else if (workP + 0.05 >= timeP) {
    word = "On track"; tone = "good";
    sentence = `${pct(workP)} of tasks are done after ${pct(timeP)} of the working days.`;
  } else {
    word = "Behind"; tone = "behind";
    sentence = `${pct(timeP)} of the working days are used and ${pct(workP)} of tasks are done.`;
  }
  if (sprint.closed) sentence = [sentence, `${sprint.name} is closed.`].filter(Boolean).join(" ");
  return { word, sentence, tone, elapsed, total, done, count, timeP, workP };
}

export function utilization(actual: number, available: number): number {
  return available > 0 ? actual / available : 0;
}

/** The tone follows the rounded percent that pct() prints, so "100%" is never red and "70%" never yellow. */
export function utilTone(u: number): { cls: "blocked" | "done" | "progress"; word: "Overloaded" | "Optimal" | "Underutilized" } {
  const shown = Math.round(u * 100);
  if (shown > 100) return { cls: "blocked", word: "Overloaded" };
  if (shown >= 70) return { cls: "done", word: "Optimal" };
  return { cls: "progress", word: "Underutilized" };
}

/** Sprints counted toward a month (`YYYY-MM-01`), newest start first. */
export function sprintsInMonth(sprints: Sprint[], month: string): Sprint[] {
  return sprints
    .filter((s) => s.capacityMonth === month)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
}

export function weekdaysInMonth(month: string): number {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
  return weekdaysBetween(`${month.slice(0, 7)}-01`, last.toISOString().slice(0, 10));
}
