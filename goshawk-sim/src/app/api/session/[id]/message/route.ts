import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSession, getSessionScenarioId } from "@/lib/session";
import { sendMessageToDepartment, DepartmentNotFoundError } from "@/lib/comms";

/**
 * POST /api/session/:id/message  { departmentId, text }
 *
 * The full comms flow: adjudicate this department's undisclosed items against
 * the learner's message (logged either way), then generate the department's
 * in-persona reply after a sampled response delay.
 */
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as {
    departmentId?: unknown;
    text?: unknown;
  };
  const departmentId = typeof body.departmentId === "string" ? body.departmentId : null;
  const text = typeof body.text === "string" ? body.text.trim() : "";

  if (!departmentId || !text) {
    return NextResponse.json(
      { ok: false, message: "departmentId and non-empty text are required" },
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

  try {
    const outcome = await sendMessageToDepartment({
      sessionId: id,
      scenario: result.scenario,
      departmentId,
      learnerMessage: text,
      simMin: session.currentSimMin,
      db,
    });
    return NextResponse.json({ ok: true, ...outcome });
  } catch (err) {
    if (err instanceof DepartmentNotFoundError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: 404 });
    }
    throw err;
  }
}
