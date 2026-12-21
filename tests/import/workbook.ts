import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** A plain value, a real date cell, a date cell with a raw serial number, or a text with a link behind it. */
export type SheetCell = string | number | null | { date: string } | { serial: number } | { text: string; link: string };
export type WorkbookSpec = {
  sheets: Partial<Record<"Sprint_Backlog" | "Automation_backlog" | "Salinan dari Member_Summary" | "Capacity_Planning", SheetCell[][]>>;
  capacitySprint?: string;
  rename?: Record<string, string>;
  omit?: string[];
  /** Header of an extra column to put right before QA Member. */
  before?: Record<string, string>;
};

export const day = (date: string): SheetCell => ({ date });

/** Writes an invented workbook to a temporary folder and returns its path. */
export function makeWorkbook(spec: WorkbookSpec): string {
  const file = join(mkdtempSync(join(tmpdir(), "qa-import-")), "book.xlsx");
  execFileSync("python3", [join(import.meta.dirname, "make_workbook.py"), file], { input: JSON.stringify(spec) });
  return file;
}
