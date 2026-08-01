"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Free-text capture for a decision point.
 *
 * NON-NEGOTIABLE: `interaction_mode` is the schema constant
 * `free_text_rationale`. This component renders exactly one input surface —
 * a text box — and a submit button. No options, no buttons-as-answers, no
 * checklists, ever.
 */
export function DecisionPointPanel({
  sessionId,
  dpId,
  label,
  prompt,
  timeLimitSec,
  startedAt,
  initialSubmittedAt,
  initialResponseText,
  initialLatencyMs,
}: {
  sessionId: string;
  dpId: string;
  label: string;
  prompt: string;
  timeLimitSec: number | null;
  startedAt: number;
  initialSubmittedAt: number | null;
  initialResponseText: string | null;
  initialLatencyMs: number | null;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(initialSubmittedAt !== null);
  const [responseText, setResponseText] = useState(initialResponseText ?? "");
  const [latencyMs, setLatencyMs] = useState(initialLatencyMs);
  const autoSubmitted = useRef(false);

  const deadline = useMemo(
    () => (timeLimitSec != null ? startedAt + timeLimitSec * 1000 : null),
    [startedAt, timeLimitSec]
  );
  const [remainingMs, setRemainingMs] = useState(() =>
    deadline != null ? Math.max(0, deadline - Date.now()) : null
  );

  const submit = useRef(async (text: string) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/session/${encodeURIComponent(sessionId)}/decision/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "could not submit");
        return;
      }
      setSubmitted(true);
      setResponseText(data.decision.responseText);
      setLatencyMs(data.decision.latencyMs);
      router.refresh();
    } catch {
      setError("network error submitting response");
    } finally {
      setSubmitting(false);
    }
  });

  useEffect(() => {
    if (submitted || deadline == null) return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, deadline - Date.now());
      setRemainingMs(remaining);
      if (remaining <= 0 && !autoSubmitted.current) {
        autoSubmitted.current = true;
        const text = draft.trim() || "(time expired — no response entered)";
        submit.current(text);
      }
    }, 250);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submitted, deadline]);

  if (submitted) {
    return (
      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            {label} <span className="font-mono text-xs text-slate-400">{dpId}</span>
          </h2>
          <span className="rounded bg-emerald-100 px-2 py-1 font-mono text-xs font-semibold text-emerald-800">
            submitted
          </span>
        </div>
        {latencyMs != null && (
          <p className="mt-1 text-xs text-slate-500">
            Submitted after {(latencyMs / 1000).toFixed(1)}s
          </p>
        )}
        <div className="mt-3 whitespace-pre-wrap rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800">
          {responseText}
        </div>
        <p className="mt-2 text-xs text-slate-400">
          This response is locked and cannot be changed.
        </p>
      </section>
    );
  }

  const secondsLeft = remainingMs != null ? Math.ceil(remainingMs / 1000) : null;
  const mm = secondsLeft != null ? String(Math.floor(secondsLeft / 60)).padStart(2, "0") : null;
  const ss = secondsLeft != null ? String(secondsLeft % 60).padStart(2, "0") : null;
  const urgent = secondsLeft != null && secondsLeft <= 30;

  return (
    <section className="rounded-lg border border-blue-300 bg-blue-50/40 p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">
          {label} <span className="font-mono text-xs text-slate-400">{dpId}</span>
        </h2>
        {secondsLeft != null && (
          <span
            className={`rounded px-2 py-1 font-mono text-sm font-semibold ${
              urgent ? "bg-rose-100 text-rose-800" : "bg-slate-900 text-white"
            }`}
          >
            {mm}:{ss}
          </span>
        )}
      </div>
      <p className="mt-2 text-sm text-slate-800">{prompt}</p>

      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        disabled={submitting}
        rows={6}
        placeholder="Set out what you do now and why…"
        className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
      />

      <div className="mt-3 flex items-center gap-3">
        <button
          onClick={() => submit.current(draft.trim())}
          disabled={submitting || !draft.trim()}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {submitting ? "Submitting…" : "Submit response"}
        </button>
        <span className="text-xs text-slate-500">
          Submission locks your response. You cannot edit it afterwards.
        </span>
      </div>
      {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
    </section>
  );
}
