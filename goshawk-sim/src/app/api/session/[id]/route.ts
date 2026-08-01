import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSession, getSessionScenarioId } from "@/lib/session";

/** GET /api/session/:id — current session state, re-derived from the scenario. */
export const dynamic = "force-dynamic";

export async function GET(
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

  const session = getSession(id, result.scenario, db);
  return NextResponse.json({ ok: true, session });
}
