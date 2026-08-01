import type { ValidationReport as Report } from "@/lib/scenario-loader";

/**
 * Renders the doctrinal validator's findings. Used both when a scenario is
 * refused (failures) and when it loads (surfaced warnings). The failures list
 * is the mechanism by which the UI "states which rules failed".
 */
export function ValidationReport({
  report,
  showWarnings = true,
}: {
  report: Report;
  showWarnings?: boolean;
}) {
  return (
    <div className="space-y-4">
      {report.failures.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-rose-800">
            {report.failures.length} failure
            {report.failures.length === 1 ? "" : "s"}
          </h3>
          <ul className="mt-2 divide-y divide-rose-100 overflow-hidden rounded-md border border-rose-200 bg-rose-50">
            {report.failures.map((f, i) => (
              <li key={i} className="flex gap-3 px-3 py-2 text-sm">
                <span className="mt-0.5 shrink-0 rounded bg-rose-200 px-1.5 py-0.5 font-mono text-xs font-semibold text-rose-900">
                  {f.rule}
                </span>
                <span className="text-rose-900">{f.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showWarnings && report.warnings.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-amber-800">
            {report.warnings.length} warning
            {report.warnings.length === 1 ? "" : "s"}
          </h3>
          <ul className="mt-2 divide-y divide-amber-100 overflow-hidden rounded-md border border-amber-200 bg-amber-50">
            {report.warnings.map((f, i) => (
              <li key={i} className="flex gap-3 px-3 py-2 text-sm">
                <span className="mt-0.5 shrink-0 rounded bg-amber-200 px-1.5 py-0.5 font-mono text-xs font-semibold text-amber-900">
                  {f.rule}
                </span>
                <span className="text-amber-900">{f.message}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
