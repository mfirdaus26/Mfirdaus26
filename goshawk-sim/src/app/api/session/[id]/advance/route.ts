import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import {
  advanceSession,
  getSessionScenarioId,
  SessionCompletedError,
  SessionNotFoundError,
} from "@/lib/session";

/** POST /api/session/:id/advance — move the sim clock to the next timeline node. */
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
