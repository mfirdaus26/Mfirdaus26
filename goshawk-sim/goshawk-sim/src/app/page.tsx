import Link from "next/link";
import { listScenarios } from "@/lib/catalog";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const scenarios = await listScenarios();

  return (
    <div className="space-y-8">
      <section>
        <h1 className="text-xl font-semibold tracking-tight">
          Scenario catalogue
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Every scenario is validated by the read-only goshawk-core validator
          before it can load. A scenario that does not return{" "}
          <span className="font-mono">ACCEPTED</span> is refused, and the exact
          doctrinal rules that failed are shown. Regression fixtures are listed
          so you can confirm the refusal path.
        </p>
      </section>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3 font-medium">Scenario id</th>
              <th className="px-4 py-3 font-medium">Kind</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {scenarios.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-slate-500">
                  No scenarios found in the goshawk-core checkout.
                </td>
              </tr>
            )}
            {scenarios.map((s) => (
              <tr
                key={s.scenarioId}
                className="border-b border-slate-100 last:border-0"
              >
                <td className="px-4 py-3 font-mono text-slate-900">
                  {s.scenarioId}
                </td>
                <td className="px-4 py-3">
                  {s.isRegressionFixture ? (
                    <span className="rounded bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700">
                      regression fixture · must be refused
                    </span>
                  ) : (
                    <span className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                      scenario
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right">
                  <Link
                    href={`/scenario/${encodeURIComponent(s.scenarioId)}`}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    Load →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
