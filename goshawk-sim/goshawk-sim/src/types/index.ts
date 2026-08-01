/**
 * Friendly aliases over the generated schema types.
 *
 * The generated root type is named after the schema title
 * (GOSHAWKScenarioSpecification). Re-export it here under stable names so the
 * rest of the app depends on this module, not on the generator's naming.
 *
 * Do not hand-edit src/types/scenario.d.ts — it is regenerated from
 * goshawk-core/schema on predev/prebuild.
 */
export type {
  GOSHAWKScenarioSpecification as GoshawkScenario,
  SourceRef,
  Vitals,
  RubricCriterion,
  SmeSignoff,
  BpgDomain,
} from "./scenario";
