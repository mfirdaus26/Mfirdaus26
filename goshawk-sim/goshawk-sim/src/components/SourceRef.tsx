import type { SourceRef as Ref } from "@/types";

/**
 * Renders a source_ref exactly as the JSON states it. A `TBC` clause is rendered
 * as literal "TBC" (README rule 7: render TBC clauses as TBC; do not invent
 * clause text).
 */
export function SourceRef({ refObj }: { refObj: Ref }) {
  return (
    <span className="font-mono text-[11px] text-slate-500">
      {refObj.doc_id} · clause {refObj.clause}
    </span>
  );
}
