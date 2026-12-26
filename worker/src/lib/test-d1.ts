// For tests: a real local D1 (workerd) with the committed migrations applied, so SQL is checked too.
// @ts-expect-error Vitest runs in Node; Worker production deliberately has no Node ambient types.
import { readFileSync, readdirSync } from "node:fs";
import type { Env } from "./env";

/** One statement per entry; a trigger body keeps its own semicolons until END. */
function statements(sql: string): string[] {
  const out: string[] = [];
  let buffer = "";
  for (const line of sql.split("\n")) {
    if (line.trim().startsWith("--")) continue;
    buffer += line + "\n";
    const done = /^\s*CREATE TRIGGER/i.test(buffer) ? /^\s*END;/i.test(line) : /;\s*(--.*)?$/.test(line);
    if (done) { out.push(buffer.trim()); buffer = ""; }
  }
  return out;
}

export async function localD1(): Promise<{ env: Env; dispose: () => Promise<void> }> {
  const { getPlatformProxy } = await import("wrangler" as string);
  const proxy = await getPlatformProxy({ persist: false });
  const env = proxy.env as Env;
  // @ts-expect-error Node ESM URL exists in Vitest, not the Worker type library.
  const dir = new URL("../../migrations/d1/", import.meta.url);
  for (const file of (readdirSync(dir) as string[]).sort()) {
    for (const sql of statements(readFileSync(new URL(file, dir), "utf8"))) await env.DB.prepare(sql).run();
  }
  return { env, dispose: proxy.dispose };
}
