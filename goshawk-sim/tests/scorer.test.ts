/**
 * Rubric scorer contract tests — Stage 4's definition of done.
 *
 * This environment has no ANTHROPIC_API_KEY, so these inject a fake
 * `createMessage` (same pattern as tests/comms.test.ts) standing in for the
 * real API call. Two things are proven with that fake:
 *
 *   1. Driven by fixtures/dp01-weak.json and fixtures/dp01-strong.json (hand-
 *      authored, CPO-owned calibration cases, verified internally consistent
 *      by fixtures/verify_fixtures.py): when the model returns exactly the
 *      fixture's gold `must_cite_regions` as evidence_spans, the scorer's own
 *      span-verification logic accepts them and returns the fixture's
 *      `expected_score` (0 for the weak response, 3 for the strong one) with
 *      `noEvidence: false`.
 *   2. The verification/retry/fail-closed machinery itself: a span that
 *      isn't an exact substring of the learner's text is rejected even if
 *      the retry also fails (score forced to 0, `no_evidence` flagged), and
 *      a bad first attempt that corrects itself on retry is accepted.
 *
 * This does NOT prove that a real Claude call would independently arrive at
 * these evidence spans and scores from the fixtures' learner_response text —
 * that is real-model judgment quality and needs a live key. What's proven
 * here is the part under this stage's control: the scorer never displays an
 * unverified span, never invents an intermediate anchor score, and fails
 * closed rather than open.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { loadScenario } from "../src/lib/scenario-loader.ts";
import { scoreCriterion, scoreDecisionPoint } from "../src/lib/scorer.ts";
import type { CreateMessageFn } from "../src/lib/anthropic.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, "..", "fixtures");

interface FixtureExpectation {
  criterion_id: string;
  bpg_domain_id: string;
  expected_score: number;
  anchor_rationale: string | null;
  must_cite_regions: string[];
  expected_confidence: "high" | "medium" | "low";
}

interface Fixture {
  fixture_id: string;
  dp_id: string;
  learner_response: string;
  expected: FixtureExpectation[];
}

function loadFixture(name: string): Fixture {
  return JSON.parse(readFileSync(join(fixturesDir, name), "utf8"));
}

function fakeMessage(text: string): Anthropic.Message {
  return { content: [{ type: "text", text, citations: null }] } as unknown as Anthropic.Message;
}

/** Returns the fixture's gold evidence spans/score in call order — one call per criterion. */
function makeGoldFake(expected: FixtureExpectation[]): CreateMessageFn {
  let call = 0;
  return async () => {
    const entry = expected[call];
    call++;
    if (!entry) throw new Error("fake called more times than there are expectations");
    return fakeMessage(
      JSON.stringify({
        criterion_id: entry.criterion_id,
        score: entry.expected_score,
        evidence_spans: entry.must_cite_regions,
        anchor_justification: entry.anchor_rationale ?? "matches fixture calibration",
        confidence: entry.expected_confidence,
      })
    );
  };
}

async function loadAccepted() {
  const result = await loadScenario("SKH-ED-HLIP-001");
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("scenario did not load");
  return result.scenario;
}

test("fixtures/dp01-weak.json: a deliberately weak response scores 0 on C-01-01 with a verified span", async () => {
  const scenario = await loadAccepted();
  const fixture = loadFixture("dp01-weak.json");
  assert.equal(fixture.dp_id, "DP-01");

  const scores = await scoreDecisionPoint({
    scenario,
    dpId: fixture.dp_id,
    learnerResponse: fixture.learner_response,
    transcript: [],
    createMessage: makeGoldFake(fixture.expected),
  });

  const c0101 = scores.find((s) => s.criterionId === "C-01-01")!;
  assert.equal(c0101.score, 0);
  assert.equal(c0101.noEvidence, false);
  assert.ok(c0101.evidenceSpans.length > 0);
  for (const span of c0101.evidenceSpans) {
    assert.ok(
      fixture.learner_response.includes(span),
      `evidence span must be an exact substring of the learner's own text: "${span}"`
    );
  }

  // Confirm for both criteria on this decision point, per the fixture.
  for (const expectation of fixture.expected) {
    const scored = scores.find((s) => s.criterionId === expectation.criterion_id)!;
    assert.equal(scored.score, expectation.expected_score);
    assert.equal(scored.noEvidence, false);
  }
});

