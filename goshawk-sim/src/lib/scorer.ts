/**
 * Rubric scorer.
 *
 * NON-NEGOTIABLE: `evidence_requirement` is the schema constant
 * `cite_learner_span`. Every awarded score must carry exact substrings of
 * the learner's own free-text response, verified PROGRAMMATICALLY here — not
 * trusted from the model's own claim. A response that fails verification,
 * even after one retry, is recorded as score 0 with flag `no_evidence`
 * rather than ever surfacing an unverified span.
 *
 * Scores against the anchors only: the prompt is calibrated with every
 * anchor's descriptor and (where present) its `example_rationale`, and the
 * model is told explicitly to pick one declared anchor level — never an
 * invented intermediate mark. A returned score that isn't one of the
 * criterion's declared anchor values is treated as invalid, same as a bad
 * span.
 */
import type { GoshawkScenario, RubricCriterion } from "@/types";
import { config } from "./config";
import { defaultCreateMessage, extractText, type CreateMessageFn } from "./anthropic";
import { extractJsonObject } from "./json-extract";

export interface TranscriptEntry {
  fromLabel: string;
  toLabel: string;
  text: string;
}

export type Confidence = "high" | "medium" | "low";

export interface ScoredCriterion {
  criterionId: string;
  bpgDomainId: string;
  score: number;
  evidenceSpans: string[];
  anchorJustification: string;
  confidence: Confidence;
  /** True only when verification failed twice and the score was forced to 0. */
  noEvidence: boolean;
}

interface RawScorerOutput {
  criterion_id: string;
  score: number;
  evidence_spans: string[];
  anchor_justification: string;
  confidence: Confidence;
}

function buildSystemPrompt(): string {
  return `You are scoring a trainee's free-text response to a decision point in a hospital outbreak-readiness training simulation, against ONE rubric criterion.

Score against the declared anchor levels ONLY. Never invent an intermediate score between anchor levels — pick the single anchor level whose behavioural description best matches what the trainee actually wrote, and only that level.

Every score you award MUST be justified by at least one exact quotation from the trainee's own response — a verbatim substring you can point to, not a paraphrase or summary. Do not award a score without at least one such quotation.

Respond with strict JSON only, no other text:
{"criterion_id": string, "score": integer, "evidence_spans": string[], "anchor_justification": string, "confidence": "high"|"medium"|"low"}

"evidence_spans" must be exact, verbatim substrings copied character-for-character from the trainee's response — never summaries or paraphrases. "anchor_justification" briefly explains why this anchor level applies and not the one above it.`;
}

function buildUserPrompt(
  criterion: RubricCriterion,
  prompt: string,
  learnerResponse: string,
  transcript: TranscriptEntry[]
): string {
  const anchorLines = criterion.anchors
    .slice()
    .sort((a, b) => a.score - b.score)
    .map((a) => {
      const example = a.example_rationale ? `\n  Worked example: "${a.example_rationale}"` : "";
      return `Score ${a.score}: ${a.descriptor}${example}`;
    })
    .join("\n\n");

  const transcriptBlock =
    transcript.length > 0
      ? transcript.map((t) => `${t.fromLabel} -> ${t.toLabel}: ${t.text}`).join("\n")
      : "(no comms transcript preceded this decision point)";

  return [
    `Decision point prompt given to the trainee:\n"${prompt}"`,
    ``,
    `Criterion: ${criterion.descriptor}`,
    ``,
    `Anchor levels (score against these ONLY):`,
    anchorLines,
    ``,
    `Interaction transcript leading up to this decision point (context only — you are scoring the trainee's written response below, not the transcript itself):`,
    transcriptBlock,
    ``,
    `Trainee's free-text response:`,
    `"${learnerResponse}"`,
  ].join("\n");
}

function parseRawOutput(text: string): RawScorerOutput | null {
  const jsonText = extractJsonObject(text);
  if (!jsonText) return null;
  try {
    const parsed = JSON.parse(jsonText);
    if (
      typeof parsed.criterion_id === "string" &&
      typeof parsed.score === "number" &&
      Array.isArray(parsed.evidence_spans) &&
      parsed.evidence_spans.every((s: unknown) => typeof s === "string") &&
      typeof parsed.anchor_justification === "string" &&
      (parsed.confidence === "high" || parsed.confidence === "medium" || parsed.confidence === "low")
    ) {
      return parsed as RawScorerOutput;
    }
    return null;
  } catch {
    return null;
  }
}

/** Every evidence span must be an exact substring of the learner's own response. */
function spansVerify(spans: string[], learnerResponse: string): boolean {
  return spans.length > 0 && spans.every((s) => learnerResponse.includes(s));
}

