/**
 * Local SQLite persistence.
 *
 * NON-NEGOTIABLE (README rule 6): local SQLite only, never a cloud database.
 * SKH-ED-HLIP-001 is contains_operational_detail and must not leave the SKH
 * network — this file must never be pointed at anything but a local path.
 *
 * Server-only. The db handle is cached on globalThis so Next.js dev-mode
 * module reloads don't leak file handles or reset WAL state.
 */
import Database from "better-sqlite3";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { SIM_ROOT } from "./paths";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id                 TEXT PRIMARY KEY,
  scenario_id        TEXT NOT NULL,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL,
  current_node_index INTEGER NOT NULL DEFAULT -1,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed'))
);

CREATE TABLE IF NOT EXISTS messages (
  id            TEXT PRIMARY KEY,
  session_id    TEXT NOT NULL,
  department_id TEXT NOT NULL,
  sender        TEXT NOT NULL CHECK (sender IN ('learner', 'department')),
  body          TEXT NOT NULL,
  sim_min       INTEGER NOT NULL,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_session_dept ON messages(session_id, department_id, created_at);

CREATE TABLE IF NOT EXISTS disclosures (
  id                    TEXT PRIMARY KEY,
  session_id            TEXT NOT NULL,
  department_id         TEXT NOT NULL,
  item_id               TEXT NOT NULL,
  triggering_message_id TEXT,
  disclosed             INTEGER NOT NULL,
  reason                TEXT NOT NULL,
  adjudicated_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_disclosures_session_item ON disclosures(session_id, item_id);

CREATE TABLE IF NOT EXISTS decision_responses (
  id             TEXT PRIMARY KEY,
  session_id     TEXT NOT NULL,
  dp_id          TEXT NOT NULL,
  time_limit_sec INTEGER,
  started_at     INTEGER NOT NULL,
  submitted_at   INTEGER,
  response_text  TEXT,
  latency_ms     INTEGER,
  UNIQUE(session_id, dp_id)
);

CREATE TABLE IF NOT EXISTS decision_scores (
  id                    TEXT PRIMARY KEY,
  session_id            TEXT NOT NULL,
  dp_id                 TEXT NOT NULL,
  criterion_id          TEXT NOT NULL,
  bpg_domain_id         TEXT NOT NULL,
  score                 INTEGER NOT NULL,
  evidence_spans_json   TEXT NOT NULL,
  anchor_justification  TEXT NOT NULL,
  confidence            TEXT NOT NULL,
  no_evidence           INTEGER NOT NULL DEFAULT 0,
  scored_at             INTEGER NOT NULL,
  UNIQUE(session_id, dp_id, criterion_id)
);
`;

export function defaultDbPath(): string {
  return (
    process.env.GOSHAWK_DB_PATH || resolve(SIM_ROOT, "data", "goshawk-sim.sqlite")
  );
}

/** Open (and migrate) a database at an explicit path. Pure — no caching. */
export function openDatabase(path: string): Database.Database {
  if (path !== ":memory:") {
    const dir = dirname(path);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.exec(SCHEMA);
  return db;
}

declare global {
  // eslint-disable-next-line no-var
  var __goshawkDb: Database.Database | undefined;
}

/** HMR-safe singleton for the default (env-configured) database path. */
export function getDb(): Database.Database {
  if (!globalThis.__goshawkDb) {
    globalThis.__goshawkDb = openDatabase(defaultDbPath());
  }
  return globalThis.__goshawkDb;
}
