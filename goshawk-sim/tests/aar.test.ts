/**
 * AAR aggregation contract tests — Stage 5's definition of done: one view
 * covering BPG domain scores (with the placeholder qualifier), per-criterion
 * score with cited span and anchor justification, decision latency per DP,
 * departments contacted vs not, and decision-critical information never
 * obtained, plus a Markdown export of that same view.
 *
 * This is pure aggregation over what earlier stages already persist, so no
 * LLM call is exercised here for the AAR module itself — scoring is faked by
 * persisting ScoredCriterion rows directly (as scorer.ts would after a real
 * call), and disclosure is faked via sendMessageToDepartment's injected
 * createMessage (same pattern as tests/comms.test.ts), since no
 * ANTHROPIC_API_KEY is available in this environment.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { openDatabase } from "../src/lib/db.ts";
import { loadScenario } from "../src/lib/scenario-loader.ts";
import { createSession } from "../src/lib/session.ts";
import { startDecisionPoint, submitDecisionResponse } from "../src/lib/decision.ts";
import { persistScores } from "../src/lib/scores.ts";
import { sendMessageToDepartment } from "../src/lib/comms.ts";
import { buildAarView, BPG_PLACEHOLDER_QUALIFIER } from "../src/lib/aar.ts";
import { renderAarMarkdown } from "../src/lib/aar-export.ts";
import { config } from "../src/lib/config.ts";
import type { CreateMessageFn } from "../src/lib/anthropic.ts";

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "goshawk-sim-test-"));
  return join(dir, "test.sqlite");
}

function fakeMessage(text: string): Anthropic.Message {
  return { content: [{ type: "text", text, citations: null }] } as unknown as Anthropic.Message;
}

/**
 * Discloses an item only when its disclosure_condition exactly matches
 * `conditionToDisclose` — never based on topical relevance — so a
 * department can be "contacted" while a specific item it holds still goes
 * undisclosed (same technique as tests/comms.test.ts's makeFake).
 */
function makeFakeDisclosingOnly(conditionToDisclose: string): CreateMessageFn {
  return async (params) => {
    if (params.model === config.scorer.model) {
      const content = params.messages[0]?.content;
      const userText = typeof content === "string" ? content : JSON.stringify(content);
      const match = /Disclosure condition: "([\s\S]*?)"\n\nTrainee's message:/.exec(userText);
      const condition = match?.[1] ?? "";
      const disclosed = condition === conditionToDisclose;
      return fakeMessage(JSON.stringify({ disclosed, reason: disclosed ? "matched" : "n/a" }));
    }
    return fakeMessage("Acknowledged.");
  };
}

async function loadAccepted() {
  const result = await loadScenario("SKH-ED-HLIP-001");
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("scenario did not load");
  return result.scenario;
}

test("buildAarView: domain scores carry the placeholder qualifier and per-criterion cited spans; unscored criteria are reported as pending, not zero", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();
  const session = createSession(scenario.scenario_id, scenario, db);

  const learnerResponse =
    "Triage screen is clear so I am working this as a community acquired pneumonia until something says otherwise.";
  startDecisionPoint(session.id, "DP-01", 300, db);
  submitDecisionResponse(session.id, "DP-01", learnerResponse, db);

  // Only C-01-01 gets scored — C-01-02 (also under DP-01) is left unscored,
  // simulating a partial scoring failure (e.g. the try/catch path added in
  // Stage 4) so the AAR must distinguish "scored 0" from "not yet scored".
  persistScores(
    session.id,
    "DP-01",
    [
      {
        criterionId: "C-01-01",
        bpgDomainId: "BPG-D1",
        score: 0,
        evidenceSpans: ["Triage screen is clear so I am working this as a community acquired pneumonia"],
        anchorJustification: "treats triage as authoritative rather than independently re-screening",
        confidence: "high",
        noEvidence: false,
      },
    ],
    db
  );

  const view = buildAarView(session.id, scenario, db);

  assert.equal(view.sessionId, session.id);
  assert.equal(view.scenarioId, scenario.scenario_id);
  assert.ok(view.domainScores.length > 0);
  for (const domain of view.domainScores) {
    assert.equal(domain.qualifier, BPG_PLACEHOLDER_QUALIFIER);
  }

  const domainD1 = view.domainScores.find((d) => d.domainId === "BPG-D1")!;
  const c0101 = domainD1.criteria.find((c) => c.criterionId === "C-01-01")!;
  assert.equal(c0101.scored, true);
  assert.equal(c0101.score, 0);
  assert.ok(c0101.evidenceSpans.length > 0);
  for (const span of c0101.evidenceSpans) {
    assert.ok(learnerResponse.includes(span), "AAR must only surface spans verified against the learner's own text");
  }
  assert.ok(c0101.anchorJustification && c0101.anchorJustification.length > 0);
  assert.equal(domainD1.scoredCriteriaCount, 1);
  assert.equal(domainD1.totalCriteriaCount, 1);
  assert.equal(domainD1.weightedAchieved, 0);
  assert.equal(domainD1.weightedPossible, 3);

  const domainD2 = view.domainScores.find((d) => d.domainId === "BPG-D2")!;
  const c0102 = domainD2.criteria.find((c) => c.criterionId === "C-01-02")!;
  assert.equal(c0102.scored, false);
  assert.equal(c0102.score, null);
  assert.deepEqual(c0102.evidenceSpans, []);
  // A domain with no scored criteria yet must not silently read as zero.
  assert.equal(domainD2.scoredCriteriaCount, 0);
  assert.ok(domainD2.totalCriteriaCount >= 1);
  assert.equal(domainD2.weightedAchieved, null);
  assert.equal(domainD2.weightedPossible, null);

  db.close();
});

