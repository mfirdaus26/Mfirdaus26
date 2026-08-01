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
| `departmentAgent` | Four persona-constrained department agents. Short outputs. | `claude-haiku-4-5` |
| `scorer` | Structured JSON judgment (disclosure adjudicator, Stage 4 rubric scorer). | `claude-opus-5` |

The two roles take **different request shapes**, not just different model
strings — Claude Opus 5 rejects `temperature`/`top_p`/`top_k` outright (400) and
has no equivalent on Haiku 4.5, so `config.ts` keeps them as distinct types
rather than one shared shape a caller could mix up. The adjudicator runs with
`thinking: {type: "disabled"}` for speed, since it's called before every
department reply.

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
| `npm run test:session` | Session/clock contract tests. |
| `npm run test:comms` | Disclosure-gating contract tests (fake LLM calls — see below). |
| `npm run test:decision` | Decision-point capture/lock/gating contract tests. |
| `npm run test:scorer` | Rubric scorer contract tests (span verification, retry, fail-closed — see below). |
| `npm run test:aar` | AAR aggregation contract tests (domain scores, latency, contacts, missed information). |
| `npm test` | All test suites. |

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

## Session and clock (Stage 1)

[`src/lib/session.ts`](src/lib/session.ts) is the session state machine;
[`src/lib/db.ts`](src/lib/db.ts) is its local SQLite persistence.

- A session is identified only by an anonymous `crypto.randomUUID()` — no
  auth, name, or email (README rule 5).
- `POST /api/session` creates a session against a scenario (refused unless the
  loader returns `ACCEPTED`). `POST /api/session/:id/advance` moves the sim
  clock to the next timeline node; `GET /api/session/:id` re-derives current
  state. `/session/:id` is the learner-facing page.
- The sim clock is the scenario's own timeline: advancing adopts the next
  node's `t_min` as `current_sim_min`. That value gates
  `information_items[].available_from_min` — proven directly by
  `npm run test:session`, which asserts `INFO-004` (`available_from_min: 12`)
  is absent through T+8 and present from T+15.
- Attempting to advance past the `resolution` node fails (409), it does not
  silently no-op.
- State is local SQLite (`better-sqlite3`, WAL mode) — proven to survive a
  full server-process restart, not just a page refresh.
- Decision-node gating (blocking `advance` on a `decision` node until a
  free-text response is submitted) is deliberately deferred to Stage 3, which
  owns response capture; this stage advances through every node type
  unconditionally so the clock/session/persistence primitives could be proven
  end to end first.

## Department agents and comms (Stage 2)

Four pieces, each a separate module:

- [`src/lib/department-agent.ts`](src/lib/department-agent.ts) — the agent.
  Its context is deliberately narrow: only its own `persona`, `role_summary`,
  `constraints`, and `escalation_targets` (resolved to labels, not content —
  it can say *who* to ask, never *what* they hold), plus whatever
  `information_items` have already been adjudicated **disclosed** for this
  session. It never sees another department's items, the rubric, expected
  actions, or the scenario timeline. Replies after a delay sampled from
  `response_latency_sec`.
- [`src/lib/adjudicator.ts`](src/lib/adjudicator.ts) — the disclosure
  adjudicator, a **separate model call** from the agent. Input is the
  learner's message plus one item's plain-language `disclosure_condition` —
  never the item's confidential `content`, so it cannot leak what it never
  saw. Output is `{disclosed, reason}`. Fails closed: if its JSON can't be
  parsed even after one retry, the item is treated as not disclosed.
- [`src/lib/comms.ts`](src/lib/comms.ts) — orchestration. Enforces the order
  that makes the design work: adjudicate this department's *undisclosed*
  items → log every adjudication (disclosed or not, with a timestamp) → only
  then build the agent's context from what's now disclosed → generate the
  reply. That ordering is what lets a just-disclosed item appear in the
  *same* reply, and it's why adjudication is never skipped for an
  already-disclosed item (only genuinely undisclosed ones are re-checked).
- API: `POST /api/session/:id/message`, `GET /api/session/:id/messages`,
  `GET /api/session/:id/disclosures` (the audit trace, also rendered live on
  the session page as the "Disclosure log").

