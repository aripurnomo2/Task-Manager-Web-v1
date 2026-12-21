// npm run import:build -- "<workbook.xlsx>"
// Reads the workbook and writes the report and the SQL to import-data/. Prints counts, never names.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { planImport, type ImportConfig } from "./plan.ts";
import { checkSummary, expectedTotals } from "./proof.ts";
import { readWorkbook } from "./read.ts";
import { reportMarkdown } from "./report.ts";
import { importSql, inviteCode, proofSql } from "./sql.ts";

const TEAM = "Portament", FOLDER = "import-data";
const EMPTY: ImportConfig = { adminName: "", adminEmail: "", siteUrl: "", projectMerges: {}, inactive: [] };
const path = (name: string) => `${FOLDER}/${name}`;

function toFillIn(c: ImportConfig): string[] {
  return [
    !c.adminName.trim() && "adminName",
    !/^\S+@\S+\.\S+$/.test(c.adminEmail.trim()) && "adminEmail",
    !/^https?:\/\/\S+$/.test(c.siteUrl.trim()) && "siteUrl",
  ].filter((x) => x !== false);
}

function main(workbook: string | undefined): void {
  if (!workbook) throw new Error('Usage: npm run import:build -- "<workbook.xlsx>"');
  if (spawnSync("git", ["check-ignore", "-q", path("import.sql")]).status !== 0)
    throw new Error(`${FOLDER}/ is not ignored by git. Nothing was written, because the files hold real team data.`);
  // An old file must not be run by mistake when this build stops halfway.
  for (const name of ["import.sql", "proof.sql"]) rmSync(path(name), { force: true });

  const raw = readWorkbook(workbook);
  const { compared, differences } = checkSummary(raw);
  mkdirSync(FOLDER, { recursive: true });
  console.log(`Member_Summary: ${compared} totals compared, ${differences.length} differences`);

  const isNew = !existsSync(path("config.json"));
  if (isNew) writeFileSync(path("config.json"), `${JSON.stringify(EMPTY, null, 2)}\n`);
  let config: ImportConfig;
  try {
    config = { ...EMPTY, ...JSON.parse(readFileSync(path("config.json"), "utf8")) };
  } catch {
    throw new Error(`${path("config.json")} is not valid JSON.`);
  }
  const empty = toFillIn(config);
  if (empty.length) {
    writeFileSync(path("report.md"), reportMarkdown(raw, null));
    const list = new Intl.ListFormat("en-GB").format(empty);
    const message = `Fill in ${list} in ${path("config.json")}, then run this again. ${path("report.md")} lists the people and projects to choose from.`;
    if (!isNew) throw new Error(message);
    return console.log(message);
  }

  const plan = planImport(raw, config);
  writeFileSync(path("report.md"), reportMarkdown(raw, plan));
  if (differences.length) throw new Error(["The workbook does not agree with its own totals. No SQL was written.", ...differences].join("\n"));

  const expected = expectedTotals(raw, plan, config.projectMerges);
  const known = existsSync(path("invite.txt")) ? /\/join\/([A-Z0-9]{12})\s*$/.exec(readFileSync(path("invite.txt"), "utf8"))?.[1] : undefined;
  const code = known ?? inviteCode();
  writeFileSync(path("import.sql"), importSql(plan, expected, { teamName: TEAM, adminEmail: config.adminEmail, inviteCode: code }));
  writeFileSync(path("proof.sql"), proofSql(plan, expected, TEAM));
  writeFileSync(path("invite.txt"), `${config.siteUrl.trim().replace(/\/+$/, "")}/join/${code}\n`);
  console.log(`${plan.tasks.length} tasks, ${plan.members.length} people, ${plan.tickets.length} tickets, ${plan.capacity.length} capacity rows, ${plan.skipped.length} rows not imported`);
  console.log(`Read ${path("report.md")}, then run ${path("import.sql")}. The admin's invite link is in ${path("invite.txt")}.`);
}

try {
  main(process.argv[2]);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
