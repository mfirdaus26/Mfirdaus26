import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSessionScenarioId } from "@/lib/session";
import { buildAarView } from "@/lib/aar";

/**
 * GET /api/session/:id/aar — the After-Action Review view for this session:
 * BPG domain scores, per-criterion cited spans, decision latency per DP,
 * departments contacted vs not, and decision-critical information never
 * obtained. Available at any point in the session — reflects whatever has
 * been scored/persisted so far, not only a completed run.
 */
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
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

  const aar = buildAarView(id, result.scenario, db);
  return NextResponse.json({ ok: true, aar });
}
