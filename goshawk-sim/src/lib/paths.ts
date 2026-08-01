/**
 * Filesystem locations for the read-only goshawk-core checkout.
 *
 * goshawk-core/ is READ-ONLY. Everything here only reads from it. The core dir
 * defaults to a sibling of the goshawk-sim project root and can be overridden
 * with GOSHAWK_CORE_DIR. Server-only module.
 */
import { join, resolve } from "node:path";

/** goshawk-sim project root (process cwd under `next dev`/`next start`). */
export const SIM_ROOT = process.cwd();

/** Read-only goshawk-core checkout. */
export const CORE_DIR =
  process.env.GOSHAWK_CORE_DIR || resolve(SIM_ROOT, "..", "goshawk-core");

/** The doctrinal validator we shell out to — never ported to TypeScript. */
export const VALIDATOR_PATH = join(CORE_DIR, "tools", "validate.py");

/** Directory of scenario JSON documents. */
export const SCENARIOS_DIR = join(CORE_DIR, "scenarios");

/** Python interpreter used to run the validator. */
export const PYTHON = process.env.GOSHAWK_PYTHON || "python3";

/** Resolve a scenario id to its JSON path within the read-only core. */
export function scenarioPath(scenarioId: string): string {
  return join(SCENARIOS_DIR, `${scenarioId}.json`);
}
