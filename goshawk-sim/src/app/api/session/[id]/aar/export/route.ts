import { NextResponse } from "next/server";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSessionScenarioId } from "@/lib/session";
import { buildAarView } from "@/lib/aar";
import { renderAarMarkdown } from "@/lib/aar-export";

/**
 * GET /api/session/:id/aar/export — the AAR sheet as a downloadable
 * Markdown file (README rule 6: streamed straight from this local server,
 * saved to wherever the browser puts downloads — never uploaded or stored
 * anywhere else).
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
  const markdown = renderAarMarkdown(aar);
  const filename = `goshawk-aar-${scenarioId}-${id}.md`;

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
