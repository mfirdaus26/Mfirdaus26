/**
 * After-Action Review aggregation.
 *
 * Pure read-side composition over what earlier stages already persisted —
 * decision_scores (Stage 4), decision_responses (Stage 3), messages and
 * disclosures (Stage 2). This module adds no new capture, only assembles
 * a single view: per-criterion scores grouped by BPG domain, decision
 * latency per DP, departments contacted vs not, and decision-critical
 * information that was never disclosed.
 *
 * README rule 7: BPG domain codes are placeholders. Every domain rendered
 * from this view must carry BPG_PLACEHOLDER_QUALIFIER wherever it's
 * displayed — this is the first stage that renders them at all.
 */
import type Database from "better-sqlite3";
import type { GoshawkScenario, RubricCriterion, SourceRef } from "@/types";
import { getDb } from "./db";
import { getScoresForSession } from "./scores";
import type { Confidence } from "./scorer";
import { listDecisionResponses } from "./decision";
import { getAllMessages, getDisclosureLog } from "./comms";

export const BPG_PLACEHOLDER_QUALIFIER = "placeholder — pending NCID v2026-1 mapping";

export interface AarCriterionScore {
  criterionId: string;
  dpId: string;
  dpLabel: string;
  bpgDomainId: string;
  descriptor: string;
  weight: number;
  scored: boolean;
  score: number | null;
  maxScore: number;
  evidenceSpans: string[];
  anchorJustification: string | null;
  confidence: Confidence | null;
  noEvidence: boolean;
}

export interface AarDomainScore {
  domainId: string;
  label: string;
  sourceRef: SourceRef;
  qualifier: string;
  criteria: AarCriterionScore[];
  scoredCriteriaCount: number;
  totalCriteriaCount: number;
  /** Weighted sum of achieved scores, over scored criteria only. Null if none scored yet. */
  weightedAchieved: number | null;
  /** Weighted sum of each scored criterion's own max anchor level. Null if none scored yet. */
  weightedPossible: number | null;
}

export type DecisionLatencyStatus = "not_started" | "in_progress" | "submitted";

export interface AarDecisionLatency {
  dpId: string;
  label: string;
  timeLimitSec: number | null;
  startedAt: number | null;
  submittedAt: number | null;
  latencySec: number | null;
  status: DecisionLatencyStatus;
}

export interface AarDepartmentContact {
  departmentId: string;
  label: string;
  contacted: boolean;
  messageCount: number;
  firstContactSimMin: number | null;
}

export interface AarMissedInformation {
  itemId: string;
  heldByDepartmentId: string;
  heldByLabel: string;
  content: string;
  disclosureCondition: string;
}

export interface AarView {
  sessionId: string;
  scenarioId: string;
  scenarioTitle: string;
  generatedAt: number;
  domainScores: AarDomainScore[];
  decisionLatencies: AarDecisionLatency[];
  departmentContacts: AarDepartmentContact[];
  missedCriticalInformation: AarMissedInformation[];
}

function criterionMaxScore(criterion: RubricCriterion): number {
  return Math.max(...criterion.anchors.map((a) => a.score));
}

export function buildAarView(
  sessionId: string,
  scenario: GoshawkScenario,
  db: Database.Database = getDb()
): AarView {
  const scores = getScoresForSession(sessionId, db);
  const scoreByCriterionId = new Map(scores.map((s) => [s.criterionId, s]));

  const domainScores: AarDomainScore[] = scenario.bpg_coverage.map((domain) => {
    const criteria: AarCriterionScore[] = [];
    for (const dp of scenario.decision_points) {
      for (const criterion of dp.rubric_criteria) {
        if (criterion.bpg_domain_id !== domain.domain_id) continue;
        const stored = scoreByCriterionId.get(criterion.criterion_id);
        criteria.push({
          criterionId: criterion.criterion_id,
          dpId: dp.dp_id,
          dpLabel: dp.label,
          bpgDomainId: domain.domain_id,
          descriptor: criterion.descriptor,
          weight: criterion.weight ?? 1,
          scored: !!stored,
          score: stored?.score ?? null,
          maxScore: criterionMaxScore(criterion),
          evidenceSpans: stored?.evidenceSpans ?? [],
          anchorJustification: stored?.anchorJustification ?? null,
          confidence: stored?.confidence ?? null,
          noEvidence: stored?.noEvidence ?? false,
        });
      }
    }

    const scoredCriteria = criteria.filter((c) => c.scored);
    const weightedAchieved =
      scoredCriteria.length > 0
        ? scoredCriteria.reduce((sum, c) => sum + (c.score ?? 0) * c.weight, 0)
        : null;
    const weightedPossible =
      scoredCriteria.length > 0
        ? scoredCriteria.reduce((sum, c) => sum + c.maxScore * c.weight, 0)
        : null;

    return {
      domainId: domain.domain_id,
      label: domain.label,
      sourceRef: domain.source_ref,
      qualifier: BPG_PLACEHOLDER_QUALIFIER,
      criteria,
      scoredCriteriaCount: scoredCriteria.length,
      totalCriteriaCount: criteria.length,
      weightedAchieved,
      weightedPossible,
    };
  });

  const responses = listDecisionResponses(sessionId, db);
  const responseByDpId = new Map(responses.map((r) => [r.dpId, r]));
  const decisionLatencies: AarDecisionLatency[] = scenario.decision_points.map((dp) => {
    const r = responseByDpId.get(dp.dp_id);
    const status: DecisionLatencyStatus = !r
      ? "not_started"
      : r.submittedAt == null
        ? "in_progress"
        : "submitted";
    return {
      dpId: dp.dp_id,
      label: dp.label,
      timeLimitSec: dp.time_limit_sec ?? null,
      startedAt: r?.startedAt ?? null,
      submittedAt: r?.submittedAt ?? null,
      latencySec: r?.latencyMs != null ? r.latencyMs / 1000 : null,
      status,
    };
  });

  const messages = getAllMessages(sessionId, db);
  const departmentContacts: AarDepartmentContact[] = scenario.departments.map((dept) => {
    const learnerMessages = messages.filter(
      (m) => m.departmentId === dept.department_id && m.sender === "learner"
    );
    return {
      departmentId: dept.department_id,
      label: dept.label,
      contacted: learnerMessages.length > 0,
      messageCount: learnerMessages.length,
      firstContactSimMin:
        learnerMessages.length > 0 ? Math.min(...learnerMessages.map((m) => m.simMin)) : null,
    };
  });

  const disclosureLog = getDisclosureLog(sessionId, db);
  const disclosedItemIds = new Set(disclosureLog.filter((d) => d.disclosed).map((d) => d.itemId));
  const departmentLabelById = new Map(scenario.departments.map((d) => [d.department_id, d.label]));
  const missedCriticalInformation: AarMissedInformation[] = scenario.information_items
    .filter((item) => item.decision_critical && !disclosedItemIds.has(item.item_id))
    .map((item) => ({
      itemId: item.item_id,
      heldByDepartmentId: item.held_by,
      heldByLabel: departmentLabelById.get(item.held_by) ?? item.held_by,
      content: item.content,
      disclosureCondition: item.disclosure_condition,
    }));

  return {
    sessionId,
    scenarioId: scenario.scenario_id,
    scenarioTitle: scenario.title ?? scenario.scenario_id,
    generatedAt: Date.now(),
    domainScores,
    decisionLatencies,
    departmentContacts,
    missedCriticalInformation,
  };
}
