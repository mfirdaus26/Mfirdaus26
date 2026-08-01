/**
 * Loader contract tests. Proves the two required behaviours of Stage 0:
 *   1. SKH-ED-HLIP-001 loads (ACCEPTED) and its scenario data is available.
 *   2. SKH-ED-HLIP-999.broken is refused with exactly 14 failures and does NOT
 *      load (no scenario data returned).
 *
 * Run with: npm run test:loader
 * (Node strips the TypeScript types; the loader shells out to the real
 * goshawk-core validator, so this exercises the true contract end to end.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  loadScenario,
  parseValidatorOutput,
} from "../src/lib/scenario-loader.ts";

test("SKH-ED-HLIP-001 loads and is ACCEPTED", async () => {
  const r = await loadScenario("SKH-ED-HLIP-001");
  assert.equal(r.ok, true, "scenario should load");
  if (r.ok) {
    assert.equal(r.validation.verdict, "ACCEPTED");
    assert.equal(r.validation.failures.length, 0);
    assert.equal(r.scenario.scenario_id, "SKH-ED-HLIP-001");
    // Clinical context and institution state must be present to render.
    assert.ok(r.scenario.clinical_context.pathogen_profile.designation);
    assert.ok(r.scenario.institution_state.resources.length > 0);
  }
});

test("SKH-ED-HLIP-999.broken is refused with 14 failures and does not load", async () => {
  const r = await loadScenario("SKH-ED-HLIP-999.broken");
  assert.equal(r.ok, false, "broken fixture must not load");
  if (!r.ok) {
    assert.equal(r.reason, "rejected");
    assert.equal(r.validation.verdict, "REJECTED");
    assert.equal(
      r.validation.failures.length,
      14,
      "broken fixture must produce exactly 14 failures"
    );
    // The refusal must carry the rule ids so the UI can state which rules failed.
    const rules = new Set(r.validation.failures.map((f) => f.rule));
    for (const expected of ["R02", "R03", "R04", "R05", "R06", "R07", "R08", "R09", "R11", "R12", "R15"]) {
      assert.ok(rules.has(expected), `expected a ${expected} failure`);
    }
  }
});

test("parser recovers findings and verdict from validator output", () => {
  const sample = [
    "==============================================================================",
    "  [FAIL] R02    timeline t_min values are not non-decreasing: [0, 8, 15, 25, 12, 50, 70]",
    "  [warn] R13    29 source_ref clauses are still 'TBC'",
    "  [info] R08    DP-01 requires information from 2 departments: ed_triage, ipc",
    "------------------------------------------------------------------------------",
    "  14 failure(s), 7 warning(s)   →   REJECTED",
  ].join("\n");
  const report = parseValidatorOutput(sample, 1);
  assert.equal(report.verdict, "REJECTED");
  assert.equal(report.failures.length, 1);
  assert.equal(report.failures[0].rule, "R02");
  assert.equal(report.warnings.length, 1);
  assert.equal(report.info.length, 1);
  assert.equal(report.failureCount, 14);
  assert.equal(report.warningCount, 7);
});
