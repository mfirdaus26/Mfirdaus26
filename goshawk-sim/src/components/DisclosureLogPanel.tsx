"use client";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";

interface DisclosureEntry {
  departmentId: string;
  itemId: string;
  disclosed: boolean;
  reason: string;
  adjudicatedAt: number;
}

export interface DisclosureLogHandle {
  refresh: () => void;
}

/**
 * Renders the full disclosure adjudication log for a session — the
 * information-flow trace that makes an interdepartmental failure
 * demonstrable rather than asserted.
 */
export const DisclosureLogPanel = forwardRef<DisclosureLogHandle, { sessionId: string }>(
  function DisclosureLogPanel({ sessionId }, ref) {
    const [entries, setEntries] = useState<DisclosureEntry[]>([]);
    const [loading, setLoading] = useState(true);

    async function refresh() {
      setLoading(true);
      try {
        const res = await fetch(`/api/session/${encodeURIComponent(sessionId)}/disclosures`);
        const data = await res.json();
        if (data.ok) setEntries(data.disclosures);
      } finally {
        setLoading(false);
      }
    }

    useImperativeHandle(ref, () => ({ refresh }));

    useEffect(() => {
      refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionId]);

    return (
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Disclosure log</h2>
          <button onClick={refresh} className="text-xs text-blue-700 hover:underline">
            Refresh
          </button>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          Every adjudication call, logged with a timestamp — disclosed or not.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="py-1.5 pr-3">Item</th>
                <th className="py-1.5 pr-3">Department</th>
                <th className="py-1.5 pr-3">Disclosed</th>
                <th className="py-1.5">Reason</th>
              </tr>
            </thead>
            <tbody>
              {!loading && entries.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-3 text-slate-400">
                    No adjudications yet.
                  </td>
                </tr>
              )}
              {entries.map((e, i) => (
                <tr key={i} className="border-b border-slate-100 align-top last:border-0">
                  <td className="py-1.5 pr-3 font-mono text-xs">{e.itemId}</td>
                  <td className="py-1.5 pr-3 font-mono text-xs">{e.departmentId}</td>
                  <td className="py-1.5 pr-3">
                    <span
                      className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                        e.disclosed
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {e.disclosed ? "yes" : "no"}
                    </span>
                  </td>
                  <td className="py-1.5 text-slate-700">{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }
);
