/**
 * Scenario loader.
 *
 * CORE CONTRACT (README rule 3 + kickoff): the doctrinal rules R02–R16 are NOT
 * ported to TypeScript. We shell out to goshawk-core/tools/validate.py and parse
 * its result. A scenario that does not return ACCEPTED does not load, and the
 * caller is told exactly which rules failed.
 *
 * Server-only. goshawk-core/ is read-only; this module only reads from it.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import type { GoshawkScenario } from "@/types";
import {
  CORE_DIR,
  PYTHON,
  VALIDATOR_PATH,
  scenarioPath,
} from "./paths";

const execFileAsync = promisify(execFile);

export type FindingLevel = "FAIL" | "warn" | "info";

export interface Finding {
  level: FindingLevel;
  /** Rule id, e.g. "R02", "R01". */
  rule: string;
  message: string;
}

export interface ValidationReport {
  verdict: "ACCEPTED" | "REJECTED" | "UNKNOWN";
  failures: Finding[];
  warnings: Finding[];
  info: Finding[];
  /** Counts as reported by the validator's summary line. */
  failureCount: number;
  warningCount: number;
  /** Full validator stdout, retained verbatim for audit. */
  raw: string;
  exitCode: number;
}

export type LoadResult =
  | {
      ok: true;
      scenarioId: string;
      scenario: GoshawkScenario;
      validation: ValidationReport;
    }
  | {
      ok: false;
      scenarioId: string;
      /** "rejected" = validator refused it; "error" = could not run/parse. */
      reason: "rejected" | "error";
      validation: ValidationReport;
      /** Human-readable explanation when reason is "error". */
      message?: string;
    };

const FINDING_RE = /^\s*\[(FAIL|warn|info)\]\s+(\S+)\s+(.*)$/;
const SUMMARY_RE =
  /(\d+)\s+failure\(s\),\s+(\d+)\s+warning\(s\).*?(ACCEPTED|REJECTED)/;

/**
 * Parse the validator's human-readable report into structured findings.
 * The validator's output format is stable and defined in validate.py:report().
 */
export function parseValidatorOutput(
  stdout: string,
  exitCode: number
): ValidationReport {
  const failures: Finding[] = [];
  const warnings: Finding[] = [];
  const info: Finding[] = [];
  let verdict: ValidationReport["verdict"] = "UNKNOWN";
  let failureCount = 0;
  let warningCount = 0;

  for (const line of stdout.split("\n")) {
    const m = FINDING_RE.exec(line);
    if (m) {
      const level = m[1] as FindingLevel;
      const finding: Finding = { level, rule: m[2], message: m[3].trimEnd() };
      if (level === "FAIL") failures.push(finding);
      else if (level === "warn") warnings.push(finding);
      else info.push(finding);
      continue;
    }
    const s = SUMMARY_RE.exec(line);
    if (s) {
      failureCount = Number(s[1]);
      warningCount = Number(s[2]);
      verdict = s[3] as "ACCEPTED" | "REJECTED";
    }
  }

  // If the validator ran cleanly but we never saw a summary line, fall back to
  // the exit code so a parsing gap can never masquerade as ACCEPTED.
  if (verdict === "UNKNOWN") {
    verdict = exitCode === 0 && failures.length === 0 ? "ACCEPTED" : "REJECTED";
  }

  return {
    verdict,
    failures,
    warnings,
    info,
    failureCount: failureCount || failures.length,
    warningCount: warningCount || warnings.length,
    raw: stdout,
    exitCode,
  };
}

function emptyReport(exitCode: number, raw = ""): ValidationReport {
  return {
    verdict: "UNKNOWN",
    failures: [],
    warnings: [],
    info: [],
    failureCount: 0,
    warningCount: 0,
    raw,
    exitCode,
  };
}

/**
 * Run the doctrinal validator against a scenario file and return its report.
 * Never throws for a rejected scenario — rejection is a normal result. Throws
 * only if the validator cannot be invoked at all.
 */
export async function runValidator(path: string): Promise<ValidationReport> {
  try {
    const { stdout } = await execFileAsync(PYTHON, [VALIDATOR_PATH, path], {
      cwd: CORE_DIR,
      maxBuffer: 8 * 1024 * 1024,
    });
    return parseValidatorOutput(stdout, 0);
  } catch (err: unknown) {
    // execFile rejects on a non-zero exit code. That is expected for REJECTED
    // scenarios (exit 1). Recover stdout/exitCode from the error object.
    const e = err as {
      stdout?: string;
      stderr?: string;
      code?: number;
      message?: string;
    };
    if (typeof e.stdout === "string" && e.stdout.length > 0) {
      return parseValidatorOutput(e.stdout, e.code ?? 1);
    }
    // No stdout at all — the validator could not run (missing python, missing
    // jsonschema, usage error). Surface stderr so the UI can explain it.
    const report = emptyReport(e.code ?? 1, e.stderr || e.message || "");
    report.failures.push({
      level: "FAIL",
      rule: "loader",
      message:
        "validator could not be run: " +
        (e.stderr?.trim() || e.message || "unknown error"),
    });
    report.failureCount = report.failures.length;
    return report;
  }
}

/**
 * Load and validate a scenario by id. The scenario JSON is read and returned
 * ONLY when the validator returns ACCEPTED. A REJECTED or unrunnable scenario
 * yields ok:false with the failures, and the JSON is not parsed into a scenario.
 */
export async function loadScenario(scenarioId: string): Promise<LoadResult> {
  const path = scenarioPath(scenarioId);

  if (!existsSync(VALIDATOR_PATH)) {
    return {
      ok: false,
      scenarioId,
      reason: "error",
      validation: (() => {
        const r = emptyReport(2);
        r.failures.push({
          level: "FAIL",
          rule: "loader",
          message: `validator not found at ${VALIDATOR_PATH}`,
        });
        r.failureCount = 1;
        return r;
      })(),
      message: `validator not found at ${VALIDATOR_PATH}`,
    };
  }

  if (!existsSync(path)) {
    return {
      ok: false,
      scenarioId,
      reason: "error",
      validation: (() => {
        const r = emptyReport(2);
        r.failures.push({
          level: "FAIL",
          rule: "loader",
          message: `scenario file not found: ${path}`,
        });
        r.failureCount = 1;
        return r;
      })(),
      message: `scenario file not found: ${path}`,
    };
  }

  const validation = await runValidator(path);

  if (validation.verdict !== "ACCEPTED") {
    // A scenario that does not return ACCEPTED must not load.
    return { ok: false, scenarioId, reason: "rejected", validation };
  }

  // Accepted — safe to parse and hand back the scenario data.
  let scenario: GoshawkScenario;
  try {
    scenario = JSON.parse(await readFile(path, "utf8")) as GoshawkScenario;
  } catch (err) {
    return {
      ok: false,
      scenarioId,
      reason: "error",
      validation,
      message: `scenario is ACCEPTED but could not be parsed as JSON: ${
        (err as Error).message
      }`,
    };
  }

  return { ok: true, scenarioId, scenario, validation };
}
