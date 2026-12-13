import type { ReportDetail } from "@canmedseg/shared";
import { useMemo, useState, type FormEvent } from "react";

import { fromFormValues, toFormValues, validateFormValues, type FormValues } from "./camposReporte";
import { ReportDetailView } from "./ReportDetailView";
import { updateImportedReport } from "./reportApi";

import styles from "./ReporteImportado.module.css";

type Props = {
  detail: ReportDetail;
  onSaved: (detail: ReportDetail) => void;
  onCancel: () => void;
};

/**
 * Edición de la copia de trabajo de un reporte importado de VigiFlow: la misma
 * pantalla de «Ver», con los campos de la copia editables. Los datos originales
 * del archivo se muestran pero no se tocan.
 */
export function EditarReporteImportado({ detail, onSaved, onCancel }: Props) {
  const initial = useMemo(() => toFormValues(detail.report), [detail.report]);
  const [values, setValues] = useState<FormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dirty = Object.keys(values).some((path) => values[path] !== initial[path]);

  function onChange(path: string, value: string) {
    setValues((current) => ({ ...current, [path]: value }));
    setErrors((current) => {
      if (!current[path]) return current;
      const { [path]: _removed, ...rest } = current;
      return rest;
    });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validateFormValues(detail.report, values);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      setError("Revise los campos marcados.");
      const id = `editar-${first.replaceAll(".", "-")}`;
      (document.getElementById(id) ?? document.getElementById(`${id}-dd`))?.focus();
      return;
    }
    setSaving(true);
    setError("");
    try {
      onSaved(await updateImportedReport(detail.id, fromFormValues(detail.report, values), detail.changes?.length ?? 0));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron guardar los cambios.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)} noValidate>
      <ReportDetailView detail={detail} edit={{ values, errors, onChange }} />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <div className={styles.actions}>
        <p className={styles.actionsNote}>
          {dirty ? "Hay cambios sin guardar." : "Sin cambios."}
        </p>
        <button type="button" className={styles.secondary} onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button type="submit" className={styles.primary} disabled={saving || !dirty}>
          {saving ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>
    </form>
  );
}
