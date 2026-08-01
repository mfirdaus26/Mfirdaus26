import type { AarView } from "@/lib/aar";

/**
 * The AAR sheet: one screen covering BPG domain scores (with the placeholder
 * qualifier), per-criterion score with cited span and anchor justification,
 * decision latency per DP, departments contacted vs not, and decision-critical
 * information never obtained. Renders only what buildAarView computed from
 * persisted data — no fabricated content (README rule 8).
 */
export function AarSheet({ view }: { view: AarView }) {
  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-slate-900">BPG domain scores</h2>
          <a
            href={`/api/session/${encodeURIComponent(view.sessionId)}/aar/export`}
            className="rounded bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
          >
            Export AAR (.md)
          </a>
        </div>
        <p className="mt-1 text-xs text-amber-800">
          BPG domain codes are placeholder — pending NCID v2026-1 mapping.
        </p>

        <div className="mt-4 space-y-5">
          {view.domainScores.map((domain) => (
            <div key={domain.domainId} className="rounded-md border border-slate-200 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="font-mono text-xs text-slate-400">{domain.domainId}</span>{" "}
                  <span className="text-sm font-semibold text-slate-900">{domain.label}</span>
                  <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                    {domain.qualifier}
                  </span>
                </div>
                <span className="font-mono text-xs text-slate-500">
                  {domain.sourceRef.doc_id} · clause {domain.sourceRef.clause}
                </span>
              </div>

              <p className="mt-2 text-sm text-slate-700">
                {domain.weightedAchieved == null ? (
                  <span className="text-slate-400">
                    not yet scored ({domain.scoredCriteriaCount}/{domain.totalCriteriaCount} criteria)
                  </span>
                ) : (
                  <>
                    <span className="font-semibold">{domain.weightedAchieved}</span> /{" "}
                    {domain.weightedPossible} weighted{" "}
                    <span className="text-slate-400">
                      ({domain.scoredCriteriaCount}/{domain.totalCriteriaCount} criteria scored)
                    </span>
                  </>
                )}
              </p>

              <ul className="mt-3 space-y-3">
                {domain.criteria.map((c) => (
                  <li key={c.criterionId} className="rounded bg-slate-50 p-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="font-mono text-xs text-slate-500">
                        {c.criterionId} · {c.dpId} — {c.dpLabel}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">
                        {c.scored ? `${c.score} / ${c.maxScore}` : "not yet scored"}
                        {c.noEvidence && (
                          <span className="ml-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium text-rose-800">
                            no_evidence
                          </span>
                        )}
                        {c.confidence && (
                          <span className="ml-1 text-xs font-normal text-slate-400">
                            confidence: {c.confidence}
                          </span>
                        )}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-700">{c.descriptor}</p>
                    {c.scored && (
                      <div className="mt-2 space-y-1">
                        {c.evidenceSpans.length > 0 ? (
                          c.evidenceSpans.map((span, i) => (
                            <blockquote
                              key={i}
                              className="border-l-2 border-slate-300 pl-2 text-sm italic text-slate-600"
                            >
                              &ldquo;{span}&rdquo;
                            </blockquote>
                          ))
                        ) : (
                          <p className="text-sm text-slate-400">no verified span</p>
                        )}
                        {c.anchorJustification && (
                          <p className="text-xs text-slate-500">
                            <span className="font-medium">Anchor justification:</span>{" "}
                            {c.anchorJustification}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Decision latency</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
              <th className="py-2 pr-4">DP</th>
              <th className="py-2 pr-4">Label</th>
              <th className="py-2 pr-4">Status</th>
              <th className="py-2 pr-4">Time limit (s)</th>
              <th className="py-2 pr-4">Latency (s)</th>
            </tr>
          </thead>
          <tbody>
            {view.decisionLatencies.map((dp) => (
              <tr key={dp.dpId} className="border-b border-slate-100">
                <td className="py-2 pr-4 font-mono text-xs">{dp.dpId}</td>
                <td className="py-2 pr-4">{dp.label}</td>
                <td className="py-2 pr-4">
                  <StatusBadge status={dp.status} />
                </td>
                <td className="py-2 pr-4 text-slate-600">{dp.timeLimitSec ?? "—"}</td>
                <td className="py-2 pr-4 text-slate-600">
                  {dp.latencySec != null ? dp.latencySec.toFixed(1) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">Departments contacted</h2>
        <ul className="mt-3 space-y-1.5">
          {view.departmentContacts.map((d) => (
            <li key={d.departmentId} className="flex items-center gap-2 text-sm">
              <span
                className={`inline-flex h-4 w-4 items-center justify-center rounded text-[10px] font-bold ${
                  d.contacted ? "bg-emerald-600 text-white" : "border border-slate-300 text-transparent"
                }`}
              >
                ✓
              </span>
              <span className="font-medium text-slate-900">{d.label}</span>
              <span className="text-slate-500">
                {d.contacted
                  ? `— ${d.messageCount} message(s), first contact T+${d.firstContactSimMin} min`
                  : "— not contacted"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Decision-critical information never obtained
        </h2>
        {view.missedCriticalInformation.length === 0 ? (
          <p className="mt-3 text-sm text-emerald-700">
            Every decision-critical item was obtained during the exercise.
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {view.missedCriticalInformation.map((item) => (
              <li key={item.itemId} className="rounded bg-rose-50 p-3">
                <div className="font-mono text-xs text-rose-800">
                  {item.itemId} · held by {item.heldByLabel}
                </div>
                <p className="mt-1 text-sm text-slate-800">{item.content}</p>
                <p className="mt-1 text-xs text-slate-500">
                  <span className="font-medium">To obtain:</span> {item.disclosureCondition}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    not_started: "bg-slate-100 text-slate-500",
    in_progress: "bg-amber-100 text-amber-800",
    submitted: "bg-emerald-100 text-emerald-800",
  };
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${map[status] ?? ""}`}>
      {status}
    </span>
  );
}