**Proof without a live key.** This environment has no `ANTHROPIC_API_KEY`.
`npm run test:comms` proves the control flow the code is responsible for —
gating, logging, fail-closed parsing, cross-item and cross-department
isolation — using an injected fake `createMessage` (see `CreateMessageFn` in
`src/lib/anthropic.ts`) in place of the real API call. It does **not** prove
real-model judgment quality (whether Claude correctly reads an imprecise
trainee phrasing against a `disclosure_condition`); that needs your own key
and live testing. Set `ANTHROPIC_API_KEY` in `.env.local` to try it for real.

## Decision points (Stage 3)

[`src/lib/decision.ts`](src/lib/decision.ts) is free-text capture under
`time_limit_sec`; [`DecisionPointPanel`](src/components/DecisionPointPanel.tsx)
is the entire interaction surface — a countdown, a `<textarea>`, and a submit
button. **No options are rendered anywhere, ever**, matching the schema
constant `interaction_mode: free_text_rationale`.

- Captured in two steps so the countdown has an authoritative start time:
  `startDecisionPoint` (idempotent — safe on every page load, never resets an
  in-progress or submitted clock) and `submitDecisionResponse`, which **locks**
  the response — a second submission attempt is refused (409), not
  overwritten. `POST /api/session/:id/decision/submit` derives the `dp_id`
  from the session's current node server-side, never from the client, and
  calls `startDecisionPoint` itself rather than assuming the page already did
  — the route works for any client, not only one that rendered the page
  first (this was caught by a live curl-only test that skipped the page).
- If the countdown reaches zero, the client auto-submits the current draft
  (or a fixed "time expired" marker if empty) — running out of time forces a
  submission under pressure rather than silently blocking.
- **`POST /api/session/:id/advance` now refuses to advance past a `decision`
  node until its response is submitted** (409) — the gate flagged as deferred
  in Stage 1 is now live, enforced at the route layer rather than inside
  `advanceSession()` itself, which stays the pure, unconditional state machine
  Stage 1 built and tested.
- Proven by `npm run test:decision`: DP-01 → DP-02 → DP-03 run in sequence,
  each blocking advance until submitted, all three responses (and their
  latency) persisted — and independently confirmed live over HTTP, including
  restarting the server mid-scenario and reading the responses back from
  SQLite directly.

## Scorer (Stage 4)

[`src/lib/scorer.ts`](src/lib/scorer.ts) scores each `rubric_criteria` entry
for a submitted decision point; [`src/lib/scores.ts`](src/lib/scores.ts)
persists the results to the `decision_scores` table.

- One model call per criterion, given the criterion's declared anchors, the
  decision point's prompt, the accumulated comms transcript (from
  `getAllMessages` in `src/lib/comms.ts`, chronological across every
  department), and the learner's own response text. The model must return
  `evidence_spans` **quoted verbatim** from the learner's response, never
  paraphrased.
- **Evidence is verified programmatically, not trusted.** Every returned span
  is checked as an exact substring of the learner's own response text
  (`spansVerify`), and every returned score is checked against the
  criterion's own declared anchor levels (`scoreIsDeclaredAnchor`) — a model
  cannot invent an intermediate score (e.g. `2.5`) that isn't one of the
  rubric's own anchors.
- **Retry once, then fail closed.** If either check fails, the scorer retries
  exactly once with a targeted correction describing what was wrong. If the
  retry also fails, the criterion is recorded as `score: 0` with
  `evidenceSpans: []` and `noEvidence: true` — an unverified span is never
  displayed, matching the schema's `evidence_requirement: cite_learner_span`.
- `POST /api/session/:id/decision/submit` calls the scorer immediately after
  `submitDecisionResponse` locks the response, and persists via
  `persistScores`. **Scoring runs after the response is already safely
  locked in**, so a scoring failure (e.g. no `ANTHROPIC_API_KEY`) is caught
  and reported as `scoringError` on an otherwise-`ok: true, 200` response —
  it never turns into a 500 that would misleadingly look like the submission
  itself failed. Proven live: with no API key set, submitting a response
  against a running server returns `200 {ok:true, decision:{...}, scores:
  null, scoringError:"..."}`, the response is confirmed persisted in SQLite,
  and a second submission attempt is still correctly refused with 409.

