import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { config } from "./rows.ts";
import { day, makeWorkbook } from "./workbook.ts";

const command = join(import.meta.dirname, "../../scripts/import/build.ts");
const row = ["Sprint7", "Dina Test", "BILL-1", "Billing", "Dev", { text: "Refund email", link: "https://example.com/1" }, "High", "Done", day("2026-12-01"), null, 4, 3.5, null];
const workbook = (actual = 3.5) => makeWorkbook({
  sheets: { Sprint_Backlog: [row], "Salinan dari Member_Summary": [["Sprint7", "Dina Test", 1, 1, 0, 0, 0, 0, 1, 4, actual]], Capacity_Planning: [["Dina Test", 23, 6.4, null]] },
});

function folder(ignore = "import-data/\n") {
  const dir = mkdtempSync(join(tmpdir(), "qa-import-build-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, ".gitignore"), ignore);
  const at = (name: string) => join(dir, "import-data", name);
  return {
    has: (name: string) => existsSync(at(name)),
    read: (name: string) => readFileSync(at(name), "utf8"),
    configure: (o = {}) => { mkdirSync(join(dir, "import-data"), { recursive: true }); writeFileSync(at("config.json"), JSON.stringify(config(o))); },
    run: (...args: string[]) => {
      const r = spawnSync("node", [command, ...args], { cwd: dir, encoding: "utf8" });
      return { status: r.status, out: r.stdout + r.stderr };
    },
  };
}
const files = ["report.md", "import.sql", "proof.sql", "invite.txt"];

test("the first run writes a config to fill in and the names to choose from", () => {
  const f = folder(), r = f.run(workbook());
  expect(r.status).toBe(0);
  expect(r.out).toContain("Fill in adminName, adminEmail and siteUrl in import-data/config.json");
  expect(JSON.parse(f.read("config.json"))).toEqual({ adminName: "", adminEmail: "", siteUrl: "", projectMerges: {}, inactive: [] });
  expect(f.read("report.md")).toContain("| Dina Test | 1 |");
  expect(files.map(f.has)).toEqual([true, false, false, false]);
});

test("with a config it writes everything and prints only counts", () => {
  const f = folder();
  f.configure();
  const r = f.run(workbook());
  expect(r.out).toContain("1 tasks, 1 people, 1 tickets, 1 capacity rows, 0 rows not imported");
  expect(r.out).toContain("Member_Summary: 1 totals compared, 0 differences");
  expect(r.out).not.toMatch(/dina|billing|refund|BILL-1/i);
  expect(r.status).toBe(0);
  expect(files.map(f.has)).toEqual([true, true, true, true]);
  const code = /^https:\/\/qa\.example\.com\/join\/([A-Z0-9]{12})\n$/.exec(f.read("invite.txt"))?.[1];
  expect(f.read("import.sql")).toContain(`"code":"${code}"`);
  f.run(workbook());
  expect(f.read("invite.txt")).toContain(code); // the link stays right for a database that already has it
});

test("a config that is not complete says what is wrong", () => {
  const f = folder();
  f.configure({ adminEmail: "dina", siteUrl: "qa.example.com" });
  const r = f.run(workbook());
  expect(r.status).toBe(1);
  expect(r.out).toContain("Fill in adminEmail and siteUrl in import-data/config.json");
  expect(f.has("import.sql")).toBe(false);
});

test("totals that differ stop it and remove the sql of an earlier build", () => {
  const f = folder();
  f.configure();
  f.run(workbook());
  const r = f.run(workbook(9));
  expect(r.status).toBe(1);
  expect(r.out).toContain("Member_Summary row 2 (Sprint7)");
  expect(files.map(f.has)).toEqual([true, false, false, true]);
});

test("it writes nothing where git would see the files", () => {
  const f = folder("");
  const r = f.run(workbook());
  expect(r.status).toBe(1);
  expect(r.out).toContain("import-data/ is not ignored by git");
  expect(f.has("report.md")).toBe(false);
});

test("without a workbook it shows how to call it", () => {
  const r = folder().run();
  expect([r.status, r.out]).toEqual([1, 'Usage: npm run import:build -- "<workbook.xlsx>"\n']);
});
