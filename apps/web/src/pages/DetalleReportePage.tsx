import { type ReportDetail } from "@canmedseg/shared";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";

import { useSession } from "../features/auth/SessionContext";
import { EditarReporteImportado } from "../features/reporte/EditarReporteImportado";
import { HistorialCambios } from "../features/reporte/HistorialCambios";
import {
  ReportDetailView,
  formatReportDateTime,
  reportPatientTitle,
} from "../features/reporte/ReportDetailView";
import { fetchReport } from "../features/reporte/reportApi";

import styles from "./MisReportes.module.css";

/**
 * Frame «Detalle de reporte enviado» del .pen: vista de solo lectura con los
 * datos tal como se enviaron (RF-6.1). Con `?editar=1`, en un reporte importado
 * propio, la misma vista permite editar la copia de trabajo.
 */
export function DetalleReportePage() {
  const { id = "" } = useParams();
  const location = useLocation();
  const returnTo = (location.state as { returnTo?: unknown } | null)?.returnTo;
  const backPath = typeof returnTo === "string" && (returnTo === "/dashboard" || returnTo.startsWith("/dashboard?"))
    ? returnTo
    : "/historial";
  const backLabel = backPath.startsWith("/dashboard") ? "Volver al dashboard" : "Volver al historial";
  const { session, loading: sessionLoading } = useSession();
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const editing = Boolean(detail?.editable) && searchParams.get("editar") === "1";
  const [saved, setSaved] = useState(false);
  /** Cierra el formulario de edición (se abre desde «Editar» en el historial). */
  const closeEditor = () => setSearchParams({}, { replace: true });

  useEffect(() => {
    if (!session.authenticated || !id) return;
    let cancelled = false;
    void (async () => {
      try {
        const result = await fetchReport(id);
        if (!cancelled) setDetail(result);
      } catch (cause) {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : "No se pudo abrir el reporte.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session.authenticated, id]);

  if (sessionLoading) {
    return <p className={styles.state}>Cargando…</p>;
  }

  if (!session.authenticated) {
    return <Navigate to={`/login?returnTo=${encodeURIComponent(`/historial/${id}`)}`} replace />;
  }

  return (
    <div className={styles.page}>
      <Link className={styles.back} to={backPath}>
        ← {backLabel}
      </Link>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {!detail && !error ? <p className={styles.state}>Cargando reporte…</p> : null}

      {detail ? (
        <>
          <div className={styles.detailHead}>
            <div className={styles.detailTitle}>
              <h1 className={styles.detailPatient}>
                {reportPatientTitle(detail.report.patient)}
              </h1>
              <p className={styles.detailMeta}>
                Enviado el {formatReportDateTime(detail.submittedAt)}
              </p>
            </div>
          </div>
          {saved ? (
            <p className={styles.state} role="status">
              Datos guardados.
            </p>
          ) : null}
          <HistorialCambios changes={detail.changes ?? []} report={detail.report} />
          {editing ? (
            <EditarReporteImportado
              detail={detail}
              onCancel={closeEditor}
              onSaved={(updated) => {
                setDetail(updated);
                closeEditor();
                setSaved(true);
              }}
            />
          ) : (
            <ReportDetailView detail={detail} />
          )}
        </>
      ) : null}
    </div>
  );
}
