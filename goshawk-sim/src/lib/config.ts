/**
 * Single source of truth for the two model roles and other runtime knobs.
 *
 * Two model roles, configurable in exactly one place (this file):
 *   - department agents: fast model, persona-constrained, short outputs
 *   - scorer / adjudicator: strong model, structured JSON, deterministic-leaning
 *
 * The two families are NOT interchangeable request shapes. Haiku 4.5 predates
 * the Opus 5 / Fable 5 generation's removal of temperature/top_p/top_k and has
 * no `effort` parameter; Claude Opus 5 rejects `temperature` outright (400) and
 * is tuned via `output_config.effort` instead. Kept as separate config shapes
 * so a caller can't accidentally send a Haiku-only or Opus-only field to the
 * wrong family.
 *
 * NOTE: the @anthropic-ai/sdk version pinned in this project predates typed
 * support for `output_config.effort` and adaptive thinking (`{type:"adaptive"}`)
 * — its ThinkingConfigParam is still `enabled(budget_tokens) | disabled`. Since
 * `budget_tokens` mode 400s on Opus 5, callers targeting the strong model use
 * `thinking: {type: "disabled"}` (fully typed, no workaround) rather than
 * fighting the stale types for adaptive thinking. Revisit when the SDK ships
 * the newer request shape.
 *
 * NON-NEGOTIABLE (README rule 6): the Anthropic key is read here on the SERVER
 * only. Nothing in this file may be imported into a client component, and no
 * value here is ever exposed via NEXT_PUBLIC_*. Keep it server-only.
 */

export interface DepartmentAgentConfig {
  /** Fast model id for the four department agents. */
  model: string;
  maxTokens: number;
  temperature: number;
}

export interface StrongModelConfig {
  /** Strong model id used for structured judgment calls. */
  model: string;
  maxTokens: number;
}

export interface GoshawkConfig {
  departmentAgent: DepartmentAgentConfig;
  /** Used for both the disclosure adjudicator (Stage 2) and the rubric scorer (Stage 4). */
  scorer: StrongModelConfig;
}

export const config: GoshawkConfig = {
  departmentAgent: {
    model: process.env.GOSHAWK_DEPT_MODEL || "claude-haiku-4-5-20251001",
    maxTokens: 400,
    temperature: 0.4,
  },
  scorer: {
    model: process.env.GOSHAWK_SCORER_MODEL || "claude-opus-5",
    maxTokens: 1024,
  },
};

/**
 * Read the Anthropic API key. Server-only. Throws if a caller tries to use it
 * from a context where it is unset so a missing key fails loudly rather than
 * silently degrading. Never call this from client code.
 */
export function getAnthropicApiKey(): string {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. It must be provided server-side only; " +
        "never expose it to the client or via NEXT_PUBLIC_*."
    );
  }
  return key;
}
