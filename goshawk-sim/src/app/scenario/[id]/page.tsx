import Link from "next/link";
import { loadScenario } from "@/lib/scenario-loader";
import { ValidationReport } from "@/components/ValidationReport";
import { ClinicalContext } from "@/components/ClinicalContext";
import { InstitutionState } from "@/components/InstitutionState";
import { StartSessionButton } from "@/components/StartSessionButton";

export const dynamic = "force-dynamic";

export default async function ScenarioPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const scenarioId = decodeURIComponent(id);
  const result = await loadScenario(scenarioId);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/" className="text-sm text-blue-700 hover:underline">
            ← Catalogue
          </Link>
          <h1 className="mt-1 font-mono text-lg font-semibold tracking-tight">
            {scenarioId}
          </h1>
        </div>
        <VerdictBadge ok={result.ok} verdict={result.validation.verdict} />
      </div>

      {!result.ok ? (
        <section className="space-y-4 rounded-lg border border-rose-200 bg-white p-6">
          <div>
            <h2 className="text-base font-semibold text-rose-800">
              {result.reason === "rejected"
                ? "Scenario refused by the validator"
                : "Scenario could not be loaded"}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {result.reason === "rejected"
                ? "This scenario did not return ACCEPTED, so it does not load. " +
                  "The doctrinal rules that failed are listed below."
                : result.message}
            </p>
          </div>
          <ValidationReport report={result.validation} />
          <details className="text-xs text-slate-500">
            <summary className="cursor-pointer select-none">
              Raw validator output
            </summary>
            <pre className="mt-2 overflow-x-auto rounded bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
              {result.validation.raw || "(no output captured)"}
            </pre>
          </details>
        </section>
      ) : (
        <>
          {result.scenario.title && (
            <p className="max-w-3xl text-sm text-slate-700">
              {result.scenario.title}
            </p>
          )}
          <StartSessionButton scenarioId={scenarioId} />
          <ClinicalContext scenario={result.scenario} />
          <InstitutionState scenario={result.scenario} />

          {result.validation.warnings.length > 0 && (
            <section className="rounded-lg border border-slate-200 bg-white p-6">
              <h2 className="text-base font-semibold text-slate-900">
                Validator warnings
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                The scenario is ACCEPTED. These warnings are surfaced, not
                blocking — several must resolve before SME sign-off.
              </p>
              <div className="mt-4">
                <ValidationReport report={result.validation} />
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function VerdictBadge({
  ok,
  verdict,
}: {
  ok: boolean;
  verdict: string;
}) {
  const cls = ok
    ? "bg-emerald-100 text-emerald-800"
    : "bg-rose-100 text-rose-800";
  return (
    <span className={`rounded px-3 py-1 font-mono text-xs font-semibold ${cls}`}>
      {verdict}
    </span>
  );
}
