-- Registro de los datos de cannabis completados a mano en reportes importados
-- de VigiFlow. Cada fila es un guardado: quién lo hizo, cuándo y qué campos
-- cambiaron, con el valor anterior y el nuevo. Los datos originales del archivo
-- siguen intactos en `report_import_details.source_data`.
CREATE TABLE IF NOT EXISTS report_field_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changes jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS report_field_changes_report_idx
  ON report_field_changes (report_id, changed_at DESC);
