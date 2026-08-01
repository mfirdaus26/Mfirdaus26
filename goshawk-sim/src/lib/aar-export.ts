/**
 * Renders an AarView (src/lib/aar.ts) to a plain-text Markdown report — the
 * "exportable to a local file" requirement. This writes nothing to disk
 * itself; the API route streams the returned string as a download. No
 * network call, no external service — the file never leaves the machine
 * running the server.
 */
import type { AarView } from "./aar";

function fmtTime(ms: number | null): string {
  return ms == null ? "—" : new Date(ms).toISOString();
}

function fmtScore(score: number | null, maxScore: number, noEvidence: boolean): string {
  if (score == null) return "not yet scored";
  const flag = noEvidence ? " [no_evidence]" : "";
  return `${score} / ${maxScore}${flag}`;
}

export function renderAarMarkdown(view: AarView): string {
  const lines: string[] = [];

  lines.push(`# GOSHAWK After-Action Review`);
  lines.push("");
  lines.push(`- Session: \`${view.sessionId}\``);
  lines.push(`- Scenario: ${view.scenarioTitle} (\`${view.scenarioId}\`)`);
  lines.push(`- Generated: ${fmtTime(view.generatedAt)}`);
  lines.push("");

  lines.push(`## BPG domain scores`);
  lines.push("");
  lines.push(`> BPG domain codes are ${view.domainScores[0]?.qualifier ?? "placeholder — pending NCID v2026-1 mapping"}.`);
  lines.push("");
  for (const domain of view.domainScores) {
    const summary =
      domain.weightedAchieved == null
        ? `not yet scored (${domain.scoredCriteriaCount}/${domain.totalCriteriaCount} criteria scored)`
        : `${domain.weightedAchieved} / ${domain.weightedPossible} weighted (${domain.scoredCriteriaCount}/${domain.totalCriteriaCount} criteria scored)`;
    lines.push(`### ${domain.domainId} — ${domain.label}`);
    lines.push(`Source: ${domain.sourceRef.doc_id} · clause ${domain.sourceRef.clause}`);
    lines.push(`Score: ${summary}`);
    lines.push("");
    for (const c of domain.criteria) {
      lines.push(
        `- **${c.criterionId}** (${c.dpId}: ${c.dpLabel}) — ${fmtScore(c.score, c.maxScore, c.noEvidence)}${c.confidence ? `, confidence: ${c.confidence}` : ""}`
      );
      lines.push(`  Descriptor: ${c.descriptor}`);
      if (c.scored) {
        if (c.evidenceSpans.length > 0) {
          lines.push(`  Cited span(s):`);
          for (const span of c.evidenceSpans) {
            lines.push(`  > "${span}"`);
          }
        } else {
          lines.push(`  Cited span(s): none — score forced to 0 (no_evidence)`);
        }
        lines.push(`  Anchor justification: ${c.anchorJustification ?? "—"}`);
      }
      lines.push("");
    }
  }

  lines.push(`## Decision latency`);
  lines.push("");
  lines.push(`| DP | Label | Status | Time limit (s) | Latency (s) |`);
  lines.push(`|---|---|---|---|---|`);
  for (const dp of view.decisionLatencies) {
    lines.push(
      `| ${dp.dpId} | ${dp.label} | ${dp.status} | ${dp.timeLimitSec ?? "—"} | ${dp.latencySec != null ? dp.latencySec.toFixed(1) : "—"} |`
    );
  }
  lines.push("");

  lines.push(`## Departments contacted`);
  lines.push("");
  for (const d of view.departmentContacts) {
    const mark = d.contacted ? "x" : " ";
    const detail = d.contacted
      ? `${d.messageCount} message(s), first contact T+${d.firstContactSimMin} min`
      : "not contacted";
    lines.push(`- [${mark}] ${d.label} — ${detail}`);
  }
  lines.push("");

  lines.push(`## Decision-critical information never obtained`);
  lines.push("");
  if (view.missedCriticalInformation.length === 0) {
    lines.push(`None — every decision-critical item was obtained during the exercise.`);
  } else {
    for (const item of view.missedCriticalInformation) {
      lines.push(`- **${item.itemId}** (held by ${item.heldByLabel}): "${item.content}"`);
      lines.push(`  To obtain: ${item.disclosureCondition}`);
    }
  }
  lines.push("");

  return lines.join("\n");
}
