import type { Env } from "./env";

/**
 * A merge to main deploys at once while D1 migrations are run by hand, so code that needs a new column
 * asks first and keeps working without it. Drop the check once the migration is applied everywhere.
 */
export async function hasColumn(env: Env, table: "tambal_ban" | "users", column: string): Promise<boolean> {
  try {
    await env.DB.prepare(`SELECT ${column} FROM ${table} LIMIT 0`).all();
    return true;
  } catch {
    return false;
  }
}