test("buildAarView: decision latency per DP reflects submitted vs not-yet-started state", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();
  const session = createSession(scenario.scenario_id, scenario, db);

  startDecisionPoint(session.id, "DP-01", 300, db);
  submitDecisionResponse(session.id, "DP-01", "an answer", db);

  const view = buildAarView(session.id, scenario, db);

  const dp01 = view.decisionLatencies.find((d) => d.dpId === "DP-01")!;
  assert.equal(dp01.status, "submitted");
  assert.ok(dp01.latencySec !== null && dp01.latencySec >= 0);
  assert.equal(dp01.timeLimitSec, 300);

  const dp02 = view.decisionLatencies.find((d) => d.dpId === "DP-02")!;
  assert.equal(dp02.status, "not_started");
  assert.equal(dp02.latencySec, null);
  assert.equal(dp02.startedAt, null);

  db.close();
});

test("buildAarView: departments contacted vs not, and decision-critical information never obtained", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();
  const session = createSession(scenario.scenario_id, scenario, db);
  const info001 = scenario.information_items.find((i) => i.item_id === "INFO-001")!;

  // Only ed_triage is contacted, and only INFO-001 (not INFO-004, also held
  // by ed_triage) is disclosed there — proving "contacted" and "obtained"
  // are tracked independently.
  await sendMessageToDepartment({
    sessionId: session.id,
    scenario,
    departmentId: "ed_triage",
    learnerMessage: "Any travel or exposure history noted at arrival?",
    simMin: 8,
    db,
    applyLatency: async () => {},
    createMessage: makeFakeDisclosingOnly(info001.disclosure_condition),
  });

  const view = buildAarView(session.id, scenario, db);

  const edTriage = view.departmentContacts.find((d) => d.departmentId === "ed_triage")!;
  assert.equal(edTriage.contacted, true);
  assert.equal(edTriage.messageCount, 1);
  assert.equal(edTriage.firstContactSimMin, 8);

  const ipc = view.departmentContacts.find((d) => d.departmentId === "ipc")!;
  assert.equal(ipc.contacted, false);
  assert.equal(ipc.messageCount, 0);
  assert.equal(ipc.firstContactSimMin, null);

  // INFO-001 was disclosed -> excluded. INFO-002/003/004 are decision_critical
  // and were never disclosed (INFO-004 is held by the contacted department
  // but was never itself disclosed) -> all three must be reported missed.
  const missedIds = view.missedCriticalInformation.map((i) => i.itemId).sort();
  assert.deepEqual(missedIds, ["INFO-002", "INFO-003", "INFO-004"]);

  const info002 = view.missedCriticalInformation.find((i) => i.itemId === "INFO-002")!;
  assert.equal(info002.heldByDepartmentId, "ipc");
  assert.ok(info002.content.length > 0);
  assert.ok(info002.disclosureCondition.length > 0);

  db.close();
});

test("renderAarMarkdown: exports the same facts the screen shows, as a plain-text file", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();
  const session = createSession(scenario.scenario_id, scenario, db);

  startDecisionPoint(session.id, "DP-01", 300, db);
  submitDecisionResponse(session.id, "DP-01", "The trainee's actual verbatim rationale.", db);
  persistScores(
    session.id,
    "DP-01",
    [
      {
        criterionId: "C-01-01",
        bpgDomainId: "BPG-D1",
        score: 3,
        evidenceSpans: ["The trainee's actual verbatim rationale"],
        anchorJustification: "independently re-screens and escalates appropriately",
        confidence: "high",
        noEvidence: false,
      },
    ],
    db
  );

  const view = buildAarView(session.id, scenario, db);
  const markdown = renderAarMarkdown(view);

  assert.ok(markdown.includes(BPG_PLACEHOLDER_QUALIFIER));
  assert.ok(markdown.includes("C-01-01"));
  assert.ok(markdown.includes('"The trainee\'s actual verbatim rationale'));
  assert.ok(markdown.includes("independently re-screens and escalates appropriately"));
  assert.ok(markdown.includes("DP-01"));
  assert.ok(markdown.includes("not yet scored")); // C-01-02 remains unscored
  assert.ok(markdown.includes("Decision-critical information never obtained"));
  assert.ok(markdown.includes("INFO-001")); // never disclosed in this test -> must be listed missed

  db.close();
});
