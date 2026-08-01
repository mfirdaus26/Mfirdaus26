#!/usr/bin/env python3
"""
GOSHAWK scenario validator.

Two layers:
  1. Structural  — JSON Schema conformance.
  2. Doctrinal   — hand-written rules encoding constraints the schema cannot express.

The doctrinal layer is the seed of Work Area 2 (automated verification). Rules here are
written by hand and deliberately few. The student's capstone extends this into the
reject-and-regenerate loop that gates machine-authored scenarios.

Exit codes: 0 = pass (warnings allowed), 1 = fail, 2 = usage error.
"""

import json
import sys
from pathlib import Path

try:
    import jsonschema
except ImportError:
    sys.exit("jsonschema not installed:  pip install jsonschema")

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "schema" / "goshawk-scenario.schema.json"

FAIL, WARN, INFO = "FAIL", "WARN", "INFO"


class Findings:
    def __init__(self):
        self.items = []

    def add(self, level, rule, msg):
        self.items.append((level, rule, msg))

    @property
    def failures(self):
        return [i for i in self.items if i[0] == FAIL]

    @property
    def warnings(self):
        return [i for i in self.items if i[0] == WARN]


# ----------------------------------------------------------------------
# Doctrinal / coherence rules
# ----------------------------------------------------------------------

def rule_timeline_monotonic(s, f):
    """R02 — Scenario time must not run backwards."""
    times = [n["t_min"] for n in s["timeline"]]
    if times != sorted(times):
        f.add(FAIL, "R02", f"timeline t_min values are not non-decreasing: {times}")


def rule_incubation_coherence(s, f):
    """R03 — Symptom onset must fall inside the declared incubation window after exposure."""
    p = s["clinical_context"]["pathogen_profile"]
    e = s["clinical_context"]["index_patient"]["exposure"]
    interval = e["symptom_onset_day_offset"] - e["exposure_day_offset"]
    if interval <= 0:
        f.add(FAIL, "R03", f"symptom onset ({e['symptom_onset_day_offset']}) is not after "
                           f"exposure ({e['exposure_day_offset']})")
    elif not (p["incubation_days_min"] <= interval <= p["incubation_days_max"]):
        f.add(FAIL, "R03", f"exposure-to-onset interval of {interval}d falls outside the declared "
                           f"incubation window [{p['incubation_days_min']}, {p['incubation_days_max']}]")


def rule_resource_feasibility(s, f):
    """R04 — Availability cannot exceed capacity, and deltas cannot drive stock out of bounds."""
    res = {r["resource_id"]: r for r in s["institution_state"]["resources"]}
    state = {}
    for rid, r in res.items():
        if r["available_at_t0"] > r["capacity"]:
            f.add(FAIL, "R04", f"{rid}: available_at_t0 ({r['available_at_t0']}) exceeds "
                               f"capacity ({r['capacity']})")
        state[rid] = r["available_at_t0"]

    for node in s["timeline"]:
        for d in node.get("resource_delta", []):
            rid = d["resource_id"]
            if rid not in res:
                f.add(FAIL, "R04", f"{node['node_id']}: resource_delta references unknown resource {rid}")
                continue
            state[rid] += d["delta"]
            if state[rid] < 0:
                f.add(FAIL, "R04", f"{node['node_id']}: {rid} driven below zero ({state[rid]})")
            if state[rid] > res[rid]["capacity"]:
                f.add(FAIL, "R04", f"{node['node_id']}: {rid} exceeds capacity ({state[rid]} > "
                                   f"{res[rid]['capacity']})")


def rule_decision_point_wiring(s, f):
    """R05 — Every decision point appears exactly once in the timeline, and vice versa."""
    dp_ids = {d["dp_id"] for d in s["decision_points"]}
    refs = [n["decision_point_ref"] for n in s["timeline"] if n.get("decision_point_ref")]
    for r in refs:
        if r not in dp_ids:
            f.add(FAIL, "R05", f"timeline references unknown decision point {r}")
    for d in dp_ids:
        if refs.count(d) == 0:
            f.add(FAIL, "R05", f"decision point {d} never appears in the timeline")
        elif refs.count(d) > 1:
            f.add(WARN, "R05", f"decision point {d} appears {refs.count(d)} times in the timeline")
    for n in s["timeline"]:
        if n["type"] == "decision" and not n.get("decision_point_ref"):
            f.add(FAIL, "R05", f"{n['node_id']} is type 'decision' but has no decision_point_ref")


