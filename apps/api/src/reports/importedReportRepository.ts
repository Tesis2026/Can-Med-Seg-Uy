import {
  COMPLETABLE_MEDICINE_FIELDS,
  adverseEventReportDraftSchema,
  type AdverseEventReportDraft,
  type CompleteImportedReportInput,
  type ReportChange,
} from "@canmedseg/shared";
import type { Pool } from "pg";

/**
 * Completar a mano los datos de cannabis de un reporte importado de VigiFlow.
 * Solo se tocan la forma de acceso, la composición, la posología y el
 * departamento; el resto viene de la fuente oficial y no se edita. Cada guardado
 * queda registrado en `report_field_changes`.
 */

export class ImportedReportNotFoundError extends Error {
  constructor() {
    super("Reporte no encontrado");
  }
}

export class ImportedReportInputError extends Error {}

type ChangeValue = string | number | null;
type FieldChange = { field: string; before: ChangeValue; after: ChangeValue };

const valueOf = (value: unknown): ChangeValue =>
  typeof value === "string" || typeof value === "number" ? value : null;

/** Condición SQL de un reporte importado que el usuario puede completar. */
const EDITABLE_CONDITION = `import_source = 'vigiflow' AND notifier_user_id = $2
  AND status NOT IN ('en_progreso', 'rechazado')`;

export async function isEditableImportedReport(pool: Pool, id: string, userId: string): Promise<boolean> {
  const result = await pool.query(`SELECT 1 FROM reports WHERE id = $1 AND ${EDITABLE_CONDITION}`, [id, userId]);
  return (result.rowCount ?? 0) > 0;
}

export async function listReportChanges(pool: Pool, id: string): Promise<ReportChange[]> {
  const result = await pool.query<{ changed_at: Date; changed_by: string | null; changes: FieldChange[] }>(
    `SELECT c.changed_at, COALESCE(NULLIF(u.display_name, ''), u.email) AS changed_by, c.changes
       FROM report_field_changes c
       LEFT JOIN users u ON u.id = c.changed_by
      WHERE c.report_id = $1
      ORDER BY c.changed_at DESC, c.id`,
    [id],
  );
  return result.rows.map((row) => ({
    changedAt: row.changed_at.toISOString(),
    changedBy: row.changed_by,
    fields: row.changes,
  }));
}

/**
 * Aplica los datos completados y devuelve los campos que cambiaron. Si nada
 * cambió, no escribe ni registra nada.
 */
export async function completeImportedReport(
  pool: Pool,
  id: string,
  userId: string,
  input: CompleteImportedReportInput,
): Promise<FieldChange[]> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query<{ form_data: AdverseEventReportDraft }>(
      `SELECT form_data FROM reports WHERE id = $1 AND ${EDITABLE_CONDITION} FOR UPDATE`,
      [id, userId],
    );
    const row = current.rows[0];
    if (!row) throw new ImportedReportNotFoundError();

    const report = adverseEventReportDraftSchema.parse(row.form_data);
    if (input.medicines.length !== report.medicines.length) {
      throw new ImportedReportInputError(
        `El reporte tiene ${report.medicines.length} medicamentos y se recibieron ${input.medicines.length}.`,
      );
    }

    const changes: FieldChange[] = [];
    const before = report.patient.department ?? null;
    const after = input.department;
    if (before !== after) changes.push({ field: "patient.department", before, after });

    const medicines = report.medicines.map((medicine, position) => {
      const next = input.medicines[position]!;
      const updated = { ...medicine };
      for (const field of COMPLETABLE_MEDICINE_FIELDS) {
        const previous = valueOf(medicine[field]);
        const value = next[field];
        if (previous === value) continue;
        changes.push({ field: `medicines.${position}.${field}`, before: previous, after: value });
        Object.assign(updated, { [field]: value ?? undefined });
      }
      return updated;
    });

    if (changes.length === 0) {
      await client.query("ROLLBACK");
      return [];
    }

    const updatedReport = adverseEventReportDraftSchema.parse({
      ...report,
      patient: { ...report.patient, department: input.department ?? undefined },
      medicines,
    });

    await client.query(
      `UPDATE reports SET form_data = $2, patient_department = $3, updated_at = now() WHERE id = $1`,
      [id, JSON.stringify(updatedReport), updatedReport.patient.department ?? null],
    );
    for (const [position, medicine] of updatedReport.medicines.entries()) {
      await client.query(
        `UPDATE report_medicines
            SET access_form = $3, composition_unit = $4, thc_percent = $5, cbd_percent = $6,
                other_percent = $7, doses_per_day = $8, amount_per_dose = $9
          WHERE report_id = $1 AND position = $2`,
        [
          id, position, medicine.accessForm ?? null, medicine.compositionUnit,
          medicine.thcPercent ?? null, medicine.cbdPercent ?? null, medicine.otherPercent ?? null,
          medicine.dosesPerDay ?? null, medicine.amountPerDose ?? null,
        ],
      );
    }
    await client.query(
      `INSERT INTO report_field_changes (report_id, changed_by, changes) VALUES ($1, $2, $3)`,
      [id, userId, JSON.stringify(changes)],
    );
    await client.query("COMMIT");
    return changes;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
