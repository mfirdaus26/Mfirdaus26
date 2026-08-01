# goshawk-sim

Learner-facing runtime for **Project GOSHAWK** — an outbreak-readiness rehearsal
platform for interdepartmental communications. Owner: Crisis Planning &
Operations, Sengkang General Hospital.

`goshawk-sim` executes a **validated** GOSHAWK scenario as a live multi-agent
simulation. It consumes scenarios from the read-only research core in
`../goshawk-core`. It never edits the schema, the scenarios, or the validator.

> Training only. No diagnostic or treatment claim. Synthetic content only.
> No learner identity is collected here.

---

## Stack

- Next.js App Router + TypeScript
- Tailwind CSS
- SQLite via `better-sqlite3` (Stage 1+) — local only
- Anthropic API called **only** from server routes (Stage 2+)

TypeScript scenario types are **generated** from
`goshawk-core/schema/goshawk-scenario.schema.json` — never hand-written. They are
regenerated automatically before `dev` and `build`.

## The two model roles

Configured in exactly one place — [`src/lib/config.ts`](src/lib/config.ts):

| Role | Purpose | Default |
|---|---|---|
| `departmentAgent` | Four persona-constrained department agents. Short outputs. | fast model |
| `scorer` | Structured JSON scoring, deterministic (`temperature: 0`). | strong model |

The Anthropic key is read server-side only and is never exposed to the client or
via `NEXT_PUBLIC_*`.

## Quick start

```bash
cp .env.example .env.local     # then set ANTHROPIC_API_KEY (server-side only)
npm install
npm run dev                    # generates types, then starts the dev server
```

Open the catalogue at `/`. Load `SKH-ED-HLIP-001` to see it accepted and
rendered; load `SKH-ED-HLIP-999.broken` to see it refused with its failures.

## Scripts

| Script | What it does |
|---|---|
| `npm run gen:types` | Generate `src/types/scenario.d.ts` from the core schema. |
| `npm run dev` | Regenerate types, start the dev server. |
| `npm run build` | Regenerate types, production build. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run test:loader` | Loader contract tests (shells out to the real validator). |

---

## The scenario loader (core contract)

[`src/lib/scenario-loader.ts`](src/lib/scenario-loader.ts) **shells out** to
`python3 goshawk-core/tools/validate.py <path>` and parses its report. The
doctrinal rules R02–R16 are **not** ported to TypeScript — forking them is the
exact drift risk this project exists to prevent.

- A scenario that does not return `ACCEPTED` **does not load**. Its JSON is not
  even parsed into a scenario object; the caller receives the list of failed
  rules instead.
- `SKH-ED-HLIP-001` → `ACCEPTED`, renders its clinical context and institution
  state.
- `SKH-ED-HLIP-999.broken` → `REJECTED` with **14 failures**, each labelled with
  the rule id that failed. Proven by `npm run test:loader`.

## Rendering fidelity

The runtime renders **what the JSON says, and nothing more**:

- Pathogen parameters, resource counts and notification windows are unvalidated
  exercise constructs under SME review — rendered verbatim, with the
  `sme_validated` flag surfaced as it appears in the data.
- `TBC` clauses and `TBC` institution fields render as the literal string
  `TBC`. Clause text is never invented.
- BPG domain codes (`BPG-D1`…`BPG-D5`) are placeholders; wherever they are
  displayed (from Stage 5) they carry the qualifier
  *"placeholder — pending NCID v2026-1 mapping"*.

## Design constraints honoured (from `goshawk-core/README.md`)

1. **No multiple choice, ever.** `interaction_mode` is `free_text_rationale`.
2. **No score without a cited span.** `evidence_requirement` is
   `cite_learner_span`; every span is verified as an exact substring.
3. **Do not port `validate.py`.** The loader shells out to it.
4. **Departments never volunteer information.** Gated on `disclosure_condition`.
5. **No learner identity.** Session id only — no auth, name, or email.
6. **No external hosting, cloud DB, or telemetry.** Local SQLite; server-side
   keys; Next telemetry disabled.
7. **BPG codes are placeholders** — rendered with a visible qualifier.
8. **No fabricated clinical content** — render the JSON, add nothing.

## Build order

Built one stage at a time, each with its own definition-of-done:

- **Stage 0 — Scaffold and loader.** ✅ (this commit)
- Stage 1 — Session and clock
- Stage 2 — Department agents and comms
- Stage 3 — Decision points
- Stage 4 — Scorer
- Stage 5 — AAR sheet

---

## Repository boundary

`../goshawk-core/` is **read-only**. `goshawk-sim` only reads its schema,
scenarios, and validator. All runtime code lives under `goshawk-sim/`.
