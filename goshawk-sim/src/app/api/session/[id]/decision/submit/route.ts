import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSession, getSessionScenarioId } from "@/lib/session";
import {
  startDecisionPoint,
  submitDecisionResponse,
  DecisionAlreadySubmittedError,
} from "@/lib/decision";
import { getAllMessages } from "@/lib/comms";
import { scoreDecisionPoint, type TranscriptEntry } from "@/lib/scorer";
import { persistScores } from "@/lib/scores";

/**
 * POST /api/session/:id/decision/submit  { text }
 *
 * The dp_id is derived from the session's CURRENT node server-side — never
 * trusted from the client — so a learner can only submit against the
 * decision point actually in front of them. Locks on success: a second
 * submission for the same decision point is refused (409), not overwritten.
 *
 * Calls startDecisionPoint itself (idempotent) rather than assuming the
 * session page already did — this route must work for any client, not only
 * one that rendered the page first.
 *
 * On successful submission, immediately scores every rubric criterion for
 * this decision point (see src/lib/scorer.ts) against the comms transcript
 * accumulated so far, and persists the verified results. Scoring happens
 * AFTER the response is already locked in, so a scoring failure (e.g. no
 * ANTHROPIC_API_KEY) must never turn into a 500 that looks like the
 * submission itself failed — the response is safely recorded either way.
 * Such failures are reported back as `scoringError` on an otherwise-ok
 * response, not as an HTTP error.
 */
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";

  if (!text) {
    return NextResponse.json(
      { ok: false, message: "text is required" },
      { status: 400 }
    );
  }

  const db = getDb();
  const scenarioId = getSessionScenarioId(id, db);
  if (!scenarioId) {
    return NextResponse.json({ ok: false, message: "session not found" }, { status: 404 });
  }

  const result = await loadScenario(scenarioId);
  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        message: "underlying scenario no longer validates",
        validation: result.validation,
      },
      { status: 500 }
    );
  }

  const session = getSession(id, result.scenario, db);
  if (!session) {
    return NextResponse.json({ ok: false, message: "session not found" }, { status: 404 });
  }

  const dpId = session.currentNode?.decisionPointRef;
  if (session.currentNode?.type !== "decision" || !dpId) {
    return NextResponse.json(
      { ok: false, message: "the current node is not a decision point" },
      { status: 400 }
    );
  }

  const decisionPoint = result.scenario.decision_points.find((dp) => dp.dp_id === dpId);
  if (!decisionPoint) {
    return NextResponse.json(
      { ok: false, message: `unknown decision point: ${dpId}` },
      { status: 500 }
    );
  }
  startDecisionPoint(id, dpId, decisionPoint.time_limit_sec ?? null, db);

  let state;
  try {
    state = submitDecisionResponse(id, dpId, text, db);
  } catch (err) {
    if (err instanceof DecisionAlreadySubmittedError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 409 });
    }
    throw err;
  }

  try {
    const departmentLabels = new Map(
      result.scenario.departments.map((d) => [d.department_id, d.label])
    );
    const transcript: TranscriptEntry[] = getAllMessages(id, db).map((m) => {
      const label = departmentLabels.get(m.departmentId) ?? m.departmentId;
      return m.sender === "learner"
        ? { fromLabel: "Trainee", toLabel: label, text: m.body }
        : { fromLabel: label, toLabel: "Trainee", text: m.body };
    });

    const scores = await scoreDecisionPoint({
      scenario: result.scenario,
      dpId,
      learnerResponse: text,
      transcript,
    });
    persistScores(id, dpId, scores, db);

    return NextResponse.json({ ok: true, decision: state, scores });
  } catch (err) {
    // The decision response above is already locked and persisted — a
    // scoring failure must not present itself as a failed submission.
    console.error(`scoring failed for session ${id}, dp ${dpId}:`, err);
    const message = err instanceof Error ? err.message : "unknown scoring error";
    return NextResponse.json({ ok: true, decision: state, scores: null, scoringError: message });
  }
}
