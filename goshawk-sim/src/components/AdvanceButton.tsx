"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function AdvanceButton({
  sessionId,
  disabled,
}: {
  sessionId: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function advance() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/session/${encodeURIComponent(sessionId)}/advance`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "could not advance");
        return;
      }
      router.refresh();
    } catch {
      setError("network error advancing session");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        onClick={advance}
        disabled={disabled || loading}
        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        {disabled ? "Session complete" : loading ? "Advancing…" : "Advance to next node"}
      </button>
      {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
    </div>
  );
}
