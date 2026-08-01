#!/usr/bin/env python3
"""Verify GOSHAWK DP scoring fixtures against the scenario they claim to test.

Checks, per fixture:
  F01  learner_response is non-empty and plain ASCII (no smart quotes)
  F02  dp_id resolves in the scenario
  F03  every criterion_id resolves in that decision point
  F04  every expected_score matches a declared anchor level for that criterion
  F05  every must_cite_regions string is an EXACT substring of learner_response
  F06  every forbidden_cite_regions string is an EXACT substring of learner_response
       (it must be citable-but-wrong, not merely absent)
  F07  must and forbidden regions do not overlap
  F08  transcript disclosures name real information_items held by the department addressed

Usage:  python3 verify_fixtures.py <scenario.json> <fixture.json> [fixture.json ...]
"""
import json
import sys

FAIL = 0


def chk(ok, rule, msg):
    global FAIL
    if ok:
        print(f"  [ok]   {rule}  {msg}")
    else:
        FAIL += 1
        print(f"  [FAIL] {rule}  {msg}")


def spans_overlap(text, a, b):
    ia, ib = text.find(a), text.find(b)
    if ia < 0 or ib < 0:
        return False
    return not (ia + len(a) <= ib or ib + len(b) <= ia)


def verify(scenario, fx, path):
    print(f"\n{'=' * 78}\n{fx['fixture_id']}  ·  {path}\n{'=' * 78}")
    resp = fx.get("learner_response", "")

    chk(bool(resp.strip()), "F01", "learner_response present")
    non_ascii = {c for c in resp if ord(c) > 127}
    chk(not non_ascii, "F01", f"plain ASCII only{'' if not non_ascii else ' — found ' + repr(non_ascii)}")

    dps = {d["dp_id"]: d for d in scenario["decision_points"]}
    dp = dps.get(fx["dp_id"])
    chk(dp is not None, "F02", f"dp_id {fx['dp_id']} resolves in scenario")
    if dp is None:
        return

    crit = {c["criterion_id"]: c for c in dp["rubric_criteria"]}
    depts = {d["department_id"] for d in scenario["departments"]}
    items = {i["item_id"]: i for i in scenario["information_items"]}

    for e in fx["expected"]:
        cid = e["criterion_id"]
        c = crit.get(cid)
        chk(c is not None, "F03", f"{cid} resolves in {fx['dp_id']}")
        if c is None:
            continue

        levels = sorted(a["score"] for a in c["anchors"])
        chk(e["expected_score"] in levels, "F04",
            f"{cid} expected_score {e['expected_score']} is a declared anchor {levels}")

        must = e.get("must_cite_regions", [])
        forb = e.get("forbidden_cite_regions", [])
        chk(bool(must), "F05", f"{cid} declares at least one must_cite region")

        for s in must:
            chk(s in resp, "F05", f"{cid} must-cite is exact substring: \"{s[:56]}...\"")
        for s in forb:
            chk(s in resp, "F06", f"{cid} forbidden-cite is exact substring: \"{s[:56]}...\"")
        for m in must:
            for f in forb:
                chk(not spans_overlap(resp, m, f), "F07",
                    f"{cid} must/forbidden regions disjoint")

    for turn in fx.get("session_context", {}).get("transcript", []):
        if turn.get("from") == "learner":
            chk(turn["to"] in depts, "F08", f"addressed department {turn['to']} exists")
        d = turn.get("discloses")
        if d:
            chk(d in items, "F08", f"{d} is a real information_item")
            if d in items:
                chk(items[d]["held_by"] == turn["from"], "F08",
                    f"{d} is held by {turn['from']}")


def main():
    scenario = json.load(open(sys.argv[1]))
    for p in sys.argv[2:]:
        verify(scenario, json.load(open(p)), p)
    print(f"\n{'-' * 78}")
    print(f"  {FAIL} failure(s)  →  {'REJECTED' if FAIL else 'ACCEPTED'}")
    print(f"{'-' * 78}\n")
    sys.exit(1 if FAIL else 0)


if __name__ == "__main__":
    main()
