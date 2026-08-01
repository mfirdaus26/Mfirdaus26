import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import {
  advanceSession,
  getSession,
  getSessionScenarioId,
  SessionCompletedError,
  SessionNotFoundError,
} from "@/lib/session";
import { hasSubmittedResponse } from "@/lib/decision";

/**
 * POST /api/session/:id/advance — move the sim clock to the next timeline node.
 *
 * Stage 3 gate: if the CURRENT node is a decision point, advancing is refused
 * until a response has been submitted for it (see src/lib/decision.ts). This
 * is enforced here rather than inside advanceSession() itself — Stage 1's
 * state machine advances through every node type unconditionally; Stage 3
 * layers the refusal on top by simply not calling it yet.
 */
export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const db = getDb();

  const scenarioId = getSessionScenarioId(id, db);
  if (!scenarioId) {
    return NextResponse.json(
      { ok: false, message: "session not found" },
      { status: 404 }
    );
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

  const current = getSession(id, result.scenario, db);
  const pendingDpId = current?.currentNode?.decisionPointRef;
  if (
    current?.currentNode?.type === "decision" &&
    pendingDpId &&
    !hasSubmittedResponse(id, pendingDpId, db)
  ) {
    return NextResponse.json(
      {
        ok: false,
        message: `submit a response to ${pendingDpId} before advancing`,
      },
      { status: 409 }
    );
  }

  try {
    const session = advanceSession(id, result.scenario, db);
    return NextResponse.json({ ok: true, session });
  } catch (err) {
    if (err instanceof SessionCompletedError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 409 });
    }
    if (err instanceof SessionNotFoundError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 404 });
    }
    throw err;
  }
}
