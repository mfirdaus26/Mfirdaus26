/**
 * Comms orchestration: the full flow when a learner sends a message to a
 * department. This is the seam where disclosure adjudication, logging, and
 * reply generation compose — kept as one function so the ordering (adjudicate
 * -> log -> read back all disclosed items -> generate reply) is enforced in
 * one place rather than left to each API route to get right independently.
 *
 * Every adjudication is logged with a timestamp, whether it resulted in
 * disclosure or not. This log IS the information-flow trace (getDisclosureLog
 * below) — what makes an interdepartmental failure demonstrable rather than
 * asserted.
 */
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import type { GoshawkScenario } from "@/types";
import { getDb } from "./db";
import { defaultCreateMessage, type CreateMessageFn } from "./anthropic";
import { adjudicateDisclosure } from "./adjudicator";
import {
  generateDepartmentReply,
  sampleLatencyMs,
  type DisclosedItem,
  type TranscriptTurn,
} from "./department-agent";

export class DepartmentNotFoundError extends Error {
  constructor(departmentId: string) {
    super(`unknown department: ${departmentId}`);
  }
}

export interface DisclosureLogEntry {
  itemId: string;
  disclosed: boolean;
  reason: string;
  adjudicatedAt: number;
}

export interface SendMessageResult {
  learnerMessageId: string;
  departmentReply: string;
  departmentMessageId: string;
  disclosureLog: DisclosureLogEntry[];
  latencyMs: number;
}

function insertMessage(
  db: Database.Database,
  sessionId: string,
  departmentId: string,
  sender: "learner" | "department",
  body: string,
  simMin: number
): string {
  const id = randomUUID();
  db.prepare(
    `INSERT INTO messages (id, session_id, department_id, sender, body, sim_min, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, sessionId, departmentId, sender, body, simMin, Date.now());
  return id;
}

function getTranscript(
  db: Database.Database,
  sessionId: string,
  departmentId: string
): TranscriptTurn[] {
  const rows = db
    .prepare(
      `SELECT sender, body FROM messages WHERE session_id = ? AND department_id = ? ORDER BY created_at ASC`
    )
    .all(sessionId, departmentId) as { sender: "learner" | "department"; body: string }[];
  return rows.map((r) => ({ sender: r.sender, body: r.body }));
}

function isAlreadyDisclosed(db: Database.Database, sessionId: string, itemId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM disclosures WHERE session_id = ? AND item_id = ? AND disclosed = 1 LIMIT 1`
    )
    .get(sessionId, itemId);
  return !!row;
}

function logDisclosure(
  db: Database.Database,
  sessionId: string,
  departmentId: string,
  itemId: string,
  triggeringMessageId: string,
  disclosed: boolean,
  reason: string
): number {
  const adjudicatedAt = Date.now();
  db.prepare(
    `INSERT INTO disclosures (id, session_id, department_id, item_id, triggering_message_id, disclosed, reason, adjudicated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    randomUUID(),
    sessionId,
    departmentId,
    itemId,
    triggeringMessageId,
    disclosed ? 1 : 0,
    reason,
    adjudicatedAt
  );
  return adjudicatedAt;
}

function getDisclosedContent(
  db: Database.Database,
  scenario: GoshawkScenario,
  sessionId: string,
  departmentId: string
): DisclosedItem[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT item_id FROM disclosures WHERE session_id = ? AND department_id = ? AND disclosed = 1`
    )
    .all(sessionId, departmentId) as { item_id: string }[];
  const contentByItemId = new Map(scenario.information_items.map((i) => [i.item_id, i.content]));
  return rows
    .map((r) => ({ itemId: r.item_id, content: contentByItemId.get(r.item_id) ?? "" }))
    .filter((i) => i.content);
}

/**
 * Full send-message flow: adjudicate this department's undisclosed items
 * against the learner's message, log every adjudication, then generate the
 * department's in-persona reply (which may now include newly-disclosed
 * content) after a sampled response delay.
 */
