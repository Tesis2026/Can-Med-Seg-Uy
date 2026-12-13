import {
  MAX_COMPOSITION_ML,
  UY_DEPARTMENTS,
  UY_DEPARTMENT_LABELS,
  type CompleteImportedReportInput,
  type Medicine,
  type ReportDetail,
} from "@canmedseg/shared";
import { useState, type FormEvent } from "react";

import { Field, SelectInput, TextInput, UnitInput } from "./FormFields";
import { ACCESS_FORM_OPTIONS, COMPOSITION_UNIT_OPTIONS } from "./options";
import { completeImportedReport } from "./reportApi";

import styles from "./CompletarDatosCannabis.module.css";

type MedicineForm = {
  accessForm: string;
  compositionUnit: "percent" | "ml";
  thcPercent: string;
  cbdPercent: string;
  otherPercent: string;
  dosesPerDay: string;
  amountPerDose: string;
};

const text = (value: number | undefined) => (value === undefined ? "" : String(value));

function toForm(medicine: Medicine): MedicineForm {
  return {
    accessForm: medicine.accessForm ?? "",
    compositionUnit: medicine.compositionUnit,
    thcPercent: text(medicine.thcPercent),
    cbdPercent: text(medicine.cbdPercent),
    otherPercent: text(medicine.otherPercent),
    dosesPerDay: text(medicine.dosesPerDay),
    amountPerDose: text(medicine.amountPerDose),
  };
}

const numberOrNull = (raw: string) => (raw.trim() === "" ? null : Number(raw.replace(",", ".")));

/** Errores por campo (`<índice>.<campo>`); vacío si todo es válido. */
function validate(medicines: MedicineForm[]): Record<string, string> {
  const errors: Record<string, string> = {};
  medicines.forEach((medicine, index) => {
    const max = medicine.compositionUnit === "percent" ? 100 : MAX_COMPOSITION_ML;
    for (const field of ["thcPercent", "cbdPercent", "otherPercent"] as const) {
      const value = numberOrNull(medicine[field]);
      if (value !== null && (!Number.isFinite(value) || value < 0 || value > max)) {
        errors[`${index}.${field}`] = medicine.compositionUnit === "percent"
          ? "Ingrese un porcentaje entre 0 y 100."
          : `Ingrese un volumen entre 0 y ${MAX_COMPOSITION_ML} ml.`;
      }
    }
    const doses = numberOrNull(medicine.dosesPerDay);
    if (doses !== null && (!Number.isInteger(doses) || doses < 1)) {
      errors[`${index}.dosesPerDay`] = "Ingrese un número entero mayor que 0.";
    }
    const amount = numberOrNull(medicine.amountPerDose);
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) {
      errors[`${index}.amountPerDose`] = "Ingrese un número mayor que 0.";
    }
  });
  return errors;
}

type Props = {
  detail: ReportDetail;
  onSaved: (detail: ReportDetail) => void;
  onCancel: () => void;
};

/**
 * Completar a mano los datos de cannabis de un reporte importado de VigiFlow.
 * Solo estos campos se editan; el resto viene de la fuente oficial.
 */
