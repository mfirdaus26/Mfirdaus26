import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";

/**
 * Server-only scenario load endpoint. The validator shell-out and any future
 * API keys live on the server; nothing here is exposed to the client bundle.
 *
 * GET /api/scenario/:id
 *   200 + scenario data when ACCEPTED.
 *   422 + validation failures when the validator refuses the scenario.
 *   500 + message when the validator cannot be run.
 */
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const scenarioId = decodeURIComponent(id);
  const result = await loadScenario(scenarioId);

  if (result.ok) {
    return NextResponse.json({
      ok: true,
      scenarioId: result.scenarioId,
      validation: summarise(result.validation),
      scenario: result.scenario,
    });
  }

  const status = result.reason === "rejected" ? 422 : 500;
  return NextResponse.json(
    {
      ok: false,
      scenarioId: result.scenarioId,
      reason: result.reason,
      message: result.message,
      validation: summarise(result.validation),
    },
    { status }
  );
}

function summarise(v: Awaited<ReturnType<typeof loadScenario>>["validation"]) {
  return {
    verdict: v.verdict,
    failureCount: v.failureCount,
    warningCount: v.warningCount,
    failures: v.failures,
    warnings: v.warnings,
    info: v.info,
  };
}
