import { execFileSync } from "node:child_process";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    supabaseUrl: string;
    supabaseAnonKey: string;
    supabaseServiceKey: string;
  }
}

function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

// Reads the URL and keys from the running local stack. Nothing is written to disk.
export default function setup(project: TestProject) {
  let env: Record<string, string>;
  try {
    env = parseEnv(execFileSync("npx", ["supabase", "status", "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    throw new Error("Local Supabase is not running. Run npm run db:start.");
  }
  const url = env.API_URL ?? env.SUPABASE_URL;
  const anon = env.ANON_KEY ?? env.PUBLISHABLE_KEY;
  const service = env.SERVICE_ROLE_KEY ?? env.SECRET_KEY;
  if (!url || !anon || !service) throw new Error("Local Supabase is not running. Run npm run db:start.");
  project.provide("supabaseUrl", url);
  project.provide("supabaseAnonKey", anon);
  project.provide("supabaseServiceKey", service);
}