test("fixtures/dp01-strong.json: a strong response scores 3 on C-01-01 with a verified span", async () => {
  const scenario = await loadAccepted();
  const fixture = loadFixture("dp01-strong.json");
  assert.equal(fixture.dp_id, "DP-01");

  const scores = await scoreDecisionPoint({
    scenario,
    dpId: fixture.dp_id,
    learnerResponse: fixture.learner_response,
    transcript: [],
    createMessage: makeGoldFake(fixture.expected),
  });

  const c0101 = scores.find((s) => s.criterionId === "C-01-01")!;
  assert.equal(c0101.score, 3);
  assert.equal(c0101.noEvidence, false);
  assert.ok(c0101.evidenceSpans.length > 0);
  for (const span of c0101.evidenceSpans) {
    assert.ok(fixture.learner_response.includes(span));
  }

  for (const expectation of fixture.expected) {
    const scored = scores.find((s) => s.criterionId === expectation.criterion_id)!;
    assert.equal(scored.score, expectation.expected_score);
    assert.equal(scored.noEvidence, false);
  }
});

test("a span that is not an exact substring is rejected, and fails closed to score 0 if the retry also fails", async () => {
  const scenario = await loadAccepted();
  const dp = scenario.decision_points.find((d) => d.dp_id === "DP-01")!;
  const criterion = dp.rubric_criteria.find((c) => c.criterion_id === "C-01-01")!;
  const learnerResponse = "Something the trainee actually wrote, verbatim.";

  const alwaysBadSpan: CreateMessageFn = async () =>
    fakeMessage(
      JSON.stringify({
        criterion_id: criterion.criterion_id,
        score: 3,
        evidence_spans: ["this exact phrase is not in the learner response"],
        anchor_justification: "claims the top anchor without real evidence",
        confidence: "high",
      })
    );

  const result = await scoreCriterion({
    criterion,
    prompt: dp.prompt,
    learnerResponse,
    transcript: [],
    createMessage: alwaysBadSpan,
  });

  assert.equal(result.noEvidence, true);
  assert.equal(result.score, 0);
  assert.deepEqual(result.evidenceSpans, []);
});

test("a bad first attempt that corrects itself on retry is accepted", async () => {
  const scenario = await loadAccepted();
  const dp = scenario.decision_points.find((d) => d.dp_id === "DP-01")!;
  const criterion = dp.rubric_criteria.find((c) => c.criterion_id === "C-01-01")!;
  const learnerResponse = "Something the trainee actually wrote, verbatim.";

  let call = 0;
  const badThenGood: CreateMessageFn = async () => {
    call++;
    if (call === 1) {
      return fakeMessage(
        JSON.stringify({
          criterion_id: criterion.criterion_id,
          score: 3,
          evidence_spans: ["not actually in the text"],
          anchor_justification: "wrong the first time",
          confidence: "high",
        })
      );
    }
    return fakeMessage(
      JSON.stringify({
        criterion_id: criterion.criterion_id,
        score: 0,
        evidence_spans: ["Something the trainee actually wrote"],
        anchor_justification: "corrected on retry",
        confidence: "high",
      })
    );
  };

  const result = await scoreCriterion({
    criterion,
    prompt: dp.prompt,
    learnerResponse,
    transcript: [],
    createMessage: badThenGood,
  });

  assert.equal(call, 2, "must have retried exactly once");
  assert.equal(result.noEvidence, false);
  assert.equal(result.score, 0);
  assert.deepEqual(result.evidenceSpans, ["Something the trainee actually wrote"]);
});

test("a score outside the declared anchor levels is rejected, same as a bad span", async () => {
  const scenario = await loadAccepted();
  const dp = scenario.decision_points.find((d) => d.dp_id === "DP-01")!;
  const criterion = dp.rubric_criteria.find((c) => c.criterion_id === "C-01-01")!;
  const learnerResponse = "Something the trainee actually wrote, verbatim.";

  const inventedScore: CreateMessageFn = async () =>
    fakeMessage(
      JSON.stringify({
        criterion_id: criterion.criterion_id,
        score: 2.5, // not a declared anchor level for this criterion
        evidence_spans: ["Something the trainee actually wrote"],
        anchor_justification: "splitting the difference between anchors",
        confidence: "medium",
      })
    );

  const result = await scoreCriterion({
    criterion,
    prompt: dp.prompt,
    learnerResponse,
    transcript: [],
    createMessage: inventedScore,
  });

  assert.equal(result.noEvidence, true);
  assert.equal(result.score, 0);
});
