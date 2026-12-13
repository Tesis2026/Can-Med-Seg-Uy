import type { ReportDetail } from "@canmedseg/shared";

import styles from "./DatosOriginalesVigiFlow.module.css";

type ImportDetails = NonNullable<ReportDetail["importDetails"]>;

const SHEET_LABELS: Record<string, string> = {
  report: "Reportes",
  medicines: "Medicamentos",
  reactions: "Reacciones",
};

/** Los encabezados se guardan normalizados (minúscula, sin tildes): solo se capitaliza. */
const fieldLabel = (field: string) => field.charAt(0).toUpperCase() + field.slice(1);

/**
 * Datos del archivo de VigiFlow tal como llegaron, hoja por hoja. Se muestran
 * solo como referencia: no se editan.
 */
export function DatosOriginalesVigiFlow({ importDetails }: { importDetails: ImportDetails }) {
  const sheets = Object.entries(importDetails.sourceData);
  return (
    <section className={styles.origin} aria-labelledby="origen-reporte">
      <div className={styles.header}>
        <h2 className={styles.title} id="origen-reporte">
          Origen del reporte
        </h2>
        <p className={styles.meta}>
          <span className={styles.badge}>VigiFlow</span>
          <span>{importDetails.externalId}</span>
          <span className={styles.separator} aria-hidden="true">
            ·
          </span>
          <span className={styles.file}>{importDetails.filename}</span>
        </p>
      </div>

      <details className={styles.details}>
        <summary className={styles.summary}>
          <svg className={styles.chevron} width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
          Datos originales de VigiFlow
        </summary>
        <p className={styles.note}>Valores tal como vinieron en el archivo importado.</p>

        {sheets.map(([sheet, data]) => {
          const rows = Array.isArray(data) ? data : [data];
          return (
            <section key={sheet} className={styles.sheet}>
              <h3 className={styles.sheetTitle}>
                {SHEET_LABELS[sheet] ?? sheet}
                {rows.length > 1 ? <span className={styles.count}>{rows.length} filas</span> : null}
              </h3>
              {rows.map((row, index) => {
                const fields = Object.entries(row).filter(([field, value]) => field !== "__row" && value);
                return (
                  <table key={index} className={styles.table}>
                    {rows.length > 1 ? (
                      <caption className={styles.caption}>
                        Fila {row.__row ?? index + 1} del archivo
                      </caption>
                    ) : null}
                    <tbody>
                      {fields.map(([field, value]) => (
                        <tr key={field}>
                          <th scope="row">{fieldLabel(field)}</th>
                          <td>{value}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                );
              })}
            </section>
          );
        })}
      </details>
    </section>
  );
}
