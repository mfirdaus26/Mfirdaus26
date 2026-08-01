# goshawk-core

Scenario specification, validation and clinical review tooling for **Project GOSHAWK** — an
outbreak-readiness rehearsal platform for interdepartmental communications, Crisis Planning &
Operations, Sengkang General Hospital.

This repository holds the **research core**. It is deliberately not a web application. The
learner-facing runtime lives separately in `goshawk-sim` and consumes scenarios that have been
validated here.

---

## What is in here

```
schema/goshawk-scenario.schema.json   The scenario specification (spec 0.1.0)
scenarios/SKH-ED-HLIP-001.json        ED HLIP suspect case — the POC scenario
scenarios/SKH-ED-HLIP-999.broken.json Regression fixture; must always be rejected
tools/validate.py                     Structural + doctrinal validation
tools/render_sme_pack.py              Produces the clinical review pack for SMEs
tools/make_broken.py                  Regenerates the regression fixture
docs/                                 Generated review packs
```

## Quick start

```bash
pip install jsonschema
python3 tools/validate.py scenarios/SKH-ED-HLIP-001.json          # → ACCEPTED
python3 tools/validate.py scenarios/SKH-ED-HLIP-999.broken.json   # → REJECTED, 14 failures
python3 tools/render_sme_pack.py scenarios/SKH-ED-HLIP-001.json -o docs/review.html
```

---

## Design decisions, and why

These are locked. Changing any of them changes what the project is.

**Scenarios are data, not code.** A scenario is a JSON document conforming to the schema. Nothing
about a scenario is hardcoded into the runtime. This is what allows scenarios to be machine-written
later, and it is what makes the same scenario reviewable by a clinician and executable by software.

**Every doctrinal assertion carries a `source_ref`.** Any expected action, rubric criterion or
assessment domain must name the controlled document and clause it derives from. The clause may be
`TBC` during authoring, but the field cannot be absent. This is the mechanism for detecting drift
between a scenario and the live SOP — a named risk on this project, since CPO owns CPO-PP-218 and
NCID owns the BPG.

**Interaction mode is locked to free text.** `interaction_mode` is a schema constant. Multiple
choice measures recognition; the training object here is reasoning under time pressure. Making it
a constant rather than an option means no future contributor can quietly reintroduce a quiz.

**Every score must cite the learner's own words.** `evidence_requirement` is likewise a constant.
A score that cannot point to the span of learner text that justified it is invalid. This is what
makes automated marking auditable rather than a black box, and it is what a trainee needs in order
to accept a mark they disagree with.

**Departments hold information privately and do not volunteer it.** `volunteers_information`
defaults to false. Rule R08 fails any scenario in which no decision point requires information from
two or more departments. Without that constraint the platform trains recall, and the central design
claim — that this is an interdepartmental communications trainer — is not exercised.

**Anchors are behavioural and start at zero.** Minimum three levels, ascending, distinct. Compressed
or adjectival anchor sets are the documented cause of unreliable automated marking and poor
agreement between human markers.

---

## The validation layers

**Structural (R01).** JSON Schema conformance.

**Doctrinal (R02–R16).** Hand-written rules encoding what the schema cannot express:

| Rule | Checks |
|---|---|
| R02 | Scenario time does not run backwards |
| R03 | Exposure-to-onset interval falls inside the declared incubation window |
| R04 | Resource availability never exceeds capacity or falls below zero |
| R05 | Decision points and timeline nodes are wired to each other |
| R06 | Required information items exist; decision-critical items are actually reachable |
| R07 | Information items are held by real departments |
| R08 | At least one decision point requires information from ≥2 departments |
| R09 / R10 | Declared assessment coverage exactly equals what is scored |
| R11 | Escalation targets resolve to real departments or authorities |
| R12 | Rubric anchors are ordered, distinct, and start at zero |
| R13 | Source references are present; unresolved `TBC` clauses are counted |
| R14 | Sign-off state is surfaced |
| R15 | Every decision point has at least one mandatory action |
| R16 | Classification hygiene; verbatim quotes from controlled documents are flagged |

The doctrinal layer is **the seed of Work Area 2**. It is deliberately small and hand-written. The
capstone extends it into the reject-and-regenerate loop that gates machine-authored scenarios.

---

## Scope boundary — read before extending

The following are **not** in this repository and should not be built here without a deliberate
decision. They are the scoped research contribution for the SIT Applied AI placement,
Sep 2026 – Apr 2027.

| Work area | Status | Owner |
|---|---|---|
| WS1 — machine authoring of scenarios into this schema | Not started | Student |
| WS2 — reject-and-regenerate verification loop, extending R02–R16 | Seeded only | Student, capstone focus |
| WS3 — department agents at runtime | Not started | Student (`goshawk-sim`) |
| WS4 — automated scoring and calibration against an SME panel | Not started | Student |
| WS5 — epidemiological state coupling | Stretch | Deferred |

If you are reading this as the incoming student: the schema and the rules here define the target and
the acceptance test. Your generation work writes into this format; your verification work extends
this rule set; your scoring work consumes `rubric_criteria`. Start by running the validator against
both scenarios and reading why the broken one fails.

---

## Open items

These must be resolved before SME sign-off, and several before any deployment.

1. **BPG domain codes are placeholders.** `BPG-D1` through `BPG-D5` are invented. Each must be
   replaced with the actual NCID Exercise Evaluation Checklist v2026-1 domain reference. *Owner:
   CPO. Blocking sign-off.*
2. **29 `source_ref` clauses are `TBC`.** Each expected action and rubric criterion needs its
   governing CPO-PP-218 clause. *Owner: CPO. Blocking sign-off.*
3. **Pathogen profile is unvalidated.** Incubation window and R0 are exercise constructs.
   *Owner: ID (Dr Jade Soh).*
4. **Starting resource numbers are assumed.** Negative-pressure room count, cubicle availability
   and PPE stock need real figures for a plausible shift. *Owner: ED / IPC.*
5. **Notification windows are unspecified.** `external_authorities[].notification_window_min` is
   null throughout. DP-02 scores timeframe awareness but the scenario does not yet state the
   correct timeframe. *Owner: CPO. Blocking DP-02 sign-off.*
6. **`data_classification` is `contains_operational_detail`.** This scenario must not be deployed
   outside the SKH network without CPO/INDIGO clearance. If a publicly reachable demonstrator is
   needed, author a separate generic-pathway scenario classified `synthetic_only`.
   *Owner: CPO / INDIGO. Blocking any external hosting.*
7. **ED clinical lead not named.** DP-01 and DP-03 require emergency medicine sign-off and there is
   no named reviewer. *Owner: CPO. On the critical path.*

---

## Governance

Synthetic content only. No real patient or staff data at any point in this repository.

GOSHAWK is training-only, makes no diagnostic or treatment claim, and sits outside HSA Software as a
Medical Device scope. No learner data is collected by anything in this repository; collection begins
only in `goshawk-pilot`, and only after CIRB quality-improvement determination.

---

*Spec version 0.1.0 · CPO, Sengkang General Hospital*