function scoreIsDeclaredAnchor(score: number, criterion: RubricCriterion): boolean {
  return criterion.anchors.some((a) => a.score === score);
}

function isValid(
  raw: RawScorerOutput | null,
  criterion: RubricCriterion,
  learnerResponse: string
): raw is RawScorerOutput {
  return (
    raw !== null &&
    scoreIsDeclaredAnchor(raw.score, criterion) &&
    spansVerify(raw.evidence_spans, learnerResponse)
  );
}

function toScoredCriterion(criterion: RubricCriterion, raw: RawScorerOutput): ScoredCriterion {
  return {
    criterionId: criterion.criterion_id,
    bpgDomainId: criterion.bpg_domain_id,
    score: raw.score,
    evidenceSpans: raw.evidence_spans,
    anchorJustification: raw.anchor_justification,
    confidence: raw.confidence,
    noEvidence: false,
  };
}

function noEvidenceFallback(criterion: RubricCriterion): ScoredCriterion {
  return {
    criterionId: criterion.criterion_id,
    bpgDomainId: criterion.bpg_domain_id,
    score: 0,
    evidenceSpans: [],
    anchorJustification:
      "scorer could not produce a verified evidence span from the learner's own text after one retry",
    confidence: "low",
    noEvidence: true,
  };
}

function describeFailure(
  raw: RawScorerOutput | null,
  criterion: RubricCriterion,
  learnerResponse: string
): string {
  if (!raw) {
    return "your previous response was not valid JSON matching the required schema";
  }
  if (!scoreIsDeclaredAnchor(raw.score, criterion)) {
    const declared = criterion.anchors.map((a) => a.score).join(", ");
    return `score ${raw.score} is not one of the declared anchor levels (${declared}). Pick exactly one declared anchor level.`;
  }
  const badSpans = raw.evidence_spans.filter((s) => !learnerResponse.includes(s));
  return `one or more of your evidence_spans were not found verbatim in the trainee's response: ${JSON.stringify(
    badSpans
  )}. Every span must be an EXACT substring, copied character-for-character — no paraphrasing.`;
}

/**
 * Score one rubric criterion. Verifies every returned span is an exact
 * substring of the learner's response and that the score is a declared
 * anchor level; retries once with the specific failure fed back; on a
 * second failure, records score 0 with the no_evidence flag rather than
 * ever surfacing an unverified span.
 */
export async function scoreCriterion(params: {
  criterion: RubricCriterion;
  prompt: string;
  learnerResponse: string;
  transcript: TranscriptEntry[];
  createMessage?: CreateMessageFn;
}): Promise<ScoredCriterion> {
  const { criterion, prompt, learnerResponse, transcript } = params;
  const createMessage = params.createMessage ?? defaultCreateMessage;

  const system = buildSystemPrompt();
  const userPrompt = buildUserPrompt(criterion, prompt, learnerResponse, transcript);

  const first = await createMessage({
    model: config.scorer.model,
    max_tokens: config.scorer.maxTokens,
    system,
    messages: [{ role: "user", content: userPrompt }],
  });
  const firstText = extractText(first);
  const firstParsed = parseRawOutput(firstText);

  if (isValid(firstParsed, criterion, learnerResponse)) {
    return toScoredCriterion(criterion, firstParsed);
  }

  const failureReason = describeFailure(firstParsed, criterion, learnerResponse);
  const retry = await createMessage({
    model: config.scorer.model,
    max_tokens: config.scorer.maxTokens,
    system,
    messages: [
      { role: "user", content: userPrompt },
      { role: "assistant", content: firstText },
      {
        role: "user",
        content: `${failureReason}\n\nRespond again with ONLY the corrected JSON object.`,
      },
    ],
  });
  const retryParsed = parseRawOutput(extractText(retry));
  if (isValid(retryParsed, criterion, learnerResponse)) {
    return toScoredCriterion(criterion, retryParsed);
  }

  return noEvidenceFallback(criterion);
}

/** Score every rubric criterion declared for a decision point. */
export async function scoreDecisionPoint(params: {
  scenario: GoshawkScenario;
  dpId: string;
  learnerResponse: string;
  transcript: TranscriptEntry[];
  createMessage?: CreateMessageFn;
}): Promise<ScoredCriterion[]> {
  const dp = params.scenario.decision_points.find((d) => d.dp_id === params.dpId);
  if (!dp) throw new Error(`unknown decision point: ${params.dpId}`);

  const results: ScoredCriterion[] = [];
  for (const criterion of dp.rubric_criteria) {
    results.push(
      await scoreCriterion({
        criterion,
        prompt: dp.prompt,
        learnerResponse: params.learnerResponse,
        transcript: params.transcript,
        createMessage: params.createMessage,
      })
    );
  }
  return results;
}
