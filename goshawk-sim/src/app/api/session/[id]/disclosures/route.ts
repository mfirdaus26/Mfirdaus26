import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionScenarioId } from "@/lib/session";
import { getDisclosureLog } from "@/lib/comms";

/**
 * GET /api/session/:id/disclosures — the full information-flow audit trace
 * for this session: every adjudication call, logged with a timestamp,
 * whether it resulted in disclosure or not.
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

  const disclosures = getDisclosureLog(id, db);
  return NextResponse.json({ ok: true, disclosures });
}
