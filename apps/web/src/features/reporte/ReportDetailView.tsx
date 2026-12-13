import { type AdverseEventReportDraft, type ReportDetail } from "@canmedseg/shared";
import type { ReactNode } from "react";

import {
  ADDITIONAL_FIELDS,
  COMMENT_FIELDS,
  CONCOMITANT_FIELDS,
  CONTACT_FIELDS,
  EVENT_FIELDS,
  GENERAL_FIELDS,
  MEDICINE_FIELDS,
  PATIENT_FIELDS,
  YES_NO,
  compositionUnit,
  displayValue,
  join,
  type FieldDef,
  type FormValues,
} from "./camposReporte";
import { DatosOriginalesVigiFlow } from "./DatosOriginalesVigiFlow";
import { DateTriple, SelectInput, TextInput, UnitInput } from "./FormFields";

import fieldStyles from "./FormFields.module.css";
import styles from "../../pages/MisReportes.module.css";

export function formatReportDateTime(value: string): string {
  return new Date(value).toLocaleString("es-UY", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** Edición en el lugar de la copia de trabajo de un reporte importado. */
export type DetailEditState = {
  values: FormValues;
  errors: Record<string, string>;
  onChange: (path: string, value: string) => void;
};

type ReportDetailViewProps = {
  detail: ReportDetail;
  /** Si false, no muestra la nota de solo lectura (p. ej. pantalla de revisión). */
  readonlyNote?: boolean;
  /** Con esto, los campos de la copia se muestran como campos editables. */
  edit?: DetailEditState;
};

/** Contenido del frame «Detalle de reporte enviado» / investigación. */
export function ReportDetailView({ detail, readonlyNote = true, edit }: ReportDetailViewProps) {
  const report = detail.report;

  const fields = (defs: FieldDef[], base: string, item: object, unit = "") => (
    <div className={styles.detailGrid}>
      {defs.map((def) => (
        <DetailField
          key={def.key}
          def={def}
          path={join(base, def.key)}
          value={(item as Record<string, unknown>)[def.key]}
          unit={unit}
          edit={edit}
        />
      ))}
    </div>
  );

  return (
    <>
      {readonlyNote ? (
        <p className={styles.readonlyNote}>
          {edit
            ? "Está editando la copia de trabajo del reporte. Los datos originales de VigiFlow no se modifican y cada cambio queda registrado."
            : detail.editable
              ? "Los datos originales de VigiFlow no se modifican. La copia de trabajo se puede editar desde «Editar» en el historial."
              : "Vista de solo lectura. Los datos notificados no pueden modificarse desde acá."}
        </p>
      ) : null}

      <div className={styles.detailCard}>
        {detail.importDetails ? <DatosOriginalesVigiFlow importDetails={detail.importDetails} /> : null}
        <h2 className={styles.detailSection}>Información general del paciente</h2>
        {fields(PATIENT_FIELDS, "patient", report.patient)}

        <h2 className={styles.detailSection}>Eventos adversos</h2>
        {fields(GENERAL_FIELDS, "", report)}

        {report.events.map((event, index) => (
          <div className={styles.detailSubcard} key={`evento-${index}`}>
            <p className={styles.detailSubtitle}>Reacción / síntoma {index + 1}</p>
            {fields(EVENT_FIELDS, join("events", index), event)}
          </div>
        ))}

        <h2 className={styles.detailSection}>Medicamento implicado</h2>
        {report.medicines.map((medicine, index) => {
          const base = join("medicines", index);
          const unit = compositionUnit(
            edit ? edit.values[join(base, "compositionUnit")] : medicine.compositionUnit,
          );
          return (
            <div className={styles.detailSubcard} key={`medicamento-${index}`}>
              <p className={styles.detailSubtitle}>Medicamento {index + 1}</p>
              {fields(MEDICINE_FIELDS, base, medicine, unit)}
            </div>
          );
        })}

        <h2 className={styles.detailSection}>Información adicional</h2>
        {fields(ADDITIONAL_FIELDS, "", report)}

        <ConcomitantList report={report} render={fields} />

        {fields(COMMENT_FIELDS, "", report)}

        <h2 className={styles.detailSection}>Información de contacto</h2>
        {fields(CONTACT_FIELDS, "contact", report.contact)}
      </div>
    </>
  );
}

type RenderFields = (defs: FieldDef[], base: string, item: object) => ReactNode;

function ConcomitantList({ report, render }: { report: AdverseEventReportDraft; render: RenderFields }) {
  if (report.concomitantTreatments.length === 0) return null;

  return (
    <>
      {report.concomitantTreatments.map((treatment, index) => (
        <div className={styles.detailSubcard} key={`concomitante-${index}`}>
          <p className={styles.detailSubtitle}>Medicamento concomitante {index + 1}</p>
          {render(CONCOMITANT_FIELDS, join("concomitantTreatments", index), treatment)}
        </div>
      ))}
    </>
  );
}

type DetailFieldProps = {
  def: FieldDef;
  path: string;
  value: unknown;
  unit: string;
  edit?: DetailEditState;
};

function DetailField({ def, path, value, unit, edit }: DetailFieldProps): ReactNode {
  const className = `${styles.detailField} ${def.wide ? styles.detailFieldWide : ""}`;

  if (!edit || def.fixed) {
    if (def.editOnly) return null;
    const text = displayValue(def, value, unit);
    if (!text.trim()) return null;
    return (
      <div className={className}>
        <span className={styles.detailLabel}>{def.label}</span>
        <span className={styles.detailValue}>{text}</span>
      </div>
    );
  }

  const id = `editar-${path.replaceAll(".", "-")}`;
  const current = edit.values[path] ?? "";
  const error = edit.errors[path];
  const change = (next: string) => edit.onChange(path, next);
  const suffix = def.compositionSuffix ? unit : def.suffix;
  const isUnit = def.key === "compositionUnit";

  let input: ReactNode;
  if (def.kind === "select" || def.kind === "yesno") {
    const options = def.kind === "yesno" ? YES_NO : def.options ?? [];
    input = (
      <SelectInput
        id={id}
        // La opción vacía del select de unidad representa «%», la unidad por defecto.
        value={isUnit && current === "percent" ? "" : current}
        placeholder={isUnit ? "%" : "Sin dato"}
        hasError={Boolean(error)}
        onChange={(event) => change(isUnit && !event.target.value ? "percent" : event.target.value)}
      >
        {options
          .filter((option) => !(isUnit && option.value === "percent"))
          .map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
      </SelectInput>
    );
  } else if (def.kind === "date") {
    input = <DateTriple idPrefix={id} value={current} hasError={Boolean(error)} onChange={change} />;
  } else if (def.kind === "textarea") {
    input = (
      <textarea
        id={id}
        className={[fieldStyles.textarea, error ? fieldStyles.inputError : ""].filter(Boolean).join(" ")}
        rows={def.key === "adverseEventDescription" ? 6 : 3}
        value={current}
        onChange={(event) => change(event.target.value)}
      />
    );
  } else if (suffix) {
    input = (
      <UnitInput id={id} type="text" unit={suffix} value={current} hasError={Boolean(error)} onChange={change} />
    );
  } else {
    input = (
      <TextInput
        id={id}
        inputMode={def.kind === "text" ? undefined : "decimal"}
        maxLength={def.maxLength}
        value={current}
        hasError={Boolean(error)}
        onChange={(event) => change(event.target.value)}
      />
    );
  }

  return (
    <div className={`${className} ${styles.detailFieldEdit}`}>
      <label className={styles.detailLabel} htmlFor={def.kind === "date" ? `${id}-dd` : id}>
        {def.label}
        {def.required ? <span className={styles.detailRequired}> *</span> : null}
      </label>
      {input}
      {error ? <p className={styles.detailError}>{error}</p> : null}
    </div>
  );
}

export function reportPatientTitle(
  report: Pick<AdverseEventReportDraft["patient"], "initials" | "nationalId">,
): string {
  const parts = [report.initials, report.nationalId].filter(
    (part) => (part ?? "").trim().length > 0,
  );
  return parts.length > 0 ? parts.join(" - ") : "Reporte sin datos del paciente";
}
