// Spec F9: who changed what, with the old values, and the way back.
import type { Actor } from "./admin-auth";
import type { Env } from "./env";

type Row = Record<string, string | number | null>;

async function rows(env: Env, ids: string[]): Promise<Map<string, Row>> {
  const { results } = await env.DB.prepare(`SELECT * FROM tambal_ban WHERE id IN (${ids.map(() => "?").join(", ")})`).bind(...ids).all<Row>();
  return new Map(results.map((row) => [String(row.id), row]));
}

/** D1 binds at most 100 values in one statement. */
const chunks = <T>(list: T[]): T[][] => Array.from({ length: Math.ceil(list.length / 90) }, (_, i) => list.slice(i * 90, i * 90 + 90));

/**
 * Runs a write to the given workshops and logs, per row, only what it changed. The old row is logged
 * before the write, so a failure half-way can never lose it.
 */
export async function audited(env: Env, actor: Actor, action: string, ids: string[], write: (group: string[]) => Promise<unknown>): Promise<void> {
  for (const group of chunks(ids)) {
    const before = await rows(env, group);
    const entries = [...before].map(([id, row]) => ({ log: crypto.randomUUID(), id, row }));
    if (entries.length) await env.DB.batch(entries.map((e) =>
      env.DB.prepare("INSERT INTO audit_log (id, actor_id, actor_kind, action, entity, entity_id, before) VALUES (?, ?, 'admin', ?, 'tambal_ban', ?, ?)")
        .bind(e.log, actor.id, action, e.id, JSON.stringify(e.row))));
    if (!entries.length) continue;
    try {
      await write(group);
    } catch (error) {
      await env.DB.batch(entries.map((e) => env.DB.prepare("DELETE FROM audit_log WHERE id = ?").bind(e.log)));
      throw error;
    }
    const after = await rows(env, group);
    await env.DB.batch(entries.map((e) => {
      const now = after.get(e.id);
      if (!now) return env.DB.prepare("UPDATE audit_log SET after = NULL WHERE id = ?").bind(e.log);
      const changed = Object.keys(now).filter((key) => now[key] !== e.row[key]);
      if (!changed.length) return env.DB.prepare("DELETE FROM audit_log WHERE id = ?").bind(e.log);
      const only = (row: Row) => JSON.stringify(Object.fromEntries(changed.map((key) => [key, row[key] ?? null])));
      return env.DB.prepare("UPDATE audit_log SET before = ?, after = ? WHERE id = ?").bind(only(e.row), only(now), e.log);
    }));
  }
}

export interface LogEntry {
  id: string; action: string; entity_id: string; created_at: string; actor_email: string | null;
  /** The workshop's name now, or what it was called when it was deleted. */
  name: string;
  before: Row; after: Row | null;
}

export async function history(env: Env, limit = 100): Promise<LogEntry[]> {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.action, a.entity_id, a.created_at, a.before, a.after, u.email AS actor_email, t.name
     FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN tambal_ban t ON t.id = a.entity_id
     WHERE a.entity = 'tambal_ban' ORDER BY a.created_at DESC, a.rowid DESC LIMIT ?`,
  ).bind(limit).all<Omit<LogEntry, "before" | "after" | "name"> & { before: string | null; after: string | null; name: string | null }>();
  return results.map((entry) => {
    const before = JSON.parse(entry.before ?? "{}") as Row;
    return { ...entry, before, after: entry.after ? (JSON.parse(entry.after) as Row) : null, name: entry.name ?? String(before.name ?? "(terhapus)") };
  });
}

/**
 * Puts one entry's old values back. "changed" when any of them was written again since: the newer
 * entry has to be reverted first, so nothing is overwritten unseen.
 */
export async function revert(env: Env, actor: Actor, entryId: string): Promise<"reverted" | "changed" | "gone"> {
  const entry = await env.DB.prepare("SELECT entity_id, before, after FROM audit_log WHERE id = ? AND entity = 'tambal_ban'")
    .bind(entryId).first<{ entity_id: string; before: string | null; after: string | null }>();
  if (!entry?.before || !entry.after) return "gone";
  const current = (await rows(env, [entry.entity_id])).get(entry.entity_id);
  if (!current) return "gone";
  const before = JSON.parse(entry.before) as Row;
  const after = JSON.parse(entry.after) as Row;
  // Only names that are columns of the row reach the SQL.
  const columns = Object.keys(before).filter((key) => key in current && key !== "id");
  if (!columns.length) return "gone";
  if (columns.some((key) => current[key] !== after[key])) return "changed";
  await audited(env, actor, "revert", [entry.entity_id], () =>
    env.DB.prepare(`UPDATE tambal_ban SET ${columns.map((key) => `${key} = ?`).join(", ")} WHERE id = ?`)
      .bind(...columns.map((key) => before[key]), entry.entity_id).run());
  return "reverted";
}
