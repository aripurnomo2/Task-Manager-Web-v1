import { spawnSync } from "node:child_process";
import { join } from "node:path";
import type { RawWorkbook } from "./types.ts";

/** Reads the workbook through Python, which is the only part that knows the file format. */
export function readWorkbook(path: string): RawWorkbook {
  const run = spawnSync("python3", [join(import.meta.dirname, "read_workbook.py"), path], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (run.error) throw new Error("Python 3 is needed to read the workbook.");
  if (run.status !== 0) throw new Error(run.stderr.trim().split("\n").at(-1) || "The workbook could not be read.");
  return JSON.parse(run.stdout) as RawWorkbook;
}
