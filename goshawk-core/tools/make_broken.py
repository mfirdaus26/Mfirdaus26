#!/usr/bin/env python3
"""
Derives a deliberately defective scenario from the good one, injecting one instance of each
class of defect the doctrinal rules are meant to catch. Regenerate whenever the rules change —
this is the regression fixture for Work Area 2.
"""
import json, copy
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
src = json.loads((ROOT / "scenarios" / "SKH-ED-HLIP-001.json").read_text())
s = copy.deepcopy(src)

s["scenario_id"] = "SKH-ED-HLIP-999"
s["title"] = "REGRESSION FIXTURE — deliberately defective, must be rejected"
s["provenance"]["authoring_mode"] = "generated"
s["provenance"]["generator_model"] = "fixture"

# R02 — timeline runs backwards
s["timeline"][4]["t_min"] = 12

# R03 — onset before exposure window opens (0-day interval)
s["clinical_context"]["index_patient"]["exposure"]["symptom_onset_day_offset"] = -5

# R04 — availability exceeds capacity
s["institution_state"]["resources"][0]["available_at_t0"] = 5

# R05 — decision point orphaned from the timeline
for n in s["timeline"]:
    if n.get("decision_point_ref") == "DP-02":
        n["decision_point_ref"] = None
        n["type"] = "inject"

# R07 — information item held by a department that does not exist
s["information_items"][0]["held_by"] = "radiology"

# R08 — collapse the only cross-department requirement
for dp in s["decision_points"]:
    if dp["dp_id"] == "DP-03":
        dp["required_information"] = ["INFO-002"]

# R09/R10 — coverage claims a domain nothing scores
s["bpg_coverage"].append({
    "domain_id": "BPG-D9",
    "label": "Risk communication",
    "source_ref": {"doc_id": "BPG-2026-1", "clause": "TBC"}
})

# R11 — escalation to a non-existent target
s["decision_points"][0]["expected_actions"][3]["escalation_target"] = "switchboard"

# R12 — anchors unordered, duplicated, and not starting at zero
s["decision_points"][0]["rubric_criteria"][1]["anchors"] = [
    {"score": 3, "descriptor": "Applies precautions and segregates immediately on suspicion.", "example_rationale": None},
    {"score": 1, "descriptor": "Mentions precautions but sequences them after assessment.", "example_rationale": None},
    {"score": 1, "descriptor": "Duplicate score level, differing descriptor text entirely.", "example_rationale": None},
]

# R15 — a decision point with nothing mandatory
for a in s["decision_points"][1]["expected_actions"]:
    a["criticality"] = "desirable"

out = ROOT / "scenarios" / "SKH-ED-HLIP-999.broken.json"
out.write_text(json.dumps(s, indent=2) + "\n")
print(f"wrote {out.relative_to(ROOT)}")
