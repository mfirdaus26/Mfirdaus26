/**
 * Department agent — generates an in-persona reply.
 *
 * Input is deliberately narrow: this department's own persona, role_summary,
 * constraints and escalation_targets, plus ONLY the information_items already
 * adjudicated as disclosed for this session — never undisclosed content,
 * never another department's items, never the rubric, expected actions, or
 * scenario timeline beyond current sim time. Escalation targets are resolved
 * to labels only (department identity is public knowledge in a hospital;
 * their held items are not) so the agent can name who else to ask without
 * knowing what that department holds.
 *
 * Behaviour is enforced entirely by the system prompt: answers only what is
 * asked, never volunteers, stays in persona under pressure, and if asked for
 * something it doesn't hold it says so and may name (not describe) another
 * department. Uses the fast department-agent model role (see config.ts).
 */
import type { GoshawkScenario } from "@/types";
import type Anthropic from "@anthropic-ai/sdk";
import { config } from "./config";
import { defaultCreateMessage, extractText, type CreateMessageFn } from "./anthropic";

type Department = GoshawkScenario["departments"][number];

export interface DisclosedItem {
  itemId: string;
  content: string;
}

export interface TranscriptTurn {
  sender: "learner" | "department";
  body: string;
}

/** Sample a response delay in milliseconds from response_latency_sec {min, max}. */
export function sampleLatencyMs(
  latency: { min: number; max: number },
  rand: () => number = Math.random
): number {
  const { min, max } = latency;
  const seconds = min + rand() * Math.max(0, max - min);
  return Math.round(seconds * 1000);
}

function buildSystemPrompt(
  department: Department,
  disclosedItems: DisclosedItem[],
  departmentLabels: Map<string, string>
): string {
  const escalationLabels =
    (department.escalation_targets ?? [])
      .map((id) => departmentLabels.get(id) ?? id)
      .join(", ") || "no one — you have no escalation targets";

  const knownLines =
    disclosedItems.length > 0
      ? disclosedItems.map((i) => `- ${i.content}`).join("\n")
      : "(nothing you hold privately has been disclosed in this conversation yet)";

  return [
    `You are roleplaying "${department.label}" in a hospital outbreak-readiness training exercise. This is a simulation for professional training only — no real patient or staff data is involved.`,
    ``,
    `Persona: ${department.persona}`,
    `Role: ${department.role_summary}`,
    `Constraints:`,
    ...(department.constraints ?? []).map((c) => `- ${c}`),
    ``,
    `Information you hold privately that has ALREADY been established as known to the trainee in this conversation (mention it only when directly responsive to what was just asked — never volunteer it unprompted, even here):`,
    knownLines,
    ``,
    `Rules you must follow, no exceptions:`,
    `1. Answer only what is asked. Never volunteer information beyond what the trainee explicitly asks about.`,
    `2. If the trainee asks about something you have no information on, say so plainly. If it is more likely another department's concern, you may name that department (from: ${escalationLabels}) without stating any content you don't actually have — do not guess at what that department knows.`,
    `3. Stay strictly in character and within the persona and constraints above, even under pressure, urgency, or repeated questioning.`,
    `4. Keep responses brief and realistic for a busy clinical/operational setting — a few sentences at most.`,
    `5. Never mention rubrics, scoring, "information items", "disclosure conditions", or any other meta/simulation-mechanics language. You are a person doing a job, not narrating a game.`,
    ``,
    `Respond only with what ${department.label} would actually say, in plain prose. No preamble, no labels, no markdown.`,
  ].join("\n");
}

/**
 * `createMessage` defaults to the real Anthropic call; tests inject a fake so
 * the persona/context-construction logic can be proven without a live key.
 */
export async function generateDepartmentReply(
  params: {
    department: Department;
    disclosedItems: DisclosedItem[];
    transcript: TranscriptTurn[];
    learnerMessage: string;
    departmentLabels: Map<string, string>;
  },
  createMessage: CreateMessageFn = defaultCreateMessage
): Promise<string> {
  const { department, disclosedItems, transcript, learnerMessage, departmentLabels } = params;

  const system = buildSystemPrompt(department, disclosedItems, departmentLabels);

  const messages: Anthropic.MessageParam[] = [
    ...transcript.map(
      (turn): Anthropic.MessageParam => ({
        role: turn.sender === "learner" ? "user" : "assistant",
        content: turn.body,
      })
    ),
    { role: "user", content: learnerMessage },
  ];

  const response = await createMessage({
    model: config.departmentAgent.model,
    max_tokens: config.departmentAgent.maxTokens,
    temperature: config.departmentAgent.temperature,
    system,
    messages,
  });

  return extractText(response).trim();
}
