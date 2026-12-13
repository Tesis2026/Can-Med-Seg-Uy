import {
  ACCESS_FORM_LABELS,
  UY_DEPARTMENT_LABELS,
  type Medicine,
  type ReportChange,
} from "@canmedseg/shared";

import { formatReportDateTime } from "./ReportDetailView";

import styles from "./CompletarDatosCannabis.module.css";

const FIELD_LABELS: Record<string, string> = {
  accessForm: "Forma de acceso",
  compositionUnit: "Unidad de dosis/presentación",
  thcPercent: "Dosis/presentación (THC)",
  cbdPercent: "Dosis/presentación (CBD)",
  otherPercent: "Dosis/presentación (Otro)",
  dosesPerDay: "Posología (veces al día)",
  amountPerDose: "Posología (cantidad por cada vez)",
};

function fieldLabel(field: string, medicines: Medicine[]): string {
  if (field === "patient.department") return "Departamento del paciente";
  const [, position, name] = field.split(".");
  const index = Number(position);
  const medicine = medicines[index]?.name || `Medicamento ${index + 1}`;
  return `${medicine} · ${FIELD_LABELS[name ?? ""] ?? name}`;
}

function valueLabel(field: string, value: string | number | null): string {
  if (value === null || value === "") return "Sin dato";
  if (field === "patient.department") return UY_DEPARTMENT_LABELS[value as keyof typeof UY_DEPARTMENT_LABELS] ?? String(value);
  if (field.endsWith(".accessForm")) return ACCESS_FORM_LABELS[String(value)] ?? String(value);
  if (field.endsWith(".compositionUnit")) return value === "ml" ? "ml" : "%";
  return String(value).replace(".", ",");
}

/** Cambios hechos a mano sobre un reporte importado: quién, cuándo y qué. */
export function HistorialCambios({ changes, medicines }: { changes: ReportChange[]; medicines: Medicine[] }) {
  if (changes.length === 0) return null;
  return (
    <section className={styles.card} aria-labelledby="historial-cambios">
      <h2 className={styles.title} id="historial-cambios">
        Datos completados a mano
      </h2>
      <p className={styles.intro}>Los datos originales del archivo de VigiFlow se conservan sin cambios.</p>
      <ul className={styles.changes}>
        {changes.map((change, index) => (
          <li key={`${change.changedAt}-${index}`}>
            <p className={styles.changeMeta}>
              {formatReportDateTime(change.changedAt)} · {change.changedBy ?? "Usuario eliminado"}
            </p>
            <ul>
              {change.fields.map((item) => (
                <li key={item.field}>
                  {fieldLabel(item.field, medicines)}: {valueLabel(item.field, item.before)} →{" "}
                  <strong>{valueLabel(item.field, item.after)}</strong>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
