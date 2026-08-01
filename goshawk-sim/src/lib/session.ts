/**
 * Session state machine and sim clock.
 *
 * NON-NEGOTIABLE (README rule 5): a session is identified only by an anonymous
 * id (crypto.randomUUID()) — no auth, no name, no email, no persistent learner
 * record. Learner data collection begins in goshawk-pilot, not here.
 *
 * The sim clock is the scenario's own timeline: advancing a session moves its
 * pointer to the next timeline node and adopts that node's t_min as
 * current_sim_min. That value is what makes information_items[].available_from_min
 * meaningful — an item cannot be disclosed before the clock reaches it. This
 * stage advances unconditionally through every node type (scene/inject/
 * decision/resolution) so the state machine and persistence primitives can be
 * proven end to end; gating advancement behind a submitted decision response
 * is Stage 3's concern; it hooks in by refusing to call advance() for a
 * decision node until a response has been recorded.
 */
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { GoshawkScenario } from "@/types";
import { getDb } from "./db";

export type SessionStatus = "active" | "completed";
export type TimelineNodeType = "scene" | "inject" | "decision" | "resolution";

export interface TimelineNodeView {
  nodeId: string;
  tMin: number;
  type: TimelineNodeType;
  narrative: string;
  decisionPointRef: string | null;
}

export interface SessionState {
  id: string;
  scenarioId: string;
  createdAt: number;
  updatedAt: number;
  status: SessionStatus;
  /** -1 before the session has been advanced past creation (pre-T0). */
  currentNodeIndex: number;
  currentNode: TimelineNodeView | null;
  currentSimMin: number;
  /** information_items whose available_from_min has been reached at currentSimMin. */
  availableInformationItemIds: string[];
}

interface SessionRow {
  id: string;
  scenario_id: string;
  created_at: number;
  updated_at: number;
  current_node_index: number;
  status: SessionStatus;
}

export class SessionNotFoundError extends Error {
  constructor(sessionId: string) {
    super(`session not found: ${sessionId}`);
  }
}

export class SessionCompletedError extends Error {
  constructor() {
    super("session has already reached the resolution node and cannot advance further");
  }
}

function toNodeView(
  scenario: GoshawkScenario,
  index: number
): TimelineNodeView | null {
  const node = scenario.timeline[index];
  if (!node) return null;
  return {
    nodeId: node.node_id,
    tMin: node.t_min,
    type: node.type,
    narrative: node.narrative,
    decisionPointRef: node.decision_point_ref ?? null,
  };
}

function availableInfoIds(scenario: GoshawkScenario, simMin: number): string[] {
  return scenario.information_items
    .filter((i) => (i.available_from_min ?? 0) <= simMin)
    .map((i) => i.item_id);
}

function toSessionState(row: SessionRow, scenario: GoshawkScenario): SessionState {
  const currentNode = toNodeView(scenario, row.current_node_index);
  const currentSimMin = currentNode ? currentNode.tMin : 0;
  return {
    id: row.id,
    scenarioId: row.scenario_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    status: row.status,
    currentNodeIndex: row.current_node_index,
    currentNode,
    currentSimMin,
    availableInformationItemIds: availableInfoIds(scenario, currentSimMin),
  };
}

function selectRow(db: Database.Database, sessionId: string): SessionRow | undefined {
  return db
    .prepare(`SELECT * FROM sessions WHERE id = ?`)
    .get(sessionId) as SessionRow | undefined;
}

/** Look up which scenario a session belongs to, without needing the scenario loaded yet. */
export function getSessionScenarioId(
  sessionId: string,
  db: Database.Database = getDb()
): string | null {
  const row = db
    .prepare(`SELECT scenario_id FROM sessions WHERE id = ?`)
    .get(sessionId) as { scenario_id: string } | undefined;
  return row?.scenario_id ?? null;
}

export function createSession(
  scenarioId: string,
  scenario: GoshawkScenario,
  db: Database.Database = getDb()
): SessionState {
  const id = randomUUID();
  const now = Date.now();
  db.prepare(
    `INSERT INTO sessions (id, scenario_id, created_at, updated_at, current_node_index, status)
     VALUES (?, ?, ?, ?, -1, 'active')`
  ).run(id, scenarioId, now, now);

  return toSessionState(
    {
      id,
      scenario_id: scenarioId,
      created_at: now,
      updated_at: now,
      current_node_index: -1,
      status: "active",
    },
    scenario
  );
}

export function getSession(
  sessionId: string,
  scenario: GoshawkScenario,
  db: Database.Database = getDb()
): SessionState | null {
  const row = selectRow(db, sessionId);
  if (!row) return null;
  return toSessionState(row, scenario);
}

/**
 * Advance the session's sim clock to the next timeline node. Throws
 * SessionNotFoundError or SessionCompletedError rather than returning null,
 * since both are caller errors (missing id, or advancing past resolution).
 */
export function advanceSession(
  sessionId: string,
  scenario: GoshawkScenario,
  db: Database.Database = getDb()
): SessionState {
  const row = selectRow(db, sessionId);
  if (!row) throw new SessionNotFoundError(sessionId);
  if (row.status === "completed") throw new SessionCompletedError();

  const nextIndex = row.current_node_index + 1;
  const nextNode = scenario.timeline[nextIndex];
  if (!nextNode) throw new SessionCompletedError();

  const status: SessionStatus = nextNode.type === "resolution" ? "completed" : "active";
  const now = Date.now();
  db.prepare(
    `UPDATE sessions SET current_node_index = ?, status = ?, updated_at = ? WHERE id = ?`
  ).run(nextIndex, status, now, sessionId);

  return toSessionState(
    { ...row, current_node_index: nextIndex, status, updated_at: now },
    scenario
  );
}
