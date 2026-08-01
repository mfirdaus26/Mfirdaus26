import Link from "next/link";
import { notFound } from "next/navigation";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSessionScenarioId } from "@/lib/session";
import { buildAarView } from "@/lib/aar";
import { AarSheet } from "@/components/AarSheet";

export const dynamic = "force-dynamic";

export default async function AarPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const db = getDb();

  const scenarioId = getSessionScenarioId(id, db);
  if (!scenarioId) notFound();

  const result = await loadScenario(scenarioId);
  if (!result.ok) {
    return (
      <div className="rounded-lg border border-rose-200 bg-white p-6 text-sm text-rose-800">
        The scenario underlying this session no longer validates
        (verdict: {result.validation.verdict}). The AAR cannot be rendered.
      </div>
    );
  }

  const view = buildAarView(id, result.scenario, db);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/session/${encodeURIComponent(id)}`}
          className="text-sm text-blue-700 hover:underline"
        >
          ← Session {id}
        </Link>
        <h1 className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
          After-Action Review
        </h1>
        <p className="text-sm text-slate-500">{view.scenarioTitle}</p>
      </div>

      <AarSheet view={view} />
    </div>
  );
}
