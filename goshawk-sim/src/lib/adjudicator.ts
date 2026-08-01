/**
 * Disclosure adjudicator — a call distinct from the department agent.
 *
 * NON-NEGOTIABLE: before an agent replies, a distinct call adjudicates each
 * of that department's undisclosed items. Only items adjudicated `true` may
 * enter the agent's reply context. Keeping this separate from generation is
 * deliberate — it stops information leaking through creative phrasing, and it
 * makes the disclosure trace auditable (every call, logged, with a reason).
 *
 * Deliberately data-minimal: the adjudicator never receives the item's
 * confidential `content` — only the plain-language `disclosure_condition` it
 * must check the learner's message against. It cannot leak what it never saw.
 *
 * Uses the strong model role (config.scorer) with thinking disabled for
 * speed, since this runs before every department reply. Fails closed: a
 * response that can't be parsed as the expected JSON, even after one retry,
 * is treated as non-disclosure rather than risking a false leak.
 */
import { config } from "./config";
import { defaultCreateMessage, extractText, type CreateMessageFn } from "./anthropic";
import { extractJsonObject } from "./json-extract";

export interface AdjudicationResult {
  disclosed: boolean;
  reason: string;
}

const SYSTEM_PROMPT = `You are a strict, literal-minded adjudicator for a hospital outbreak-readiness training simulation. Your only job: decide whether a trainee's message to a department satisfies a specific disclosure condition.

You do not know, and must not guess, the confidential content this would unlock — you are only checking whether the condition, as written, is met by what the trainee actually asked.

Be strict: topical relevance is not enough. The trainee must actually ask what the condition specifies, not merely mention a related subject.

Respond with strict JSON only, no other text: {"disclosed": boolean, "reason": string}. "reason" is one sentence, referencing the trainee's own wording where relevant.`;

function buildUserPrompt(learnerMessage: string, disclosureCondition: string): string {
  return `Disclosure condition: "${disclosureCondition}"\n\nTrainee's message: "${learnerMessage}"`;
}

function parseResult(text: string): AdjudicationResult | null {
  const jsonText = extractJsonObject(text);
  if (!jsonText) return null;
  try {
    const parsed = JSON.parse(jsonText);
    if (typeof parsed.disclosed === "boolean" && typeof parsed.reason === "string") {
      return { disclosed: parsed.disclosed, reason: parsed.reason };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Adjudicate one information item against one learner message.
 *
 * `createMessage` defaults to the real Anthropic call; tests inject a fake so
 * this fully exercises the parse/retry/fail-closed logic without a live key.
 */
export async function adjudicateDisclosure(
  learnerMessage: string,
  disclosureCondition: string,
  createMessage: CreateMessageFn = defaultCreateMessage
): Promise<AdjudicationResult> {
  const userPrompt = buildUserPrompt(learnerMessage, disclosureCondition);

  const first = await createMessage({
    model: config.scorer.model,
    max_tokens: config.scorer.maxTokens,
    thinking: { type: "disabled" },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userPrompt }],
  });
  const firstText = extractText(first);
  const parsed = parseResult(firstText);
  if (parsed) return parsed;

  // Retry once, feeding back that the previous response was not valid JSON.
  const retry = await createMessage({
    model: config.scorer.model,
    max_tokens: config.scorer.maxTokens,
    thinking: { type: "disabled" },
    system: SYSTEM_PROMPT,
    messages: [
      { role: "user", content: userPrompt },
      { role: "assistant", content: firstText },
      {
        role: "user",
        content:
          'Your previous response was not valid JSON matching {"disclosed": boolean, "reason": string}. Respond again with ONLY that JSON object, nothing else.',
      },
    ],
  });
  const retryParsed = parseResult(extractText(retry));
  if (retryParsed) return retryParsed;

  return {
    disclosed: false,
    reason:
      "adjudication response was not valid JSON after retry; defaulting to non-disclosure for safety",
  };
}
