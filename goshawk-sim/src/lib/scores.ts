/**
 * Persistence for scored decision-point criteria. Stage 5's AAR reads this
 * table directly.
 */
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";
import { getDb } from "./db";
import type { Confidence, ScoredCriterion } from "./scorer";

export function persistScores(
  sessionId: string,
  dpId: string,
  scores: ScoredCriterion[],
  db: Database.Database = getDb()
): void {
  const insert = db.prepare(
    `INSERT OR REPLACE INTO decision_scores
       (id, session_id, dp_id, criterion_id, bpg_domain_id, score, evidence_spans_json, anchor_justification, confidence, no_evidence, scored_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const scoredAt = Date.now();
  const tx = db.transaction((items: ScoredCriterion[]) => {
    for (const s of items) {
      insert.run(
        randomUUID(),
        sessionId,
        dpId,
        s.criterionId,
        s.bpgDomainId,
        s.score,
        JSON.stringify(s.evidenceSpans),
        s.anchorJustification,
        s.confidence,
        s.noEvidence ? 1 : 0,
        scoredAt
      );
    }
  });
  tx(scores);
}

export interface StoredScore {
  dpId: string;
  criterionId: string;
  bpgDomainId: string;
  score: number;
  evidenceSpans: string[];
  anchorJustification: string;
  confidence: Confidence;
  noEvidence: boolean;
  scoredAt: number;
}

interface ScoreRow {
  dp_id: string;
  criterion_id: string;
  bpg_domain_id: string;
  score: number;
  evidence_spans_json: string;
  anchor_justification: string;
  confidence: Confidence;
  no_evidence: number;
  scored_at: number;
}

function toStoredScore(row: ScoreRow): StoredScore {
  return {
    dpId: row.dp_id,
    criterionId: row.criterion_id,
    bpgDomainId: row.bpg_domain_id,
    score: row.score,
    evidenceSpans: JSON.parse(row.evidence_spans_json),
    anchorJustification: row.anchor_justification,
    confidence: row.confidence,
    noEvidence: !!row.no_evidence,
    scoredAt: row.scored_at,
  };
}

export function getScoresForSession(
  sessionId: string,
  db: Database.Database = getDb()
): StoredScore[] {
  const rows = db
    .prepare(`SELECT * FROM decision_scores WHERE session_id = ? ORDER BY scored_at ASC`)
    .all(sessionId) as ScoreRow[];
  return rows.map(toStoredScore);
}

export function getScoresForDecisionPoint(
  sessionId: string,
  dpId: string,
  db: Database.Database = getDb()
): StoredScore[] {
  const rows = db
    .prepare(
      `SELECT * FROM decision_scores WHERE session_id = ? AND dp_id = ? ORDER BY scored_at ASC`
    )
    .all(sessionId, dpId) as ScoreRow[];
  return rows.map(toStoredScore);
}
