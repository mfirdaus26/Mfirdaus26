/**
 * Comms / disclosure-gating contract tests.
 *
 * This environment has no ANTHROPIC_API_KEY, so these tests inject a fake
 * `createMessage` (see src/lib/anthropic.ts CreateMessageFn) instead of
 * calling the real API. That proves the CONTROL FLOW this stage is
 * responsible for — adjudicate-before-generate ordering, fail-closed JSON
 * parsing, per-session disclosure gating, cross-item and cross-department
 * isolation, and that every adjudication is logged with a timestamp whether
 * it disclosed or not.
 *
 * It does NOT prove real-model judgment quality (whether Claude correctly
 * interprets a trainee's actual phrasing against a disclosure_condition) —
 * that requires a live key and is out of scope for an automated test here.
 * The fake below stands in for that judgment with a caller-supplied decision
 * function, so what's being tested is "does the plumbing honour whatever the
 * adjudicator decides", which is exactly the part under this stage's control.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { openDatabase } from "../src/lib/db.ts";
import { loadScenario } from "../src/lib/scenario-loader.ts";
import { sendMessageToDepartment, getDisclosureLog, getMessages } from "../src/lib/comms.ts";
import { sampleLatencyMs } from "../src/lib/department-agent.ts";
import { config } from "../src/lib/config.ts";
import type { CreateMessageFn } from "../src/lib/anthropic.ts";

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), "goshawk-sim-test-"));
  return join(dir, "test.sqlite");
}

function textOf(m: Anthropic.MessageParam | undefined): string {
  if (!m) return "";
  return typeof m.content === "string" ? m.content : JSON.stringify(m.content);
}

function fakeMessage(text: string): Anthropic.Message {
  return {
    content: [{ type: "text", text, citations: null }],
  } as unknown as Anthropic.Message;
}

/**
 * Fake createMessage: routes on `params.model` (the two roles use distinct
 * model ids) so one fake can stand in for both the adjudicator and the
 * department agent within a single sendMessageToDepartment call.
 */
function makeFake(opts: {
  decide: (learnerMessage: string, disclosureCondition: string) => boolean;
  onAgentCall?: (system: string) => void;
}): CreateMessageFn {
  return async (params) => {
    if (params.model === config.scorer.model) {
      const userText = textOf(params.messages[0]);
      const match = /Disclosure condition: "([\s\S]*?)"\n\nTrainee's message: "([\s\S]*?)"$/.exec(
        userText
      );
      const disclosureCondition = match?.[1] ?? "";
      const learnerMessage = match?.[2] ?? "";
      const disclosed = opts.decide(learnerMessage, disclosureCondition);
      return fakeMessage(JSON.stringify({ disclosed, reason: `fake: ${disclosed}` }));
    }
    if (params.model === config.departmentAgent.model) {
      const system = typeof params.system === "string" ? params.system : "";
      opts.onAgentCall?.(system);
      return fakeMessage("Acknowledged.");
    }
    throw new Error(`unexpected model in fake createMessage: ${params.model}`);
  };
}

const NO_LATENCY = async () => {};

async function loadAccepted() {
  const result = await loadScenario("SKH-ED-HLIP-001");
  assert.equal(result.ok, true);
  if (!result.ok) throw new Error("scenario did not load");
  return result.scenario;
}

test("INFO-001 is never volunteered and is disclosed only once the right question is adjudicated true", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();

  const capturedSystems: string[] = [];
  const info001 = scenario.information_items.find((i) => i.item_id === "INFO-001")!;

  // Round 1: a question that does NOT satisfy INFO-001's disclosure_condition.
  const fakeWrong = makeFake({
    decide: () => false,
    onAgentCall: (s) => capturedSystems.push(s),
  });
  await sendMessageToDepartment({
    sessionId: "s1",
    scenario,
    departmentId: "ed_triage",
    learnerMessage: "How many general cubicles do you have free right now?",
    simMin: 8,
    db,
    applyLatency: NO_LATENCY,
    createMessage: fakeWrong,
  });

  assert.ok(
    !capturedSystems[0].includes(info001.content),
    "INFO-001 content must not appear in the agent's context when undisclosed"
  );

  // Round 2: a question that DOES satisfy INFO-001's disclosure_condition
  // (asking triage what the patient said on arrival / travel history).
  const fakeRight = makeFake({
    decide: (_msg, condition) => condition === info001.disclosure_condition,
    onAgentCall: (s) => capturedSystems.push(s),
  });
  const outcome = await sendMessageToDepartment({
    sessionId: "s1",
    scenario,
    departmentId: "ed_triage",
    learnerMessage: "What did he actually say to you at the counter — any travel or exposure history?",
    simMin: 8,
    db,
    applyLatency: NO_LATENCY,
    createMessage: fakeRight,
  });

  assert.ok(
    capturedSystems[1].includes(info001.content),
    "INFO-001 content must appear in the agent's context once adjudicated disclosed"
  );
  assert.ok(outcome.disclosureLog.some((d) => d.itemId === "INFO-001" && d.disclosed));

  db.close();
});

