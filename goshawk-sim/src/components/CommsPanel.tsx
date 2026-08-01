"use client";
import { useEffect, useRef, useState } from "react";

interface DepartmentOption {
  id: string;
  label: string;
}

interface MessageItem {
  id: string;
  sender: "learner" | "department";
  body: string;
  simMin: number;
  createdAt: number;
}

export function CommsPanel({
  sessionId,
  departments,
  onMessageSent,
}: {
  sessionId: string;
  departments: DepartmentOption[];
  onMessageSent?: () => void;
}) {
  const [activeDept, setActiveDept] = useState(departments[0]?.id ?? "");
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  async function loadHistory(departmentId: string) {
    setLoadingHistory(true);
    try {
      const res = await fetch(
        `/api/session/${encodeURIComponent(sessionId)}/messages?departmentId=${encodeURIComponent(departmentId)}`
      );
      const data = await res.json();
      if (data.ok) setMessages(data.messages);
    } finally {
      setLoadingHistory(false);
    }
  }

  useEffect(() => {
    loadHistory(activeDept);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, activeDept]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    setDraft("");

    const optimisticId = `optimistic-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: optimisticId, sender: "learner", body: text, simMin: 0, createdAt: Date.now() },
    ]);

    try {
      const res = await fetch(`/api/session/${encodeURIComponent(sessionId)}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ departmentId: activeDept, text }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.message || "message failed");
        setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
        return;
      }
      await loadHistory(activeDept);
      onMessageSent?.();
    } catch {
      setError("network error sending message");
      setMessages((prev) => prev.filter((m) => m.id !== optimisticId));
    } finally {
      setSending(false);
    }
  }

  const activeLabel = departments.find((d) => d.id === activeDept)?.label ?? "";

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">Comms</h2>
      <p className="mt-1 text-sm text-slate-600">
        Departments answer only what they are asked. They never volunteer information.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {departments.map((d) => (
          <button
            key={d.id}
            onClick={() => setActiveDept(d.id)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              activeDept === d.id
                ? "bg-slate-900 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="mt-4 h-72 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3">
        {loadingHistory && <p className="text-sm text-slate-400">Loading…</p>}
        {!loadingHistory && messages.length === 0 && (
          <p className="text-sm text-slate-400">No messages yet. Ask a question to begin.</p>
        )}
        <div className="space-y-2">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`max-w-[80%] rounded-md px-3 py-2 text-sm ${
                m.sender === "learner"
                  ? "ml-auto bg-blue-600 text-white"
                  : "border border-slate-200 bg-white text-slate-800"
              }`}
            >
              {m.body}
            </div>
          ))}
          {sending && (
            <div className="max-w-[80%] rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-400">
              {activeLabel} is responding…
            </div>
          )}
        </div>
        <div ref={bottomRef} />
      </div>

      <div className="mt-3 flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          disabled={sending}
          placeholder={`Message ${activeLabel}…`}
          className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
        />
        <button
          onClick={send}
          disabled={sending || !draft.trim()}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          Send
        </button>
      </div>
      {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
    </section>
  );
}
