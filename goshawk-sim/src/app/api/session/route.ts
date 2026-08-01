import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { createSession } from "@/lib/session";

/**
 * POST /api/session  { scenarioId }
 *
 * Creates a new anonymous session. A session can only be created against a
 * scenario the validator returns ACCEPTED for — consistent with the loader
 * contract that a scenario which does not validate does not load.
 */
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { scenarioId?: unknown };
  const scenarioId = typeof body.scenarioId === "string" ? body.scenarioId : null;

  if (!scenarioId) {
    return NextResponse.json(
      { ok: false, message: "scenarioId is required" },
      { status: 400 }
    );
  }

  const result = await loadScenario(scenarioId);
  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "scenario is not ACCEPTED; a session cannot be created against it",
        validation: result.validation,
      },
      { status: 422 }
    );
  }

  const session = createSession(scenarioId, result.scenario);
  return NextResponse.json({ ok: true, session });
}
