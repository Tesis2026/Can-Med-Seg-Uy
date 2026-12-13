import { Permission, hasPermission, type ReportHistoryItem } from "@canmedseg/shared";
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate } from "react-router-dom";

import { useSession } from "../features/auth/SessionContext";
import { formatReportDateTime } from "../features/reporte/ReportDetailView";
import { deleteOwnReport, listOwnReports } from "../features/reporte/reportApi";

import styles from "./MisReportes.module.css";

function reportTitle(report: Pick<ReportHistoryItem, "patientInitials" | "patientNationalId">) {
  const parts = [report.patientInitials, report.patientNationalId].filter(
    (part) => part.trim().length > 0,
  );
  return parts.length > 0 ? parts.join(" - ") : "Reporte sin datos del paciente";
}

/**
 * Frame «Historial de reportes enviados» del .pen — RF-6.1.
 * Un visitante no tiene historial (RF-6.2): la ruta exige sesión.
 */
export function HistorialPage() {
  const { session, loading: sessionLoading } = useSession();
  const [reports, setReports] = useState<ReportHistoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!session.authenticated) return;
    let cancelled = false;
    void (async () => {
      try {
        const result = await listOwnReports();
        if (!cancelled) setReports(result);
      } catch (cause) {
        if (cancelled) return;
        setError(
          cause instanceof Error ? cause.message : "No se pudo cargar el historial.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session.authenticated]);

  const filtered = useMemo(() => {
    if (!reports) return null;
    const needle = query.trim().toLowerCase();
    if (!needle) return reports;
    return reports.filter((report) =>
      [report.patientInitials, report.patientNationalId, report.adverseEventDescription]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [reports, query]);

  if (sessionLoading) {
    return <p className={styles.state}>Cargando…</p>;
  }

  if (!session.authenticated) {
    return <Navigate to="/login?returnTo=%2Fhistorial" replace />;
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setError(null);
    try {
      await deleteOwnReport(id);
      setReports((previous) => (previous ?? []).filter((report) => report.id !== id));
      setConfirmingId(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo eliminar el reporte.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.titleBlock}>
        <h1 className={styles.title}>Historial de reportes enviados</h1>
        <p className={styles.subtitle}>
          Consulte los reportes que ya fueron enviados al sistema.
        </p>
      </div>

      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}

      {reports !== null && reports.length > 0 ? (
        <div className={styles.searchRow}>
          <input
            className={styles.search}
            type="search"
            value={query}
            aria-label="Buscar en el historial"
            placeholder="Buscar por iniciales, cédula o evento…"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      ) : null}

      {reports === null ? <p className={styles.state}>Cargando historial…</p> : null}

      {reports !== null && reports.length === 0 ? (
        <div className={styles.empty}>
          <p className={styles.emptyText}>
            Todavía no envió ningún reporte. Cuando envíe uno, aparecerá acá.
          </p>
          <Link className={styles.primary} to="/reporte?nuevo=1">
            Nuevo reporte
          </Link>
        </div>
      ) : null}

      {filtered !== null && reports !== null && reports.length > 0 ? (
        <div className={styles.tableCard}>
          <div className={styles.thead}>
            <span className={`${styles.th} ${styles.colMain}`}>Paciente</span>
            <span className={`${styles.th} ${styles.colDate}`}>Enviado</span>
            <span className={`${styles.th} ${styles.historyActions}`}>Acciones</span>
          </div>

          {filtered.length === 0 ? (
            <div className={styles.row}>
              <span className={styles.emptyText}>
                Ningún reporte coincide con la búsqueda.
              </span>
            </div>
          ) : null}

          {filtered.map((report) => (
            <div className={styles.row} key={report.id}>
              <div className={styles.colMain}>
                <span className={styles.patient}>{reportTitle(report)}</span>
                {report.adverseEventDescription ? (
                  <span className={styles.summary}>{report.adverseEventDescription}</span>
                ) : null}
              </div>
              <div className={styles.colDate}>
                <span className={styles.date}>{formatReportDateTime(report.submittedAt)}</span>
              </div>
              <div className={styles.historyActions}>
                <Link className={styles.link} to={`/historial/${report.id}`}>
                  Ver
                </Link>
                {report.editable &&
                hasPermission(session.permissions, Permission.ReportImport) &&
                confirmingId !== report.id ? (
                  <Link
                    className={styles.link}
                    to={`/historial/${report.id}?editar=1`}
                    aria-label={`Editar datos de cannabis del reporte de ${reportTitle(report)}`}
                  >
                    Editar
                  </Link>
                ) : null}
                {confirmingId === report.id ? (
                  <>
                    <span className={styles.confirmText}>¿Eliminar este reporte?</span>
                    <button
                      type="button"
                      className={styles.danger}
                      disabled={deletingId === report.id}
                      onClick={() => void handleDelete(report.id)}
                    >
                      {deletingId === report.id ? "Eliminando…" : "Sí, eliminar"}
                    </button>
                    <button
                      type="button"
                      className={styles.linkButton}
                      disabled={deletingId === report.id}
                      onClick={() => setConfirmingId(null)}
                    >
                      Cancelar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={styles.danger}
                    disabled={deletingId !== null}
                    aria-label={`Eliminar reporte de ${reportTitle(report)}`}
                    onClick={() => setConfirmingId(report.id)}
                  >
                    Eliminar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
