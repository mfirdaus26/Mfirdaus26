import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSession, getSessionScenarioId } from "@/lib/session";
import {
  startDecisionPoint,
  submitDecisionResponse,
  DecisionAlreadySubmittedError,
} from "@/lib/decision";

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

  try {
    const state = submitDecisionResponse(id, dpId, text, db);
    return NextResponse.json({ ok: true, decision: state });
  } catch (err) {
    if (err instanceof DecisionAlreadySubmittedError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 409 });
    }
    throw err;
  }
}
