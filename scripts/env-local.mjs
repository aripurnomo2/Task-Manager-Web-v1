import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const notRunning = "Local Supabase is not running. Run npm run db:start.";

function parseEnv(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

let env;
try {
  env = parseEnv(execFileSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
} catch {
  console.error(notRunning);
  process.exit(1);
}
const url = env.API_URL;
const anon = env.ANON_KEY ?? env.PUBLISHABLE_KEY;
if (!url || !anon) {
  console.error(notRunning);
  process.exit(1);
}
writeFileSync(".env.local", `VITE_SUPABASE_URL=${url}\nVITE_SUPABASE_ANON_KEY=${anon}\n`);
console.log("Wrote .env.local for the local Supabase");
