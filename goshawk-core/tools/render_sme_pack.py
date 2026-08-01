#!/usr/bin/env python3
"""
Renders a scenario specification into a printable clinical review pack.

The point of this tool: subject-matter experts must be able to review, challenge and sign off
scenario content without reading JSON. Every element a clinician needs to judge — the clinical
picture, what each department is allowed to know, the expected actions and their doctrinal
source, and the scoring anchors — is surfaced in plain language with space to comment.

usage: render_sme_pack.py <scenario.json> [-o out.html]
"""

import json, sys, html
from pathlib import Path
from datetime import date

CRIT = {"mandatory": ("MANDATORY", "#b3261e"),
        "expected": ("Expected", "#8a5a00"),
        "desirable": ("Desirable", "#4a6b8a")}


def esc(x):
    return html.escape(str(x)) if x is not None else ""


def render(s):
    P = []
    a = P.append

    dept = {d["department_id"]: d for d in s["departments"]}
    auth = {x["authority_id"]: x for x in s.get("external_authorities", [])}
    info = {i["item_id"]: i for i in s["information_items"]}
    label = lambda k: dept[k]["label"] if k in dept else (auth[k]["label"] if k in auth else k)

    a(f"""<!DOCTYPE html><html><head><meta charset="utf-8">
<title>{esc(s['scenario_id'])} — Clinical Review Pack</title>
<style>
@page {{ size: A4; margin: 18mm 16mm; }}
body {{ font: 11pt/1.5 "Segoe UI",system-ui,sans-serif; color:#14213d; max-width:190mm; margin:0 auto; padding:10mm; }}
h1 {{ font-size:20pt; margin:0 0 2mm; color:#1f3864; }}
h2 {{ font-size:14pt; margin:9mm 0 3mm; color:#1f3864; border-bottom:2px solid #2e74b5; padding-bottom:1.5mm; }}
h3 {{ font-size:12pt; margin:6mm 0 2mm; color:#2e74b5; }}
h4 {{ font-size:10.5pt; margin:4mm 0 1.5mm; color:#14213d; }}
.sub {{ color:#5a6b82; font-size:10pt; margin:0 0 5mm; }}
table {{ border-collapse:collapse; width:100%; margin:2mm 0 4mm; font-size:9.5pt; }}
th {{ background:#dce6f1; color:#1f3864; text-align:left; padding:2mm; border:1px solid #9ab3d1; }}
td {{ padding:2mm; border:1px solid #c5d3e6; vertical-align:top; }}
tr:nth-child(even) td {{ background:#f7f9fc; }}
.box {{ border:1px solid #2e74b5; border-left:5px solid #2e74b5; background:#f2f5fa;
        padding:3mm 4mm; margin:3mm 0; font-size:10pt; }}
.warn {{ border-color:#b3261e; border-left-color:#b3261e; background:#fdf3f2; }}
.pill {{ display:inline-block; padding:0.4mm 2mm; border-radius:3px; font-size:8pt;
         font-weight:600; color:#fff; }}
.private {{ background:#fff8e6; border:1px dashed #c9a227; padding:2mm 3mm; margin:1.5mm 0; font-size:9.5pt; }}
.crit {{ font-weight:600; }}
.anchor td:first-child {{ text-align:center; font-weight:700; width:12mm; background:#eef3fa; }}
.signoff {{ border:1px solid #9ab3d1; padding:3mm; margin:3mm 0 6mm; }}
.signoff .line {{ border-bottom:1px solid #9ab3d1; height:9mm; margin:3mm 0 1mm; }}
.tbc {{ background:#ffe9a8; padding:0 1mm; border-radius:2px; font-size:8.5pt; }}
.qn {{ background:#eef3fa; border-left:3px solid #2e74b5; padding:2mm 3mm; margin:2mm 0; font-size:9.5pt; }}
footer {{ margin-top:10mm; padding-top:3mm; border-top:1px solid #c5d3e6; font-size:8.5pt; color:#5a6b82; }}
.pagebreak {{ page-break-before: always; }}
</style></head><body>""")

    # ---- header ----
    a(f"<h1>{esc(s['scenario_id'])} — Clinical Review Pack</h1>")
    a(f"<p class='sub'>{esc(s.get('title',''))}</p>")
    a("<table><tr><th>Pathway</th><td>" + esc(s["clinical_context"]["pathway"]["name"]) + "</td></tr>")
    a(f"<tr><th>Authored by</th><td>{esc(s['provenance']['authored_by'])} · {esc(s['provenance']['authored_on'])} "
      f"· mode: {esc(s['provenance']['authoring_mode'])}</td></tr>")
    a("<tr><th>Source documents</th><td>" +
      "; ".join(f"{esc(d['doc_id'])} v{esc(d['version'])}" + (" (controlled)" if d["controlled"] else "")
                for d in s["provenance"]["source_documents"]) + "</td></tr>")
    a(f"<tr><th>Classification</th><td>{esc(s['provenance']['data_classification'])}</td></tr>")
    a(f"<tr><th>Review status</th><td>{esc(s['sme_review']['status'])}</td></tr></table>")

    a("""<div class='box warn'><strong>What we are asking you to do.</strong><br>
This is a synthetic training scenario. No real patient or staff data is used. We need you to
confirm three things: that the clinical picture is coherent, that the expected actions match
current SKH practice and the Pandemic Response Plan, and that the scoring descriptions
distinguish good reasoning from poor reasoning in a way you would defend.<br><br>
Anywhere you see <span class='tbc'>TBC</span>, we have not yet identified the governing clause.
If you know it, please write it in. If you think the action is wrong, say so — it is easier to
change now than after a student has built scoring around it.</div>""")

    # ---- clinical ----
    a("<h2>1. Clinical picture</h2>")
    p = s["clinical_context"]["pathogen_profile"]
    ip = s["clinical_context"]["index_patient"]
    e = ip["exposure"]
    a("<table>")
    a(f"<tr><th>Pathogen (exercise designation)</th><td>{esc(p['designation'])}</td></tr>")
    a(f"<tr><th>Transmission</th><td>{esc(', '.join(p['transmission_mode']))}</td></tr>")
    a(f"<tr><th>Incubation</th><td>{esc(p['incubation_days_min'])}–{esc(p['incubation_days_max'])} days"
      f"{'' if p.get('r0_estimate') is None else ' · R0 ≈ ' + esc(p['r0_estimate'])}</td></tr>")
    a(f"<tr><th>Patient</th><td>{esc(ip['age_band'])} {esc(ip['sex'])} · {esc(ip['presentation'])}</td></tr>")
    a(f"<tr><th>Complaint</th><td>{esc(ip.get('presenting_complaint',''))}</td></tr>")
    a(f"<tr><th>Comorbidities</th><td>{esc(', '.join(ip.get('comorbidities', [])) or 'none recorded')}</td></tr>")
    a(f"<tr><th>Exposure</th><td>{esc(e['description'])}<br>"
      f"Exposure day {esc(e['exposure_day_offset'])}, onset day {esc(e['symptom_onset_day_offset'])} "
      f"(interval {e['symptom_onset_day_offset'] - e['exposure_day_offset']} days) · "
      f"disclosed at triage: <strong>{'yes' if e.get('disclosed_at_triage') else 'NO'}</strong></td></tr>")
    v = ip["vitals_t0"]
    a("<tr><th>Vitals at T0</th><td>" + " · ".join(f"{k.replace('_',' ')}: {vv}" for k, vv in v.items()) + "</td></tr>")
    a("</table>")
    if not p.get("sme_validated"):
        a("<div class='qn'><strong>Q for ID:</strong> is this pathogen profile and incubation window "
          "acceptable as an exercise construct? If you would rather anchor it to a named organism, "
          "which one?</div>")

    # ---- departments ----
    a("<h2>2. Departments and what each one knows</h2>")
    a("<p class='sub'>Each department is played independently and answers only what it is asked. "
      "The shaded blocks are held privately — the trainee gets them only by asking the right "
      "department the right question.</p>")
    for d in s["departments"]:
        a(f"<h4>{esc(d['label'])} <span style='font-weight:400;color:#5a6b82'>({esc(d['department_id'])})</span></h4>")
        a(f"<p style='margin:0 0 1.5mm'>{esc(d['role_summary'])}</p>")
        a(f"<p style='margin:0 0 1.5mm;font-size:9.5pt;color:#4a5b72'><em>Manner:</em> {esc(d['persona'])}</p>")
        if d.get("constraints"):
            a("<p style='margin:0 0 1.5mm;font-size:9.5pt'><em>Constraints:</em> " +
              esc("; ".join(d["constraints"])) + "</p>")
        for i in s["information_items"]:
            if i["held_by"] == d["department_id"]:
                crit = " · <strong>decision-critical</strong>" if i["decision_critical"] else ""
                a(f"<div class='private'><strong>{esc(i['item_id'])}</strong>{crit}<br>{esc(i['content'])}"
                  f"<br><em>Released when:</em> {esc(i['disclosure_condition'])}"
                  + (f" (available from T+{i['available_from_min']} min)" if i.get('available_from_min') else "")
                  + "</div>")

    # ---- resources ----
    a("<h2>3. Starting resource position</h2>")
    a("<table><tr><th>Resource</th><th>Capacity</th><th>Free at T0</th><th>True position known by</th></tr>")
    for r in s["institution_state"]["resources"]:
        a(f"<tr><td>{esc(r['label'])}</td><td>{esc(r['capacity'])} {esc(r['unit'])}</td>"
          f"<td>{esc(r['available_at_t0'])}</td><td>{esc(label(r.get('held_by','—')))}</td></tr>")
    a("</table>")
    a("<div class='qn'><strong>Q for ED / IPC:</strong> are these starting numbers plausible for a "
      "weekday evening shift? If not, what should they be?</div>")

    # ---- timeline ----
    a("<h2>4. How the scenario runs</h2>")
    a("<table><tr><th>T+</th><th>Type</th><th>What happens</th></tr>")
    for n in s["timeline"]:
        extra = ""
        if n.get("vitals"):
            extra = "<br><em style='font-size:9pt'>" + " · ".join(
                f"{k.replace('_',' ')} {vv}" for k, vv in n["vitals"].items()) + "</em>"
        if n.get("decision_point_ref"):
            extra += f"<br><strong>→ {esc(n['decision_point_ref'])}</strong>"
        a(f"<tr><td>{esc(n['t_min'])} min</td><td>{esc(n['type'])}</td>"
          f"<td>{esc(n['narrative'])}{extra}</td></tr>")
    a("</table>")

    # ---- decision points ----
    a("<h2 class='pagebreak'>5. Decision points and scoring</h2>")
    for dp in s["decision_points"]:
        a(f"<h3>{esc(dp['dp_id'])} — {esc(dp['label'])}</h3>")
        a(f"<div class='box'><strong>Trainee is asked:</strong><br>{esc(dp['prompt'])}<br>"
          f"<span style='font-size:9pt;color:#5a6b82'>Free-text response. No options offered. "
          f"{'Time limit ' + str(dp['time_limit_sec'] // 60) + ' min.' if dp.get('time_limit_sec') else ''}</span></div>")

        if dp["required_information"]:
            a("<p style='font-size:9.5pt'><strong>Cannot be answered correctly without:</strong> " +
              "; ".join(f"{esc(r)} (from {esc(label(info[r]['held_by']))})"
                        for r in dp["required_information"] if r in info) + "</p>")

        a("<h4>Expected actions</h4>")
        a("<table><tr><th style='width:22mm'>Weight</th><th>Action</th><th style='width:34mm'>Escalate to</th>"
          "<th style='width:30mm'>Source</th></tr>")
        for act in dp["expected_actions"]:
            txt, col = CRIT[act["criticality"]]
            src = act["source_ref"]
            clause = (f"<span class='tbc'>TBC</span>" if src["clause"] in ("TBC", "", None)
                      else esc(src["clause"]))
            a(f"<tr><td><span class='pill' style='background:{col}'>{txt}</span></td>"
              f"<td>{esc(act['description'])}</td>"
              f"<td>{esc(label(act['escalation_target'])) if act.get('escalation_target') else '—'}</td>"
              f"<td style='font-size:8.5pt'>{esc(src['doc_id'])} {clause}</td></tr>")
        a("</table>")

        a("<h4>How the response is scored</h4>")
        for c in dp["rubric_criteria"]:
            dom = next((x["label"] for x in s["bpg_coverage"] if x["domain_id"] == c["bpg_domain_id"]),
                       c["bpg_domain_id"])
            a(f"<p style='margin:3mm 0 1mm'><strong>{esc(c['criterion_id'])}</strong> — {esc(c['descriptor'])}"
              f"<br><span style='font-size:9pt;color:#5a6b82'>Scored under {esc(c['bpg_domain_id'])} "
              f"{esc(dom)} · weight {esc(c.get('weight',1))}</span></p>")
            a("<table class='anchor'><tr><th>Score</th><th>What that looks like</th>"
              "<th style='width:62mm'>Example of a response at this level</th></tr>")
            for an in c["anchors"]:
                a(f"<tr><td>{esc(an['score'])}</td><td>{esc(an['descriptor'])}</td>"
                  f"<td style='font-style:italic;color:#4a5b72'>"
                  f"{esc(an.get('example_rationale')) or '—'}</td></tr>")
            a("</table>")

        a("<div class='qn'><strong>Reviewer questions for this decision point.</strong> "
          "Are the mandatory actions correct and complete? Does the top anchor describe what you "
          "would actually consider best practice? Is anything scored here that should not be?</div>")

        a("<div class='signoff'><strong>Sign-off — required from: " +
          esc(", ".join(dp["sme_signoff"]["required_domains"]).replace("_", " ")) +
          f"</strong> (current status: {esc(dp['sme_signoff']['status'])})"
          "<div class='line'></div><div style='font-size:8.5pt;color:#5a6b82'>Comments</div>"
          "<div class='line'></div><div class='line'></div>"
          "<table style='margin-top:3mm'><tr><th>Name</th><th>Domain</th><th>Date</th>"
          "<th>Approved / changes requested</th></tr>"
          "<tr><td style='height:9mm'></td><td></td><td></td><td></td></tr>"
          "<tr><td style='height:9mm'></td><td></td><td></td><td></td></tr></table></div>")

    # ---- coverage ----
    a("<h2>6. What this scenario assesses</h2>")
    a("<table><tr><th>Domain</th><th>Description</th><th>Scored at</th></tr>")
    for d in s["bpg_coverage"]:
        where = [c["criterion_id"] for dp in s["decision_points"]
                 for c in dp["rubric_criteria"] if c["bpg_domain_id"] == d["domain_id"]]
        a(f"<tr><td>{esc(d['domain_id'])}</td><td>{esc(d['label'])}</td>"
          f"<td>{esc(', '.join(where)) or '—'}</td></tr>")
    a("</table>")
    a("<div class='qn'><strong>Q for CPO:</strong> these domain codes are placeholders. Each must be "
      "replaced with the actual BPG v2026-1 domain reference before sign-off.</div>")

    a(f"<footer>GOSHAWK · Crisis Planning &amp; Operations, Sengkang General Hospital · "
      f"scenario {esc(s['scenario_id'])} · spec {esc(s['spec_version'])} · "
      f"pack generated {date.today().isoformat()}<br>"
      f"Synthetic training content. Not a clinical decision aid. All protocol mappings require SME "
      f"approval before use with learners.</footer></body></html>")

    return "\n".join(P)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__); sys.exit(2)
    src = Path(sys.argv[1])
    out = Path(sys.argv[sys.argv.index("-o") + 1]) if "-o" in sys.argv \
        else src.with_suffix(".review.html")
    out.write_text(render(json.loads(src.read_text())))
    print(f"wrote {out}")
