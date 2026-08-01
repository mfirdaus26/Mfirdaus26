/**
 * Lists scenario documents available in the read-only goshawk-core checkout.
 * Server-only. Reads the scenarios directory; does not validate or parse.
 */
import { readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { SCENARIOS_DIR } from "./paths";

export interface CatalogEntry {
  /** Id derived from the filename (without .json), e.g. SKH-ED-HLIP-001. */
  scenarioId: string;
  fileName: string;
  /** Convention: a scenario whose id contains ".broken" is a regression fixture. */
  isRegressionFixture: boolean;
}

export async function listScenarios(): Promise<CatalogEntry[]> {
  if (!existsSync(SCENARIOS_DIR)) return [];
  const files = await readdir(SCENARIOS_DIR);
  return files
    .filter((f) => f.endsWith(".json"))
    .map((fileName) => {
      const scenarioId = fileName.replace(/\.json$/, "");
      return {
        scenarioId,
        fileName,
        isRegressionFixture: scenarioId.includes(".broken"),
      };
    })
    .sort((a, b) => a.scenarioId.localeCompare(b.scenarioId));
}
