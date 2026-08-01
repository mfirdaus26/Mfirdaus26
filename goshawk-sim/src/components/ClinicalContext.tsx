import type { GoshawkScenario, Vitals } from "@/types";
import { SourceRef } from "./SourceRef";

/**
 * Renders clinical_context exactly as the scenario JSON states it.
 *
 * README rule 8: pathogen parameters, resource counts and notification windows
 * are unvalidated exercise constructs under SME review. Render what the JSON
 * says. Add nothing. Null values render as "—"; the sme_validated flag is shown
 * because it is present in the data.
 */
export function ClinicalContext({ scenario }: { scenario: GoshawkScenario }) {
  const c = scenario.clinical_context;
  const p = c.pathogen_profile;
  const ip = c.index_patient;

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold text-slate-900">
        Clinical context
      </h2>

      {/* Pathway */}
      <div className="mt-4">
        <FieldRow label="Pathway">
          <span>{c.pathway.name}</span>
          <div className="mt-0.5">
            <SourceRef refObj={c.pathway.source_ref} />
          </div>
        </FieldRow>
      </div>

      {/* Pathogen profile */}
      <div className="mt-6">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          Pathogen profile
          {p.sme_validated === false && (
            <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
              unvalidated exercise construct · SME-validated: no
            </span>
          )}
        </h3>
        <dl className="mt-3 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
          <Field label="Designation" value={p.designation} />
          <Field
            label="Transmission mode"
            value={p.transmission_mode.join(", ")}
          />
          <Field
            label="Incubation window"
            value={`${p.incubation_days_min}–${p.incubation_days_max} days`}
          />
          <Field label="R₀ estimate" value={nullable(p.r0_estimate)} />
          <Field
            label="Case fatality"
            value={
              p.case_fatality_pct == null ? "—" : `${p.case_fatality_pct}%`
            }
          />
        </dl>
      </div>

      {/* Index patient */}
      <div className="mt-6">
        <h3 className="text-sm font-semibold text-slate-800">Index patient</h3>
        <dl className="mt-3 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2">
          <Field label="Age band" value={ip.age_band} />
          <Field label="Sex" value={ip.sex} />
          <Field label="Presentation" value={ip.presentation} wide />
          {ip.presenting_complaint && (
            <Field
              label="Presenting complaint"
              value={ip.presenting_complaint}
              wide
            />
          )}
          {ip.comorbidities && ip.comorbidities.length > 0 && (
            <Field
              label="Comorbidities"
              value={ip.comorbidities.join("; ")}
              wide
            />
          )}
        </dl>

        {/* Exposure */}
        <div className="mt-4 rounded-md border border-slate-200 bg-slate-50 p-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Exposure
          </h4>
          <dl className="mt-2 grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-2">
            <Field
              label="Exposure day offset"
              value={`${ip.exposure.exposure_day_offset}`}
            />
            <Field
              label="Symptom onset day offset"
              value={`${ip.exposure.symptom_onset_day_offset}`}
            />
            <Field
              label="Description"
              value={ip.exposure.description}
              wide
            />
            {typeof ip.exposure.disclosed_at_triage === "boolean" && (
              <Field
                label="Disclosed at triage"
                value={ip.exposure.disclosed_at_triage ? "yes" : "no"}
              />
            )}
          </dl>
        </div>

        {/* Vitals at T0 */}
        <div className="mt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Vitals at T0
          </h4>
          <VitalsRow v={ip.vitals_t0} />
        </div>
      </div>
    </section>
  );
}

function VitalsRow({ v }: { v: Vitals }) {
  const cells: Array<[string, string]> = [];
  if (v.temp_c != null) cells.push(["Temp", `${v.temp_c} °C`]);
  if (v.hr_bpm != null) cells.push(["HR", `${v.hr_bpm} bpm`]);
  if (v.rr_bpm != null) cells.push(["RR", `${v.rr_bpm} /min`]);
  if (v.spo2_pct != null) cells.push(["SpO₂", `${v.spo2_pct}%`]);
  if (v.bp_systolic != null && v.bp_diastolic != null)
    cells.push(["BP", `${v.bp_systolic}/${v.bp_diastolic}`]);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {cells.map(([k, val]) => (
        <span
          key={k}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm"
        >
          <span className="text-slate-500">{k} </span>
          <span className="font-medium text-slate-900">{val}</span>
        </span>
      ))}
    </div>
  );
}

function Field({
  label,
  value,
  wide,
}: {
  label: string;
  value: string;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </dt>
      <dd className="mt-0.5 text-sm text-slate-900">{value}</dd>
    </div>
  );
}

function FieldRow({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-0.5 text-sm text-slate-900">{children}</div>
    </div>
  );
}

function nullable(n: number | null | undefined): string {
  return n == null ? "—" : `${n}`;
}