def rule_information_integrity(s, f):
    """R06/R07 — Information items must exist, be held by a real department, and be reachable."""
    dept_ids = {d["department_id"] for d in s["departments"]}
    info = {i["item_id"]: i for i in s["information_items"]}

    for i in s["information_items"]:
        if i["held_by"] not in dept_ids:
            f.add(FAIL, "R07", f"{i['item_id']} held_by unknown department '{i['held_by']}'")

    referenced = set()
    for dp in s["decision_points"]:
        for r in dp["required_information"]:
            referenced.add(r)
            if r not in info:
                f.add(FAIL, "R06", f"{dp['dp_id']} requires unknown information item {r}")

    for iid, i in info.items():
        if i["decision_critical"] and iid not in referenced:
            f.add(FAIL, "R06", f"{iid} is marked decision_critical but is not required by any "
                               f"decision point — it can never affect an outcome")
        if not i["decision_critical"] and iid not in referenced:
            f.add(WARN, "R06", f"{iid} is not referenced by any decision point")


def rule_information_asymmetry(s, f):
    """
    R08 — At least one decision point must be unanswerable without information held by two or more
    different departments. Without this the scenario trains recall, not interdepartmental
    communication, and the platform's central design claim is not exercised.
    """
    info = {i["item_id"]: i for i in s["information_items"]}
    ok = False
    for dp in s["decision_points"]:
        holders = {info[r]["held_by"] for r in dp["required_information"] if r in info}
        if len(holders) >= 2:
            ok = True
            f.add(INFO, "R08", f"{dp['dp_id']} requires information from {len(holders)} departments: "
                               f"{', '.join(sorted(holders))}")
    if not ok:
        f.add(FAIL, "R08", "no decision point requires information from two or more departments — "
                           "information asymmetry is not exercised")

    for d in s["departments"]:
        if d.get("volunteers_information"):
            f.add(WARN, "R08", f"department '{d['department_id']}' volunteers information; "
                               f"this weakens the elicitation requirement")


def rule_bpg_coverage(s, f):
    """R09/R10 — Declared coverage must exactly equal the domains actually scored."""
    declared = {d["domain_id"] for d in s["bpg_coverage"]}
    scored = set()
    for dp in s["decision_points"]:
        for c in dp["rubric_criteria"]:
            scored.add(c["bpg_domain_id"])

    for d in scored - declared:
        f.add(FAIL, "R10", f"rubric criterion scores domain {d} which is not in bpg_coverage")
    for d in declared - scored:
        f.add(FAIL, "R09", f"bpg_coverage declares {d} but no rubric criterion scores it — "
                           f"coverage claim is unsupported")


def rule_escalation_targets(s, f):
    """R11 — Every escalation target must resolve to a real department or external authority."""
    valid = {d["department_id"] for d in s["departments"]}
    valid |= {a["authority_id"] for a in s.get("external_authorities", [])}
    for dp in s["decision_points"]:
        for a in dp["expected_actions"]:
            t = a.get("escalation_target")
            if t and t not in valid:
                f.add(FAIL, "R11", f"{dp['dp_id']}/{a['action_id']} escalates to unknown target '{t}'")
    for d in s["departments"]:
        for t in d.get("escalation_targets", []):
            if t not in valid:
                f.add(FAIL, "R11", f"department '{d['department_id']}' escalates to unknown target '{t}'")


def rule_rubric_quality(s, f):
    """
    R12 — Anchors must be distinct, ordered, and start at zero. Compressed or unordered anchor
    sets are the documented cause of unreliable automated marking and poor human agreement.
    """
    for dp in s["decision_points"]:
        for c in dp["rubric_criteria"]:
            scores = [a["score"] for a in c["anchors"]]
            if len(set(scores)) != len(scores):
                f.add(FAIL, "R12", f"{c['criterion_id']} has duplicate anchor scores {scores}")
            if scores != sorted(scores):
                f.add(FAIL, "R12", f"{c['criterion_id']} anchor scores are not in ascending order {scores}")
            if min(scores) != 0:
                f.add(FAIL, "R12", f"{c['criterion_id']} anchors do not start at 0 (lowest is {min(scores)})")
            if len(scores) < 3:
                f.add(FAIL, "R12", f"{c['criterion_id']} has only {len(scores)} anchors; minimum is 3")
            worked = sum(1 for a in c["anchors"] if a.get("example_rationale"))
            if worked == 0:
                f.add(WARN, "R12", f"{c['criterion_id']} has no worked example at any anchor level; "
                                   f"calibration will be harder")


