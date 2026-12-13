import {
  adverseEventReportDraftSchema,
  type AdverseEventReportDraft,
  type ReportChange,
} from "@canmedseg/shared";
import type { Pool } from "pg";

import { SUBMITTED_COLUMNS, replaceNestedRows, submittedValues } from "./reportRepository";

/**
 * Edición de la copia de trabajo de un reporte importado de VigiFlow. Las filas
 * originales del archivo quedan en `report_import_details.source_data` y no se
 * tocan. Cada guardado queda registrado en `report_field_changes`.
 */

export class ImportedReportNotFoundError extends Error {
  constructor() {
    super("Reporte no encontrado");
  }
}

export class ImportedReportInputError extends Error {}

/** La copia cambió desde que el usuario la abrió. */
export class ImportedReportConflictError extends Error {
  constructor() {
    super("Este reporte se modificó después de que lo abrió. Recargue la página para ver la versión actual y vuelva a editarlo.");
  }
}

type ChangeValue = string | number | boolean | null;
type FieldChange = { field: string; before: ChangeValue; after: ChangeValue };

/** Campos que no son datos del reporte y no se comparan. */
const IGNORED = new Set(["status", "currentStep", "contact.sendEmailReceipt"]);

/** Aplana el reporte en `ruta → valor` (p. ej. `medicines.0.thcPercent → 7`). */
function flatten(value: unknown, path = "", out = new Map<string, ChangeValue>()): Map<string, ChangeValue> {
  if (Array.isArray(value)) {
    value.forEach((item, index) => flatten(item, `${path}.${index}`, out));
  } else if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) flatten(item, path ? `${path}.${key}` : key, out);
  } else if (!IGNORED.has(path)) {
    const plain = typeof value === "string" || typeof value === "number" || typeof value === "boolean";
    out.set(path, plain && value !== "" ? value : null);
  }
  return out;
}

function diff(before: AdverseEventReportDraft, after: AdverseEventReportDraft): FieldChange[] {
  const previous = flatten(before);
  const next = flatten(after);
  const changes: FieldChange[] = [];
  for (const field of new Set([...previous.keys(), ...next.keys()])) {
    const from = previous.get(field) ?? null;
    const to = next.get(field) ?? null;
    if (from !== to) changes.push({ field, before: from, after: to });
  }
  return changes;
}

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
 * Guarda la copia editada y devuelve los campos que cambiaron. Si nada cambió,
 * no escribe ni registra nada.
 */
export async function updateImportedReport(
  pool: Pool,
  id: string,
  userId: string,
  input: AdverseEventReportDraft,
  /** Cantidad de cambios registrados cuando el usuario abrió la copia. */
  version: number,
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

    // La fila está bloqueada: ningún otro guardado puede registrar cambios entre medio.
    const saved = await client.query<{ total: number }>(
      "SELECT count(*)::int AS total FROM report_field_changes WHERE report_id = $1",
      [id],
    );
    if (saved.rows[0]!.total !== version) throw new ImportedReportConflictError();

    const report = adverseEventReportDraftSchema.parse(row.form_data);
    for (const [list, label] of [
      ["events", "reacciones"],
      ["medicines", "medicamentos"],
      ["concomitantTreatments", "tratamientos concomitantes"],
    ] as const) {
      if (input[list].length !== report[list].length) {
        throw new ImportedReportInputError(
          `El reporte tiene ${report[list].length} ${label} y se recibieron ${input[list].length}.`,
        );
      }
    }

    // Lo que no es un dato editable se conserva del reporte guardado.
    const updated = adverseEventReportDraftSchema.parse({
      ...input,
      status: report.status,
      currentStep: report.currentStep,
      medicines: input.medicines.map((medicine, position) => ({
        ...medicine,
        packageImageName: report.medicines[position]!.packageImageName,
      })),
      contact: { ...input.contact, sendEmailReceipt: report.contact.sendEmailReceipt },
    });

    const changes = diff(report, updated);
    if (changes.length === 0) {
      await client.query("ROLLBACK");
      return [];
    }

    const assignments = SUBMITTED_COLUMNS.map((column, index) => `${column} = $${index + 2}`).join(", ");
    await client.query(
      `UPDATE reports SET ${assignments}, updated_at = now() WHERE id = $1`,
      [id, ...submittedValues(updated)],
    );
    await replaceNestedRows(client, id, updated);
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
