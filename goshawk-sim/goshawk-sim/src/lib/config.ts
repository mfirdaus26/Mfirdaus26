/**
 * Single source of truth for the two model roles and other runtime knobs.
 *
 * Two model roles, configurable in exactly one place (this file):
 *   - department agents: fast model, persona-constrained, short outputs
 *   - scorer:            strong model, structured JSON, deterministic settings
 *
 * NON-NEGOTIABLE (README rule 6): the Anthropic key is read here on the SERVER
 * only. Nothing in this file may be imported into a client component, and no
 * value here is ever exposed via NEXT_PUBLIC_*. Keep it server-only.
 */

export interface ModelRole {
  /** Anthropic model id. */
  model: string;
  /** Upper bound on generated tokens for this role. */
  maxTokens: number;
  /** Sampling temperature. Scorer is deterministic; agents have a little slack. */
  temperature: number;
}

export interface GoshawkConfig {
  /** Fast model role for the four department agents. */
  departmentAgent: ModelRole;
  /** Strong model role for the scorer. Deterministic, structured JSON output. */
  scorer: ModelRole;
}

/**
 * Model role configuration. Env overrides let an operator pin a model without
 * editing code; the defaults use the current Claude family.
 */
export const config: GoshawkConfig = {
  departmentAgent: {
    model: process.env.GOSHAWK_DEPT_MODEL || "claude-haiku-4-5-20251001",
    maxTokens: 400,
    temperature: 0.4,
  },
  scorer: {
    model: process.env.GOSHAWK_SCORER_MODEL || "claude-opus-5",
    maxTokens: 2000,
    temperature: 0,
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
