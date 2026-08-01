/**
 * Best-effort extraction of a JSON object from an LLM text response. Strips
 * common wrapping (markdown code fences) and returns the first balanced
 * `{...}` block. Callers still JSON.parse the result and validate its shape —
 * this only locates candidate text.
 */
export function extractJsonObject(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  for (let i = start; i < candidate.length; i++) {
    if (candidate[i] === "{") depth++;
    else if (candidate[i] === "}") {
      depth--;
      if (depth === 0) return candidate.slice(start, i + 1);
    }
  }
  return null;
}
