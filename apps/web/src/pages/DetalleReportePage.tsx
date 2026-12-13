import { type ReportDetail } from "@canmedseg/shared";
import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";

import { useSession } from "../features/auth/SessionContext";
import { CompletarDatosCannabis } from "../features/reporte/CompletarDatosCannabis";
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
 * datos tal como se enviaron (RF-6.1).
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
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);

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
            {detail.editable && !editing ? (
              <button
                type="button"
                className={styles.primary}
                onClick={() => {
                  setEditing(true);
                  setSaved(false);
                }}
              >
                Completar datos de cannabis
              </button>
            ) : null}
          </div>
          {saved ? (
            <p className={styles.state} role="status">
              Datos guardados.
            </p>
          ) : null}
          {editing ? (
            <CompletarDatosCannabis
              detail={detail}
              onCancel={() => setEditing(false)}
              onSaved={(updated) => {
                setDetail(updated);
                setEditing(false);
                setSaved(true);
              }}
            />
          ) : null}
          <HistorialCambios changes={detail.changes ?? []} medicines={detail.report.medicines} />
          <ReportDetailView detail={detail} />
        </>
      ) : null}
    </div>
  );
}