export async function sendMessageToDepartment(params: {
  sessionId: string;
  scenario: GoshawkScenario;
  departmentId: string;
  learnerMessage: string;
  simMin: number;
  db?: Database.Database;
  /** Test hook: replace the real wait while still exercising the sampled duration. */
  applyLatency?: (ms: number) => Promise<void>;
  /** Test hook: fake the Anthropic call so this runs without a live API key. */
  createMessage?: CreateMessageFn;
}): Promise<SendMessageResult> {
  const { sessionId, scenario, departmentId, learnerMessage, simMin } = params;
  const db = params.db ?? getDb();
  const createMessage = params.createMessage ?? defaultCreateMessage;

  const department = scenario.departments.find((d) => d.department_id === departmentId);
  if (!department) throw new DepartmentNotFoundError(departmentId);

  const departmentLabels = new Map(scenario.departments.map((d) => [d.department_id, d.label]));

  // Capture the transcript BEFORE inserting the new learner turn, so it's
  // passed to the agent as prior history (the agent call appends the new
  // learner message itself as the final turn).
  const priorTranscript = getTranscript(db, sessionId, departmentId);
  const learnerMessageId = insertMessage(db, sessionId, departmentId, "learner", learnerMessage, simMin);

  // Adjudicate only this department's currently-undisclosed items.
  const ownItems = scenario.information_items.filter((i) => i.held_by === departmentId);
  const undisclosed = ownItems.filter((i) => !isAlreadyDisclosed(db, sessionId, i.item_id));

  const disclosureLog: DisclosureLogEntry[] = [];
  for (const item of undisclosed) {
    const result = await adjudicateDisclosure(learnerMessage, item.disclosure_condition, createMessage);
    const adjudicatedAt = logDisclosure(
      db,
      sessionId,
      departmentId,
      item.item_id,
      learnerMessageId,
      result.disclosed,
      result.reason
    );
    disclosureLog.push({
      itemId: item.item_id,
      disclosed: result.disclosed,
      reason: result.reason,
      adjudicatedAt,
    });
  }

  // Build the agent's context from ALL disclosed items for this session+dept
  // (previously disclosed + any newly disclosed above) — never undisclosed ones.
  const disclosedItems = getDisclosedContent(db, scenario, sessionId, departmentId);

  const latencyMs = sampleLatencyMs(department.response_latency_sec);
  if (params.applyLatency) {
    await params.applyLatency(latencyMs);
  } else {
    await new Promise((resolve) => setTimeout(resolve, latencyMs));
  }

  const departmentReply = await generateDepartmentReply(
    {
      department,
      disclosedItems,
      transcript: priorTranscript,
      learnerMessage,
      departmentLabels,
    },
    createMessage
  );

  const departmentMessageId = insertMessage(
    db,
    sessionId,
    departmentId,
    "department",
    departmentReply,
    simMin
  );

  return { learnerMessageId, departmentReply, departmentMessageId, disclosureLog, latencyMs };
}

export interface MessageView {
  id: string;
  sender: "learner" | "department";
  body: string;
  simMin: number;
  createdAt: number;
}

export function getMessages(
  sessionId: string,
  departmentId: string,
  db: Database.Database = getDb()
): MessageView[] {
  const rows = db
    .prepare(
      `SELECT id, sender, body, sim_min, created_at FROM messages
       WHERE session_id = ? AND department_id = ? ORDER BY created_at ASC`
    )
    .all(sessionId, departmentId) as {
    id: string;
    sender: "learner" | "department";
    body: string;
    sim_min: number;
    created_at: number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    sender: r.sender,
    body: r.body,
    simMin: r.sim_min,
    createdAt: r.created_at,
  }));
}

export interface AllMessagesView extends MessageView {
  departmentId: string;
}

/**
 * Every message across every department for a session, chronologically —
 * used to build "the interaction transcript for that decision point" the
 * scorer is given: everything the learner exchanged in comms up to the
 * moment they submitted a decision point's response.
 */
export function getAllMessages(
  sessionId: string,
  db: Database.Database = getDb()
): AllMessagesView[] {
  const rows = db
    .prepare(
      `SELECT id, department_id, sender, body, sim_min, created_at FROM messages
       WHERE session_id = ? ORDER BY created_at ASC`
    )
    .all(sessionId) as {
    id: string;
    department_id: string;
    sender: "learner" | "department";
    body: string;
    sim_min: number;
    created_at: number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    departmentId: r.department_id,
    sender: r.sender,
    body: r.body,
    simMin: r.sim_min,
    createdAt: r.created_at,
  }));
}

export interface DisclosureLogView extends DisclosureLogEntry {
  departmentId: string;
}

/** Full disclosure log for a session, across all departments — the audit trace. */
export function getDisclosureLog(
  sessionId: string,
  db: Database.Database = getDb()
): DisclosureLogView[] {
  const rows = db
    .prepare(
      `SELECT department_id, item_id, disclosed, reason, adjudicated_at
       FROM disclosures WHERE session_id = ? ORDER BY adjudicated_at ASC`
    )
    .all(sessionId) as {
    department_id: string;
    item_id: string;
    disclosed: number;
    reason: string;
    adjudicated_at: number;
  }[];
  return rows.map((r) => ({
    departmentId: r.department_id,
    itemId: r.item_id,
    disclosed: !!r.disclosed,
    reason: r.reason,
    adjudicatedAt: r.adjudicated_at,
  }));
}
