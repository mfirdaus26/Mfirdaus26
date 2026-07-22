# GOSHAWK — Outbreak-Readiness Rehearsal (v-next prototype)

> **Illustrative proof-of-concept content — not a clinical decision aid.**
> Synthetic training data only. All protocol mappings (CPO-PP-218 · NCID
> Exercise Evaluation Checklist BPG v2026-1 · EPPF KPIs) are placeholder
> scaffolding for demonstration and **require subject-matter-expert approval
> before any operational use.**

A gamified, browser-based rehearsal of the ED suspect-case (HLIP) interdepartmental
communications chain at Sengkang General Hospital — the "ignition point" the IHL
proof-of-concept targets. It rebuilds the earlier, simpler rehearsal with a full
storyboard, scene art, sound, and instrumented scoring so learners stay engaged
across the whole run.

## What's new versus the earlier rehearsal

- **A four-act storyboard** with narrative arc: **Detect → Handoff → Protect → Escalate**,
  each anchored to a CPO-PP-218 clause and a BPG item.
- **Branching decisions with consequence modelling** (7 decision points; requirement is ≥3),
  including two "wrong order / right order" traps drawn from the Sparrowhawk 2025 After-Action
  Review (segregation-before-history; information-access paralysis).
- **A synthetic AI patient avatar** (scripted natural-language dialogue — stubbed, no backend).
- **PPE-decision-in-context** mechanic (choose the ensemble for the threat tier — not a
  donning drill; references Blue Mirror competency as an entry condition).
- **Live telemetry rail** mirroring an MC² situational dashboard: an animated patient
  monitor (canvas ECG + vitals), four readiness signals (Notification, Escalation,
  Isolation, Protocol) shown on the BPG 1–5 maturity scale, and the MOH tier ladder
  (Baseline → Outbreak Mgmt → PHT → PHE).
- **Gamification**: readiness score, streak multiplier, countdown pressure on the two
  escalation decisions, and six earnable badges.
- **A private debrief**: maturity radar, decision-by-decision timeline with consequences and
  BPG/clause mapping, and badges — framed for improvement, never public scoring.
- **Generated sound** (Web Audio: monitor tones, alerts, success cues, act-transition
  risers) with a mute toggle, plus a light/dark theme toggle.

## Running it

It is a **single self-contained file** — no build step, no dependencies, no network.

- Open `goshawk/index.html` directly in any modern browser, **or**
- Serve the folder (GitHub Pages compatible; a root `.nojekyll` is included so the
  file is served raw rather than processed by Jekyll).

## Design notes

- Command-centre visual language (goshawk / raptor motif), tabular-mono telemetry,
  colour-coded tier ladder. Dark-first with a considered light theme.
- Keyboard: `A`/`B`/`C` choose options, `Enter` continues.
- Everything is synthetic; nothing is stored, transmitted, or clinical.