**Fixtures.** [`fixtures/dp01-weak.json`](fixtures/dp01-weak.json) and
[`fixtures/dp01-strong.json`](fixtures/dp01-strong.json) are hand-authored,
CPO-owned calibration cases for DP-01 / C-01-01 — a deliberately weak
response (treats the triage screen as authoritative, doesn't re-screen)
expected to score `0`, and a strong response expected to score `3` — each
with the exact substrings (`must_cite_regions`) the score must be
justifiable from. [`fixtures/verify_fixtures.py`](fixtures/verify_fixtures.py)
checks both fixtures are internally consistent with the scenario's own
rubric before they're trusted as test oracles.

**Proof without a live key.** `npm run test:scorer` feeds the fixtures'
own gold `must_cite_regions` back through an injected fake `createMessage`,
proving the verification/retry/fail-closed machinery end to end: the weak
fixture scores `0` on C-01-01 with a verified span, the strong fixture
scores `3` with a verified span, a span that isn't an exact substring is
rejected and fails closed after a failed retry, a bad first attempt that
corrects itself on retry is accepted, and a score outside the declared
anchors is rejected exactly like a bad span. This does **not** prove a real
Claude call would independently arrive at these spans and scores from the
fixtures' `learner_response` text on its own — that's real-model judgment
quality and needs your own live key.

## AAR sheet (Stage 5)

[`src/lib/aar.ts`](src/lib/aar.ts) is pure read-side aggregation — no new
capture, just composition over what Stages 2–4 already persisted
(`decision_scores`, `decision_responses`, `messages`, `disclosures`) into one
view: `GET /api/session/:id/aar` (JSON) and the learner-facing
`/session/:id/aar` page ([`AarSheet`](src/components/AarSheet.tsx)).

- **BPG domain scores.** Every domain from `bpg_coverage` carries the
  `BPG_PLACEHOLDER_QUALIFIER` string
  (*"placeholder — pending NCID v2026-1 mapping"*) — the first stage that
  renders BPG codes at all, per README rule 7. Each domain shows a weighted
  score across the criteria scored so far; **a criterion the scorer hasn't
  reached is rendered `not yet scored`, never silently as `0`** — a
  distinction that matters given Stage 4's `scoringError` graceful-degradation
  path can leave some criteria unscored while others succeed.
- **Per-criterion score with cited span and anchor justification.** Read
  straight from `decision_scores` — the same verified `evidence_spans` and
  `anchor_justification` Stage 4 persisted, never re-derived or re-worded.
- **Decision latency per DP.** From `decision_responses.latency_ms`
  (`submitted_at - started_at`, computed server-side in `src/lib/decision.ts`
  at submission time). A DP never reached shows `not_started`, not a blank
  latency.
- **Departments contacted vs not contacted.** Every department in the
  scenario, cross-referenced against whether the learner ever sent it a
  message (`getAllMessages`) — independent of whether anything was actually
  disclosed there.
- **Decision-critical information never obtained.** `information_items`
  flagged `decision_critical: true` that never appear as `disclosed: true` in
  the disclosure log — rendered with the item's actual content and its
  `disclosure_condition` (what needed to be asked), since revealing what was
  missed and how it could have been obtained is the point of a debrief, not
  a violation of "departments never volunteer" (that constraint governs the
  live simulation, not the after-action review of it).
- **Exportable to a local file.** `GET /api/session/:id/aar/export`
  ([`src/lib/aar-export.ts`](src/lib/aar-export.ts)) renders the same
  `AarView` as Markdown and streams it with
  `Content-Disposition: attachment` — the browser saves it wherever local
  downloads go. Nothing is uploaded or stored anywhere but this server
  (README rule 6). Proven live: full DP-01→DP-02→DP-03→resolution run over
  HTTP, `GET .../aar` returns the five sections above reflecting real
  persisted state, and `GET .../aar/export` returns `200` with a
  `.md` attachment header and matching content.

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

- **Stage 0 — Scaffold and loader.** ✅
- **Stage 1 — Session and clock.** ✅
- **Stage 2 — Department agents and comms.** ✅
- **Stage 3 — Decision points.** ✅
- **Stage 4 — Scorer.** ✅
- **Stage 5 — AAR sheet.** ✅ (this commit)

---

## Repository boundary

`../goshawk-core/` is **read-only**. `goshawk-sim` only reads its schema,
scenarios, and validator. All runtime code lives under `goshawk-sim/`.