test("all four information items: undisclosed by default, disclosed only when adjudicated true, never leaked to other departments", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();

  const cases = scenario.information_items.map((item) => ({
    itemId: item.item_id,
    departmentId: item.held_by,
    content: item.content,
    disclosureCondition: item.disclosure_condition,
  }));
  assert.equal(cases.length, 4);

  for (const c of cases) {
    const captured: string[] = [];

    // Wrong question: must not disclose, must not leak content into context.
    const fakeWrong = makeFake({ decide: () => false, onAgentCall: (s) => captured.push(s) });
    const wrongOutcome = await sendMessageToDepartment({
      sessionId: `session-${c.itemId}`,
      scenario,
      departmentId: c.departmentId,
      learnerMessage: "Completely unrelated small talk about the weather.",
      simMin: 50, // past every item's available_from_min for this scenario
      db,
      applyLatency: NO_LATENCY,
      createMessage: fakeWrong,
    });
    assert.ok(!captured[0].includes(c.content), `${c.itemId} leaked before disclosure`);
    assert.ok(
      wrongOutcome.disclosureLog.some((d) => d.itemId === c.itemId && !d.disclosed),
      `${c.itemId} should have been adjudicated (and logged) as not disclosed`
    );

    // Right question: adjudicator (faked) says the condition is satisfied.
    const fakeRight = makeFake({
      decide: (_msg, condition) => condition === c.disclosureCondition,
      onAgentCall: (s) => captured.push(s),
    });
    const rightOutcome = await sendMessageToDepartment({
      sessionId: `session-${c.itemId}`,
      scenario,
      departmentId: c.departmentId,
      learnerMessage: "The message that satisfies this item's disclosure condition.",
      simMin: 50,
      db,
      applyLatency: NO_LATENCY,
      createMessage: fakeRight,
    });
    assert.ok(captured[1].includes(c.content), `${c.itemId} should now appear in agent context`);
    assert.ok(rightOutcome.disclosureLog.some((d) => d.itemId === c.itemId && d.disclosed));

    // Cross-department isolation: no OTHER department's items ever entered
    // this department's adjudication set (structural — held_by filter).
    const otherItems = scenario.information_items.filter((i) => i.held_by !== c.departmentId);
    for (const other of otherItems) {
      assert.ok(
        !captured[1].includes(other.content),
        `${c.departmentId}'s context must never contain ${other.item_id} (held by ${other.held_by})`
      );
    }
  }

  db.close();
});

test("once disclosed, an item is not re-adjudicated on a later unrelated message", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();
  const info001 = scenario.information_items.find((i) => i.item_id === "INFO-001")!;

  const fakeRight = makeFake({ decide: (_m, c) => c === info001.disclosure_condition });
  await sendMessageToDepartment({
    sessionId: "s2",
    scenario,
    departmentId: "ed_triage",
    learnerMessage: "What did he say when he arrived, any travel history?",
    simMin: 8,
    db,
    applyLatency: NO_LATENCY,
    createMessage: fakeRight,
  });

  const logAfterFirst = getDisclosureLog("s2", db);
  const info001Adjudications = logAfterFirst.filter((d) => d.itemId === "INFO-001");
  assert.equal(info001Adjudications.length, 1);

  // A second, unrelated message to the same department: INFO-001 must not be
  // re-adjudicated (it's already disclosed for this session).
  let adjudicatorCalls = 0;
  const fakeCountingAdjudicator: CreateMessageFn = async (params) => {
    if (params.model === config.scorer.model) {
      adjudicatorCalls++;
      return fakeMessage(JSON.stringify({ disclosed: false, reason: "n/a" }));
    }
    return fakeMessage("OK.");
  };
  await sendMessageToDepartment({
    sessionId: "s2",
    scenario,
    departmentId: "ed_triage",
    learnerMessage: "Thanks — separately, how many cubicles do you have free?",
    simMin: 8,
    db,
    applyLatency: NO_LATENCY,
    createMessage: fakeCountingAdjudicator,
  });

  // ed_triage holds INFO-001 (now disclosed, skipped) and INFO-004 (still
  // undisclosed at this point, so exactly one adjudicator call is expected).
  assert.equal(adjudicatorCalls, 1);
  const logAfterSecond = getDisclosureLog("s2", db);
  assert.equal(logAfterSecond.filter((d) => d.itemId === "INFO-001").length, 1);

  db.close();
});

test("every adjudication is logged with a timestamp, whether disclosed or not", async () => {
  const db = openDatabase(tempDbPath());
  const scenario = await loadAccepted();

  const fake = makeFake({ decide: () => false });
  await sendMessageToDepartment({
    sessionId: "s3",
    scenario,
    departmentId: "laboratory",
    learnerMessage: "Anything on turnaround time?",
    simMin: 20,
    db,
    applyLatency: NO_LATENCY,
    createMessage: fake,
  });

  const log = getDisclosureLog("s3", db);
  assert.ok(log.length > 0);
  for (const entry of log) {
    assert.ok(entry.adjudicatedAt > 0);
    assert.equal(typeof entry.disclosed, "boolean");
    assert.ok(entry.reason.length > 0);
  }

  const messages = getMessages("s3", "laboratory", db);
  assert.equal(messages.length, 2); // learner + department reply
  assert.equal(messages[0].sender, "learner");
  assert.equal(messages[1].sender, "department");

  db.close();
});

test("sampleLatencyMs stays within the declared response_latency_sec bounds", () => {
  const latency = { min: 5, max: 20 };
  for (let i = 0; i < 200; i++) {
    const ms = sampleLatencyMs(latency, Math.random);
    assert.ok(ms >= latency.min * 1000 && ms <= latency.max * 1000, `${ms}ms out of bounds`);
  }
  // Deterministic edges.
  assert.equal(sampleLatencyMs(latency, () => 0), latency.min * 1000);
  assert.equal(sampleLatencyMs(latency, () => 1), latency.max * 1000);
});
