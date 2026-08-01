#!/usr/bin/env node
/**
 * Generate TypeScript types from the GOSHAWK scenario JSON Schema.
 *
 * NON-NEGOTIABLE: types are generated from goshawk-core/schema, never hand-written.
 * goshawk-core/ is read-only — this script only reads from it and writes into
 * goshawk-sim/src/types/. Run automatically on predev/prebuild.
 */
import { compileFromFile } from "json-schema-to-typescript";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const simRoot = resolve(here, "..");

// Resolve the read-only core checkout. Env override wins; otherwise it is a
// sibling of goshawk-sim/ (both live inside the repo).
const coreDir =
  process.env.GOSHAWK_CORE_DIR || resolve(simRoot, "..", "goshawk-core");
const schemaPath = join(coreDir, "schema", "goshawk-scenario.schema.json");

if (!existsSync(schemaPath)) {
  console.error(
    `[gen:types] schema not found at ${schemaPath}\n` +
      `Set GOSHAWK_CORE_DIR to the goshawk-core checkout.`
  );
  process.exit(1);
}

const outPath = join(simRoot, "src", "types", "scenario.d.ts");

const banner = [
  "/**",
  " * GENERATED FILE — do not edit by hand.",
  " * Source: goshawk-core/schema/goshawk-scenario.schema.json",
  " * Regenerate with: npm run gen:types",
  " */",
  "",
].join("\n");

const ts = await compileFromFile(schemaPath, {
  bannerComment: banner,
  additionalProperties: false,
  style: { singleQuote: false },
  cwd: dirname(schemaPath),
});

await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, ts, "utf8");
console.log(`[gen:types] wrote ${outPath}`);
