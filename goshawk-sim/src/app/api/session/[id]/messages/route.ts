import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getSessionScenarioId } from "@/lib/session";
import { getMessages } from "@/lib/comms";

/** GET /api/session/:id/messages?departmentId=xxx — transcript for one department. */
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const departmentId = new URL(req.url).searchParams.get("departmentId");
  if (!departmentId) {
    return NextResponse.json(
      { ok: false, message: "departmentId query param is required" },
      { status: 400 }
    );
  }

  const db = getDb();
  const scenarioId = getSessionScenarioId(id, db);
  if (!scenarioId) {
    return NextResponse.json({ ok: false, message: "session not found" }, { status: 404 });
  }

  const messages = getMessages(id, departmentId, db);
  return NextResponse.json({ ok: true, messages });
}
