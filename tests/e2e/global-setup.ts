import { execFileSync } from "node:child_process";

function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

// Puts the local stack's URL and keys in process.env for the specs. Nothing is written to disk.
export default function setup() {
  const notRunning = "Local Supabase is not running. Run npm run db:start.";
  let env: Record<string, string>;
  try {
    env = parseEnv(execFileSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    throw new Error(notRunning);
  }
  const url = env.API_URL ?? env.SUPABASE_URL;
  const anon = env.ANON_KEY ?? env.PUBLISHABLE_KEY;
  const service = env.SERVICE_ROLE_KEY ?? env.SECRET_KEY;
  if (!url || !anon || !service) throw new Error(notRunning);
  process.env.SUPABASE_URL = url;
  process.env.SUPABASE_ANON_KEY = anon;
  process.env.SUPABASE_SERVICE_KEY = service;
}
