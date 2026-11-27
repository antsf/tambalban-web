import type { Env } from "./env";
/** Test-only adapter contract; Node dependencies remain outside Worker compilation. */
export declare class SqliteTestDB {
  constructor(moderation?: boolean);
  readonly path: string;
  beforeBatch?: () => void;
  afterExecute?: () => void;
  migrate(name: string): void;
  env(mode?: "legacy" | "roles"): Env;
  sql(sql: string, ...params: unknown[]): Record<string, unknown>[];
  user(id: string, role?: "user" | "admin"): void;
  workshop(id: string, userId?: string | null, verified?: number): void;
  close(): void;
  batch(statements: { sql: string; params: unknown[] }[]): Promise<{ results: Record<string, unknown>[]; meta: { changes: number } }[]>;
}
