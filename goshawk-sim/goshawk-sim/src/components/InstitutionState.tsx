import type { GoshawkScenario } from "@/types";

/**
 * Renders institution_state exactly as the scenario JSON states it.
 *
 * README rule 8: starting resource numbers are unvalidated assumptions under
 * SME review. Render what the JSON says. Add nothing. `TBC` fields (DORSCON,
 * EPPF tier) render as literal "TBC" (README rule 7).
 */
export function InstitutionState({ scenario }: { scenario: GoshawkScenario }) {
  const s = scenario.institution_state;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">
        Institution state
      </h2>

      <dl className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            DORSCON level
          </dt>
          <dd className="mt-0.5 text-sm text-slate-900">
            {s.dorscon_level ?? "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
            EPPF tier
          </dt>
          <dd className="mt-0.5 text-sm text-slate-900">
            {s.eppf_tier ?? "—"}
          </dd>
        </div>
      </dl>

      <div className="mt-6">
        <h3 className="text-sm font-semibold text-slate-800">Resources</h3>
        <div className="mt-3 overflow-hidden rounded-md border border-slate-200">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">Resource</th>
                <th className="px-3 py-2 font-medium text-right">
                  Available at T0
                </th>
                <th className="px-3 py-2 font-medium text-right">Capacity</th>
                <th className="px-3 py-2 font-medium">Unit</th>
                <th className="px-3 py-2 font-medium">Held by</th>
              </tr>
            </thead>
            <tbody>
              {s.resources.map((r) => (
                <tr
                  key={r.resource_id}
                  className="border-b border-slate-100 last:border-0"
                >
                  <td className="px-3 py-2">
                    <div className="text-slate-900">{r.label}</div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {r.resource_id}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums text-slate-900">
                    {r.available_at_t0}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600">
                    {r.capacity}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{r.unit}</td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-500">
                    {r.held_by ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
