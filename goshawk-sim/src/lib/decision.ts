/**
 * Decision point capture — free-text response under time_limit_sec.
 *
 * NON-NEGOTIABLE: `interaction_mode` is the schema constant
 * `free_text_rationale`. Nothing in this module or its UI ever renders
 * options, buttons-as-answers, or checklists at a decision point — a text box
 * and a submit button are the entire interface.
 *
 * Captured in two steps so the countdown has an authoritative server-side
 * start time rather than whatever moment the client happened to render the
 * page: `startDecisionPoint` records when the clock started (idempotent —
 * safe to call on every page load); `submitDecisionResponse` records the
 * response and LOCKS it — a second submission attempt is refused, not
 * silently overwritten.
 */
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { getDb } from "./db";

export interface DecisionPointState {
  dpId: string;
  startedAt: number;
  timeLimitSec: number | null;
  submittedAt: number | null;
  responseText: string | null;
  latencyMs: number | null;
}

export class DecisionAlreadySubmittedError extends Error {
  constructor(dpId: string) {
    super(`decision point ${dpId} has already been submitted and cannot be changed`);
  }
}

export class DecisionNotStartedError extends Error {
  constructor(dpId: string) {
    super(`decision point ${dpId} was not started for this session`);
  }
}

interface Row {
  id: string;
  session_id: string;
  dp_id: string;
  time_limit_sec: number | null;
  started_at: number;
  submitted_at: number | null;
  response_text: string | null;
  latency_ms: number | null;
}

function toState(row: Row): DecisionPointState {
  return {
    dpId: row.dp_id,
    startedAt: row.started_at,
    timeLimitSec: row.time_limit_sec,
    submittedAt: row.submitted_at,
    responseText: row.response_text,
    latencyMs: row.latency_ms,
  };
}

function selectRow(
  db: Database.Database,
  sessionId: string,
  dpId: string
): Row | undefined {
  return db
    .prepare(`SELECT * FROM decision_responses WHERE session_id = ? AND dp_id = ?`)
    .get(sessionId, dpId) as Row | undefined;
}

/**
 * Idempotently start (or fetch) a decision point's clock. Safe to call on
 * every page load — it will not reset an already-started or
 * already-submitted decision point.
 */
export function startDecisionPoint(
  sessionId: string,
  dpId: string,
  timeLimitSec: number | null,
  db: Database.Database = getDb()
): DecisionPointState {
  const existing = selectRow(db, sessionId, dpId);
  if (existing) return toState(existing);

  const startedAt = Date.now();
  db.prepare(
    `INSERT INTO decision_responses (id, session_id, dp_id, time_limit_sec, started_at, submitted_at, response_text, latency_ms)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL)`
  ).run(randomUUID(), sessionId, dpId, timeLimitSec, startedAt);

  return { dpId, startedAt, timeLimitSec, submittedAt: null, responseText: null, latencyMs: null };
}

export function getDecisionPoint(
  sessionId: string,
  dpId: string,
  db: Database.Database = getDb()
): DecisionPointState | null {
  const row = selectRow(db, sessionId, dpId);
  return row ? toState(row) : null;
}

export function hasSubmittedResponse(
  sessionId: string,
  dpId: string,
  db: Database.Database = getDb()
): boolean {
  const row = selectRow(db, sessionId, dpId);
  return !!row && row.submitted_at !== null;
}

/**
 * Submit a decision point's free-text response. Locks it: a second call for
 * the same session+dp throws DecisionAlreadySubmittedError rather than
 * overwriting the recorded response.
 */
export function submitDecisionResponse(
  sessionId: string,
  dpId: string,
  responseText: string,
  db: Database.Database = getDb()
): DecisionPointState {
  const existing = selectRow(db, sessionId, dpId);
  if (!existing) throw new DecisionNotStartedError(dpId);
  if (existing.submitted_at !== null) throw new DecisionAlreadySubmittedError(dpId);

  const submittedAt = Date.now();
  const latencyMs = submittedAt - existing.started_at;
  db.prepare(
    `UPDATE decision_responses SET submitted_at = ?, response_text = ?, latency_ms = ? WHERE id = ?`
  ).run(submittedAt, responseText, latencyMs, existing.id);

  return {
    dpId,
    startedAt: existing.started_at,
    timeLimitSec: existing.time_limit_sec,
    submittedAt,
    responseText,
    latencyMs,
  };
}

/** All decision responses for a session, started or submitted — feeds Stage 5's AAR. */
export function listDecisionResponses(
  sessionId: string,
  db: Database.Database = getDb()
): DecisionPointState[] {
  const rows = db
    .prepare(`SELECT * FROM decision_responses WHERE session_id = ? ORDER BY started_at ASC`)
    .all(sessionId) as Row[];
  return rows.map(toState);
}
