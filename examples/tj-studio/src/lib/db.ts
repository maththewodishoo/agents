import { randomToken } from "./crypto";

/**
 * Kept in sync with migrations/0001_init.sql. The Worker applies it on first
 * use so `vite dev` works without a manual migration step; hosted databases can
 * still be migrated with `wrangler d1 migrations apply`.
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'website', status TEXT NOT NULL DEFAULT 'planning',
  plan TEXT NOT NULL DEFAULT '', preview_html TEXT, repo TEXT, model TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS project_files (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, path TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL,
  UNIQUE (project_id, path)
);
CREATE TABLE IF NOT EXISTS memory (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL DEFAULT 'studio',
  kind TEXT NOT NULL DEFAULT 'note', title TEXT NOT NULL, content TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'info',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT 'New conversation',
  model TEXT NOT NULL DEFAULT '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, prompt TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  r2_key TEXT, inline_data TEXT, bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, meta TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS research (
  id TEXT PRIMARY KEY, question TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '',
  sources TEXT NOT NULL DEFAULT '[]', model TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS provider_keys (
  provider TEXT PRIMARY KEY, ciphertext TEXT NOT NULL, iv TEXT NOT NULL,
  hint TEXT NOT NULL DEFAULT '', base_url TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS automations (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, instruction TEXT NOT NULL,
  agent TEXT NOT NULL, interval_minutes INTEGER NOT NULL DEFAULT 60,
  enabled INTEGER NOT NULL DEFAULT 1, last_run_at INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS prompt_versions (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS eval_runs (
  id TEXT PRIMARY KEY, prompt_version_id TEXT NOT NULL, model TEXT NOT NULL,
  cases INTEGER NOT NULL DEFAULT 0, passed INTEGER NOT NULL DEFAULT 0,
  results TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS task_history (
  id TEXT PRIMARY KEY, agent TEXT NOT NULL, title TEXT NOT NULL,
  instruction TEXT NOT NULL DEFAULT '', status TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT '', project_id TEXT,
  created_at INTEGER NOT NULL, finished_at INTEGER
);
CREATE TABLE IF NOT EXISTS login_attempts (
  id TEXT PRIMARY KEY, ip TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_created ON activity (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_history_created ON task_history (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_files_project ON project_files (project_id);
CREATE INDEX IF NOT EXISTS idx_memory_updated ON memory (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts (ip, created_at);
`;

let schemaReady: Promise<void> | null = null;

/**
 * Applies the schema once per isolate. Statements are sent with `batch` rather
 * than `exec` because D1's exec parser treats newlines as statement boundaries.
 */
export function ensureSchema(env: Env): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const statements = SCHEMA_SQL.split(";")
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0);
      await env.DB.batch(
        statements.map((statement) => env.DB.prepare(statement))
      );
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

export function id(): string {
  return randomToken(12);
}

export function now(): number {
  return Date.now();
}

export async function logActivity(
  env: Env,
  input: {
    kind: string;
    title: string;
    detail?: string;
    status?: "info" | "success" | "error" | "pending";
  }
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO activity (id, kind, title, detail, status, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  )
    .bind(
      id(),
      input.kind,
      input.title.slice(0, 200),
      (input.detail ?? "").slice(0, 600),
      input.status ?? "info",
      now()
    )
    .run();
  // Keep the feed bounded without losing recent history.
  await env.DB.prepare(
    "DELETE FROM activity WHERE id IN (SELECT id FROM activity ORDER BY created_at DESC LIMIT -1 OFFSET 300)"
  ).run();
}

export async function getSetting(
  env: Env,
  key: string
): Promise<string | null> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = ?")
    .bind(key)
    .first<{ value: string }>();
  return row?.value ?? null;
}

export async function setSetting(
  env: Env,
  key: string,
  value: string
): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  )
    .bind(key, value, now())
    .run();
}
