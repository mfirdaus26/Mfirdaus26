/**
 * Thin Anthropic SDK client wrapper.
 *
 * NON-NEGOTIABLE (README rule 6): server-only. The API key is read from
 * ANTHROPIC_API_KEY (see config.ts) and this module must never be imported
 * into a client component.
 */
import Anthropic from "@anthropic-ai/sdk";
import { getAnthropicApiKey } from "./config";

let client: Anthropic | undefined;

export function getAnthropicClient(): Anthropic {
  if (!client) {
    client = new Anthropic({ apiKey: getAnthropicApiKey() });
  }
  return client;
}

/** Concatenate the text blocks of a non-streaming Messages response. */
export function extractText(message: Anthropic.Message): string {
  return message.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
}

/**
 * Injectable seam for the actual API call. Production code uses
 * defaultCreateMessage; tests supply a fake so the adjudicator and
 * department-agent control flow (gating, logging, context isolation) can be
 * proven without a live ANTHROPIC_API_KEY or network access.
 */
export type CreateMessageFn = (
  params: Anthropic.MessageCreateParamsNonStreaming
) => Promise<Anthropic.Message>;

export const defaultCreateMessage: CreateMessageFn = (params) =>
  getAnthropicClient().messages.create(params);