def rule_mandatory_actions(s, f):
    """R15 — Every decision point must have at least one mandatory expected action."""
    for dp in s["decision_points"]:
        if not any(a["criticality"] == "mandatory" for a in dp["expected_actions"]):
            f.add(FAIL, "R15", f"{dp['dp_id']} has no mandatory expected action — nothing can be failed")


def rule_provenance_completeness(s, f):
    """R13/R16 — Traceability and classification hygiene."""
    tbc = 0

    def walk(o):
        nonlocal tbc
        if isinstance(o, dict):
            if "doc_id" in o and "clause" in o:
                if o["clause"] in ("TBC", "", None):
                    tbc += 1
                if o.get("verbatim_quote"):
                    for d in s["provenance"]["source_documents"]:
                        if d["doc_id"] == o["doc_id"] and d["controlled"]:
                            f.add(WARN, "R16", f"verbatim quote from controlled document "
                                               f"{o['doc_id']} — confirm release position before "
                                               f"circulating this scenario")
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(s)
    if tbc:
        f.add(WARN, "R13", f"{tbc} source_ref clauses are still 'TBC' — every one must resolve to a "
                           f"controlled document clause before SME sign-off")

    cls = s["provenance"]["data_classification"]
    if cls != "synthetic_only":
        f.add(WARN, "R16", f"data_classification is '{cls}' — this scenario must not be deployed "
                           f"outside the SKH network without CPO/INDIGO clearance")


def rule_signoff_state(s, f):
    """R14 — Report sign-off state. Never a failure at draft stage, but always surfaced."""
    for dp in s["decision_points"]:
        st = dp["sme_signoff"]["status"]
        if st != "signed":
            f.add(WARN, "R14", f"{dp['dp_id']} sign-off is '{st}' "
                               f"(requires: {', '.join(dp['sme_signoff']['required_domains'])})")
    if s["sme_review"]["status"] != "approved":
        f.add(WARN, "R14", f"scenario review status is '{s['sme_review']['status']}' — not yet "
                           f"cleared for use with learners")


RULES = [
    rule_timeline_monotonic,
    rule_incubation_coherence,
    rule_resource_feasibility,
    rule_decision_point_wiring,
    rule_information_integrity,
    rule_information_asymmetry,
    rule_bpg_coverage,
    rule_escalation_targets,
    rule_rubric_quality,
    rule_mandatory_actions,
    rule_provenance_completeness,
    rule_signoff_state,
]


# ----------------------------------------------------------------------

def validate(path: Path):
    f = Findings()
    schema = json.loads(SCHEMA_PATH.read_text())
    scenario = json.loads(path.read_text())

    validator = jsonschema.Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(scenario), key=lambda e: list(e.path))
    for e in errors:
        loc = "/".join(str(p) for p in e.path) or "(root)"
        f.add(FAIL, "R01", f"{loc}: {e.message}")

    if not errors:
        for rule in RULES:
            try:
                rule(scenario, f)
            except Exception as exc:  # a rule crashing is itself a finding
                f.add(FAIL, rule.__name__, f"rule raised {type(exc).__name__}: {exc}")
    else:
        f.add(INFO, "R01", "structural errors present; doctrinal rules not run")

    return f, scenario


def report(path, f, scenario):
    print("=" * 78)
    print(f"GOSHAWK scenario validation  ·  {path.name}")
    if scenario:
        print(f"{scenario.get('scenario_id', '?')}  ·  spec {scenario.get('spec_version', '?')}")
    print("=" * 78)

    order = {FAIL: 0, WARN: 1, INFO: 2}
    for level, rule, msg in sorted(f.items, key=lambda i: (order[i[0]], i[1])):
        tag = {FAIL: "FAIL", WARN: "warn", INFO: "info"}[level]
        print(f"  [{tag}] {rule:<6} {msg}")

    if not f.items:
        print("  no findings")

    print("-" * 78)
    verdict = "REJECTED" if f.failures else "ACCEPTED"
    print(f"  {len(f.failures)} failure(s), {len(f.warnings)} warning(s)   →   {verdict}")
    print("=" * 78)
    return 1 if f.failures else 0


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        print("usage: validate.py <scenario.json> [more.json ...]")
        sys.exit(2)

    worst = 0
    for arg in sys.argv[1:]:
        p = Path(arg)
        try:
            f, sc = validate(p)
        except json.JSONDecodeError as e:
            print(f"{p.name}: not valid JSON — {e}")
            worst = 1
            continue
        worst = max(worst, report(p, f, sc))
        print()
    sys.exit(worst)
