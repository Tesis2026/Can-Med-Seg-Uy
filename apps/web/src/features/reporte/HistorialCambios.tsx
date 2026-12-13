import type { AdverseEventReportDraft, ReportChange } from "@canmedseg/shared";

import { changeFieldLabel, changeValueLabel } from "./camposReporte";
import { formatReportDateTime } from "./ReportDetailView";

import styles from "./ReporteImportado.module.css";

/** Cambios hechos a mano sobre un reporte importado: quién, cuándo y qué. */
export function HistorialCambios({ changes, report }: { changes: ReportChange[]; report: AdverseEventReportDraft }) {
  if (changes.length === 0) return null;
  return (
    <section className={styles.card} aria-labelledby="historial-cambios">
      <h2 className={styles.title} id="historial-cambios">
        Cambios en la copia de trabajo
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
                  {changeFieldLabel(item.field, report)}: {changeValueLabel(item.field, item.before)} →{" "}
                  <strong>{changeValueLabel(item.field, item.after)}</strong>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}
