import Link from "next/link";
import { notFound } from "next/navigation";
import { loadScenario } from "@/lib/scenario-loader";
import { getDb } from "@/lib/db";
import { getSession, getSessionScenarioId } from "@/lib/session";
import { startDecisionPoint } from "@/lib/decision";
import { AdvanceButton } from "@/components/AdvanceButton";
import { CommsSection } from "@/components/CommsSection";
import { DecisionPointPanel } from "@/components/DecisionPointPanel";

export const dynamic = "force-dynamic";

export default async function SessionPage({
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
        (verdict: {result.validation.verdict}). Session state is preserved but
        cannot be rendered.
      </div>
    );
  }

  const session = getSession(id, result.scenario, db);
  if (!session) notFound();

  const dpId = session.currentNode?.decisionPointRef ?? null;
  const isDecisionNode = Boolean(session.currentNode?.type === "decision" && dpId);
  const decisionPoint = isDecisionNode
    ? result.scenario.decision_points.find((dp) => dp.dp_id === dpId)
    : undefined;
  // Idempotent: safe to call on every page load, does not reset an
  // already-started or already-submitted decision point.
  const decisionState =
    isDecisionNode && decisionPoint
      ? startDecisionPoint(session.id, decisionPoint.dp_id, decisionPoint.time_limit_sec ?? null, db)
      : null;
  const advanceDisabled =
    session.status === "completed" || (isDecisionNode && decisionState?.submittedAt == null);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link
            href={`/scenario/${encodeURIComponent(scenarioId)}`}
            className="text-sm text-blue-700 hover:underline"
          >
            ← {scenarioId}
          </Link>
          <h1 className="mt-1 font-mono text-lg font-semibold tracking-tight">
            Session {session.id}
          </h1>
        </div>
        <div className="flex items-center gap-3">
          {session.status === "completed" && (
            <Link
              href={`/session/${encodeURIComponent(session.id)}/aar`}
              className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
            >
              View AAR
            </Link>
          )}
          <StatusBadge status={session.status} />
        </div>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-slate-900">Sim clock</h2>
          <span className="font-mono text-sm text-slate-500">
            T+{session.currentSimMin} min
          </span>
        </div>

        {session.currentNode ? (
          <div className="mt-4">
            <div className="flex items-center gap-2">
              <NodeTypeBadge type={session.currentNode.type} />
              <span className="font-mono text-xs text-slate-400">
                {session.currentNode.nodeId}
              </span>
              {session.currentNode.decisionPointRef && (
                <span className="font-mono text-xs text-slate-400">
                  → {session.currentNode.decisionPointRef}
                </span>
              )}
            </div>
            <p className="mt-3 text-sm text-slate-800">
              {session.currentNode.narrative}
            </p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-500">
            Session has not started. Advance to begin at T0.
          </p>
        )}

        <div className="mt-6">
          <AdvanceButton sessionId={session.id} disabled={advanceDisabled} />
          {isDecisionNode && decisionState?.submittedAt == null && (
            <p className="mt-2 text-xs text-slate-500">
              Submit your response below to continue.
            </p>
          )}
        </div>
      </section>

      {isDecisionNode && decisionPoint && decisionState && (
        <DecisionPointPanel
          sessionId={session.id}
          dpId={decisionPoint.dp_id}
          label={decisionPoint.label}
          prompt={decisionPoint.prompt}
          timeLimitSec={decisionPoint.time_limit_sec ?? null}
          startedAt={decisionState.startedAt}
          initialSubmittedAt={decisionState.submittedAt}
          initialResponseText={decisionState.responseText}
          initialLatencyMs={decisionState.latencyMs}
        />
      )}

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Information available at T+{session.currentSimMin}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Gated on <span className="font-mono">available_from_min</span>. This
          is not disclosure — departments still never volunteer information
          (Stage 2).
        </p>
        <ul className="mt-3 flex flex-wrap gap-2">
          {session.availableInformationItemIds.length === 0 && (
            <li className="text-sm text-slate-400">none yet</li>
          )}
          {session.availableInformationItemIds.map((itemId) => (
            <li
              key={itemId}
              className="rounded bg-slate-100 px-2 py-1 font-mono text-xs text-slate-700"
            >
              {itemId}
            </li>
          ))}
        </ul>
      </section>

      <CommsSection
        sessionId={session.id}
        departments={result.scenario.departments.map((d) => ({
          id: d.department_id,
          label: d.label,
        }))}
      />
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === "completed"
      ? "bg-slate-200 text-slate-700"
      : "bg-emerald-100 text-emerald-800";
  return (
    <span className={`rounded px-3 py-1 font-mono text-xs font-semibold ${cls}`}>
      {status}
    </span>
  );
}

function NodeTypeBadge({ type }: { type: string }) {
  const map: Record<string, string> = {
    scene: "bg-slate-100 text-slate-700",
    inject: "bg-amber-100 text-amber-800",
    decision: "bg-blue-100 text-blue-800",
    resolution: "bg-emerald-100 text-emerald-800",
  };
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${map[type] ?? ""}`}>
      {type}
    </span>
  );
}
