import type { AdverseEventReportDraft } from './report';

export type ReportImportRow = {
  externalId: string;
  rowNumber: number;
  report: AdverseEventReportDraft;
  submittedAt: string | null;
  warnings: string[];
  errors: string[];
  duplicate: boolean;
};
export type ReportImportPreview = { rows: ReportImportRow[]; filename: string };
export type ReportImportResult = { imported: number; skipped: number; ids: string[] };

/**
 * Columnas opcionales que la exportación de VigiFlow no trae. El investigador
 * puede agregarlas al archivo para completar datos que el reporte tiene en texto
 * libre. Llevan los mismos nombres que los campos del formulario.
 */
export const VIGIFLOW_OPTIONAL_COLUMNS = {
  department: { sheet: 'Reportes', header: 'Departamento del paciente', example: 'Montevideo' },
  accessForm: { sheet: 'Medicamentos', header: 'Forma de acceso', example: 'Farmacia comunitaria, Farmacia institucional, Uso compasivo u Otra' },
  compositionUnit: { sheet: 'Medicamentos', header: 'Unidad de dosis/presentación', example: '% o ml (si se omite, %)' },
  thc: { sheet: 'Medicamentos', header: 'Dosis/presentación (THC)', example: '3' },
  cbd: { sheet: 'Medicamentos', header: 'Dosis/presentación (CBD)', example: '7' },
  other: { sheet: 'Medicamentos', header: 'Dosis/presentación (Otro)', example: '1' },
  dosesPerDay: { sheet: 'Medicamentos', header: 'Posología (veces al día)', example: '2' },
  amountPerDose: { sheet: 'Medicamentos', header: 'Posología (cantidad por cada vez)', example: '5' },
} as const;