export function CompletarDatosCannabis({ detail, onSaved, onCancel }: Props) {
  const { report } = detail;
  const [department, setDepartment] = useState<string>(report.patient.department ?? "");
  const [medicines, setMedicines] = useState<MedicineForm[]>(() => report.medicines.map(toForm));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const update = (index: number, patch: Partial<MedicineForm>) =>
    setMedicines((current) => current.map((medicine, i) => (i === index ? { ...medicine, ...patch } : medicine)));

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate(medicines);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const input: CompleteImportedReportInput = {
      department: department ? (department as CompleteImportedReportInput["department"]) : null,
      medicines: medicines.map((medicine) => ({
        accessForm: medicine.accessForm
          ? (medicine.accessForm as NonNullable<Medicine["accessForm"]>)
          : null,
        compositionUnit: medicine.compositionUnit,
        thcPercent: numberOrNull(medicine.thcPercent),
        cbdPercent: numberOrNull(medicine.cbdPercent),
        otherPercent: numberOrNull(medicine.otherPercent),
        dosesPerDay: numberOrNull(medicine.dosesPerDay),
        amountPerDose: numberOrNull(medicine.amountPerDose),
      })),
    };
    setSaving(true);
    setError("");
    try {
      onSaved(await completeImportedReport(detail.id, input));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron guardar los datos.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.card} onSubmit={(event) => void submit(event)} noValidate>
      <h2 className={styles.title}>Completar datos de cannabis</h2>
      <p className={styles.intro}>
        VigiFlow no exporta estos datos. Si el reporte los menciona en el relato o en la dosis,
        puede completarlos acá. El resto del reporte no se modifica y cada cambio queda registrado.
      </p>

      {report.adverseEventDescription ? (
        <div className={styles.reference}>
          <p className={styles.referenceLabel}>Relato del caso</p>
          <p>{report.adverseEventDescription}</p>
        </div>
      ) : null}

      <Field label="Departamento del paciente" htmlFor="completar-departamento">
        <SelectInput
          id="completar-departamento"
          value={department}
          placeholder="Sin dato"
          onChange={(event) => setDepartment(event.target.value)}
        >
          {UY_DEPARTMENTS.map((value) => (
            <option key={value} value={value}>
              {UY_DEPARTMENT_LABELS[value]}
            </option>
          ))}
        </SelectInput>
      </Field>

      {medicines.map((medicine, index) => {
        const source = report.medicines[index]!;
        const unit = medicine.compositionUnit === "ml" ? "ml" : "%";
        const id = (field: string) => `completar-${index}-${field}`;
        return (
          <fieldset key={index} className={styles.medicine}>
            <legend className={styles.legend}>
              Medicamento {index + 1}: {source.name || "Sin nombre"}
            </legend>
            {source.dose ? <p className={styles.dose}>Dosis informada: {source.dose}</p> : null}
            <div className={styles.grid}>
              <Field label="Forma de acceso" htmlFor={id("access")}>
                <SelectInput
                  id={id("access")}
                  value={medicine.accessForm}
                  placeholder="Sin dato"
                  onChange={(event) => update(index, { accessForm: event.target.value })}
                >
                  {ACCESS_FORM_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              <Field label="Unidad de dosis/presentación" htmlFor={id("unit")}>
                <SelectInput
                  id={id("unit")}
                  // La opción vacía del select representa «%», la unidad por defecto.
                  value={medicine.compositionUnit === "ml" ? "ml" : ""}
                  placeholder="%"
                  onChange={(event) =>
                    update(index, { compositionUnit: event.target.value === "ml" ? "ml" : "percent" })
                  }
                >
                  {COMPOSITION_UNIT_OPTIONS.filter((option) => option.value !== "percent").map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectInput>
              </Field>
              {(
                [
                  ["thcPercent", "Dosis/presentación (THC)"],
                  ["cbdPercent", "Dosis/presentación (CBD)"],
                  ["otherPercent", "Dosis/presentación (Otro)"],
                ] as const
              ).map(([field, label]) => (
                <Field key={field} label={label} htmlFor={id(field)} error={errors[`${index}.${field}`]}>
                  <UnitInput
                    id={id(field)}
                    unit={unit}
                    value={medicine[field]}
                    min={0}
                    max={medicine.compositionUnit === "percent" ? 100 : MAX_COMPOSITION_ML}
                    step="0.1"
                    hasError={Boolean(errors[`${index}.${field}`])}
                    onChange={(value) => update(index, { [field]: value })}
                  />
                </Field>
              ))}
              <Field label="Posología (veces al día)" htmlFor={id("doses")} error={errors[`${index}.dosesPerDay`]}>
                <TextInput
                  id={id("doses")}
                  type="number"
                  min={1}
                  step="1"
                  value={medicine.dosesPerDay}
                  hasError={Boolean(errors[`${index}.dosesPerDay`])}
                  onChange={(event) => update(index, { dosesPerDay: event.target.value })}
                />
              </Field>
              <Field
                label="Posología (cantidad por cada vez)"
                htmlFor={id("amount")}
                error={errors[`${index}.amountPerDose`]}
              >
                <TextInput
                  id={id("amount")}
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={medicine.amountPerDose}
                  hasError={Boolean(errors[`${index}.amountPerDose`])}
                  onChange={(event) => update(index, { amountPerDose: event.target.value })}
                />
              </Field>
            </div>
          </fieldset>
        );
      })}

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button type="submit" className={styles.primary} disabled={saving}>
          {saving ? "Guardando…" : "Guardar datos"}
        </button>
      </div>
    </form>
  );
}
