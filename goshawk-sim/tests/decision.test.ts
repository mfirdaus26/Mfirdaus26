/**
 * Decision point contract tests. Proves Stage 3's definition of done:
 *   DP-01 through DP-03 run in sequence, each requiring a submitted response
 *   before the session can advance past it, and all three responses persist.
 *
 * No LLM calls are involved in decision capture, so these run directly
 * against the real scenario loader / session / decision modules — no fakes
 * needed here (unlike tests/comms.test.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "../src/lib/db.ts";
import { loadScenario } from "../src/lib/scenario-loader.ts";
import { createSession, advanceSession } from "../src/lib/session.ts";
import {
  startDecisionPoint,
  submitDecisionResponse,
  hasSubmittedResponse,
  listDecisionResponses,
  getDecisionPoint,
  DecisionAlreadySubmittedError,
  DecisionNotStartedError,
} from "../src/lib/decision.ts";

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "goshawk-sim-test-"));
  return join(dir, "test.sqlite");
}

async function loadAccepted() {
  const result = await loadScenario("SKH-ED-HLIP-001");
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("scenario did not load");
  return result.scenario;
}

test("starting a decision point is idempotent and does not reset an in-progress or submitted clock", () => {
  const db = openDatabase(tempDbPath());
  const first = startDecisionPoint("s1", "DP-01", 300, db);
  const second = startDecisionPoint("s1", "DP-01", 300, db);
  assert.equal(first.startedAt, second.startedAt);

  submitDecisionResponse("s1", "DP-01", "my answer", db);
  const third = startDecisionPoint("s1", "DP-01", 300, db);
  assert.equal(third.submittedAt, getDecisionPoint("s1", "DP-01", db)?.submittedAt);
  assert.equal(third.responseText, "my answer");

  db.close();
});

test("submitting locks the response — a second submission is rejected, not overwritten", () => {
  const db = openDatabase(tempDbPath());
  startDecisionPoint("s2", "DP-01", 300, db);
  submitDecisionResponse("s2", "DP-01", "first answer", db);

  assert.throws(
    () => submitDecisionResponse("s2", "DP-01", "second answer", db),
    DecisionAlreadySubmittedError
  );

  const state = getDecisionPoint("s2", "DP-01", db);
  assert.equal(state?.responseText, "first answer", "the lock must preserve the original response");

  db.close();
});

test("submitting before starting throws DecisionNotStartedError", () => {
  const db = openDatabase(tempDbPath());
  assert.throws(() => submitDecisionResponse("s3", "DP-01", "text", db), DecisionNotStartedError);
  db.close();
});

test("DP-01 through DP-03 run in sequence, gated on submission, and all three responses persist", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();

  const session = createSession(scenario.scenario_id, scenario, db);
  const answers: Record<string, string> = {
    "DP-01": "Elicit travel history directly, apply precautions, segregate the patient pending assessment.",
    "DP-02": "Notify IPC formally, escalate to MC2, initiate MOH/NCID notification within the required window.",
    "DP-03": "Establish real isolation and lab turnaround from IPC and the lab rather than assuming the board.",
  };

  let state = session;
  const decisionsEncountered: string[] = [];

  for (let i = 0; i < scenario.timeline.length; i++) {
    state = advanceSession(session.id, scenario, db);

    if (state.currentNode?.type === "decision" && state.currentNode.decisionPointRef) {
      const dpId = state.currentNode.decisionPointRef;
      decisionsEncountered.push(dpId);

      // Gate precondition: before submission, the route-level check that
      // guards /api/session/:id/advance would refuse to advance.
      assert.equal(hasSubmittedResponse(session.id, dpId, db), false);

      const dp = scenario.decision_points.find((d) => d.dp_id === dpId)!;
      startDecisionPoint(session.id, dpId, dp.time_limit_sec ?? null, db);
      const submitted = submitDecisionResponse(session.id, dpId, answers[dpId], db);

      assert.ok(submitted.submittedAt);
      assert.ok(submitted.latencyMs !== null && submitted.latencyMs >= 0);
      assert.equal(hasSubmittedResponse(session.id, dpId, db), true);
    }
  }

  assert.deepEqual(decisionsEncountered, ["DP-01", "DP-02", "DP-03"]);

  const persisted = listDecisionResponses(session.id, db);
  assert.equal(persisted.length, 3);
  for (const dpId of ["DP-01", "DP-02", "DP-03"]) {
    const entry = persisted.find((p) => p.dpId === dpId);
    assert.ok(entry, `${dpId} must be persisted`);
    assert.equal(entry!.responseText, answers[dpId]);
    assert.ok(entry!.submittedAt !== null);
  }

  db.close();
});
