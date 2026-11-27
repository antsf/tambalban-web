import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Isolated real SQLite. No credentials, remote connections or canned query results.
const PYTHON = String.raw`
import json, sqlite3, sys
p = json.load(sys.stdin)
c = sqlite3.connect(p['path'], timeout=20)
c.row_factory = sqlite3.Row
c.execute('PRAGMA foreign_keys=ON')
try:
    if 'script' in p:
        c.executescript(p['script'])
        result = []
    else:
        c.execute('BEGIN IMMEDIATE')
        result = []
        for q in p['queries']:
            cursor = c.execute(q['sql'], q['params'])
            rows = [dict(r) for r in cursor.fetchall()] if cursor.description else []
            result.append({'success': True, 'results': rows, 'meta': {'changes': max(0, cursor.rowcount)}})
        c.commit()
    print(json.dumps(result))
except Exception as e:
    c.rollback()
    print(str(e), file=sys.stderr)
    sys.exit(1)
finally:
    c.close()
`;
class Statement {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new Statement(this.db, this.sql, params); }
  async all() { return { results: this.db.execute([this])[0].results }; }
  async first(column) {
    const row = this.db.execute([this])[0].results[0];
    return row ? column ? row[column] : row : null;
  }
  async run() { return this.db.execute([this])[0]; }
}
export class SqliteTestDB {
  directory = mkdtempSync(join(process.env.TMPDIR || tmpdir(), "tambalban-core-"));
  path = join(this.directory, "test.sqlite");
  beforeBatch;
  afterExecute;
  constructor(moderation = true) {
    for (const name of ["0001_init.sql", "0002_nullable_password_hash.sql"]) this.migrate(name);
    if (moderation) this.migrate("0003_admin_roles_moderation.sql");
  }
  migrate(name) {
    this.call({ script: readFileSync(new URL(`../../migrations/d1/${name}`, import.meta.url), "utf8") });
  }
  call(payload) {
    const p = spawnSync("python", ["-c", PYTHON], {
      input: JSON.stringify({ path: this.path, ...payload }), encoding: "utf8",
    });
    if (p.error) throw p.error;
    if (p.status !== 0) throw new Error(p.stderr.trim());
    return JSON.parse(p.stdout);
  }
  execute(queries) {
    // Exclude Statement.db: it contains circular test adapter state.
    const result = this.call({ queries: queries.map(({ sql, params }) => ({ sql, params })) });
    const hook = this.afterExecute;
    this.afterExecute = undefined;
    hook?.();
    return result;
  }
  prepare(sql) { return new Statement(this, sql); }
  async batch(statements) {
    const hook = this.beforeBatch;
    this.beforeBatch = undefined;
    hook?.();
    // Separate processes/connections turn Promise.all into a real SQLite writer race.
    return new Promise((resolve, reject) => {
      const p = spawn("python", ["-c", PYTHON]);
      let stdout = "", stderr = "";
      p.stdout.setEncoding("utf8").on("data", (s) => { stdout += s; });
      p.stderr.setEncoding("utf8").on("data", (s) => { stderr += s; });
      p.on("error", reject);
      p.on("close", (code) => {
        if (code !== 0) reject(new Error(stderr.trim()));
        else resolve(JSON.parse(stdout));
      });
      p.stdin.end(JSON.stringify({ path: this.path, queries: statements.map(({ sql, params }) => ({ sql, params })) }));
    });
  }
  env(mode) { return { DB: this, ADMIN_SESSION_SECRET: "fixture-secret", ADMIN_AUTH_MODE: mode }; }
  sql(sql, ...params) { return this.execute([{ sql, params }])[0].results; }
  user(id, role = "user") {
    this.sql("INSERT INTO users (id,email,password_hash) VALUES (?,?,?)", id, `${id}@example.invalid`, "fixture-hash");
    if (role === "admin") this.sql("UPDATE user_access SET role='admin' WHERE user_id=?", id);
  }
  workshop(id, userId = null, verified = 0) {
    this.sql("INSERT INTO tambal_ban (id,name,lat,lon,source,user_id,verified) VALUES (?,?,0,110,'user',?,?)", id, id, userId, verified);
  }
  close() { rmSync(this.directory, { recursive: true, force: true }); }
}
