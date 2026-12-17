import {
  MAX_AMOUNT_PER_DOSE,
  MAX_COMPOSITION_ML,
  MAX_DB_INTEGER,
  MAX_DOSES_PER_DAY,
  MIN_AMOUNT_PER_DOSE,
  UY_DEPARTMENTS,
  UY_DEPARTMENT_LABELS,
  contactSchema,
  formatDecimalText,
  parseDecimalText,
  type AdverseEventReportDraft,
} from "@canmedseg/shared";

import { dateValidationError, normalizeDateValue } from "./FormFields";
import {
  ACCESS_FORM_OPTIONS,
  ACTION_TAKEN_OPTIONS,
  CAUSALITY_OPTIONS,
  COMPOSITION_UNIT_OPTIONS,
  EVENT_OUTCOME_OPTIONS,
  INDICATION_OPTIONS,
  PRESENTATION_OPTIONS,
  PROFESSION_OPTIONS,
  REPORTING_AREA_OPTIONS,
  ROUTE_OPTIONS,
  SERIOUSNESS_OPTIONS,
  SEVERITY_GRADE_OPTIONS,
  SEX_OPTIONS,
} from "./options";
import { uyCiError } from "./uyValidation";

/**
 * Campos del detalle de un reporte, en el orden de la pantalla «Ver». La misma
 * lista arma la vista de solo lectura, la edición de la copia de un reporte
 * importado y las etiquetas del historial de cambios.
 */

export type Option = { readonly value: string; readonly label: string };

export type FieldKind = "text" | "textarea" | "number" | "integer" | "date" | "select" | "yesno";

export type FieldDef = {
  key: string;
  label: string;
  kind: FieldKind;
  options?: readonly Option[];
  /** Unidad que se muestra junto al valor («años», «días»). */
  suffix?: string;
  /** La unidad sale de `compositionUnit` del mismo medicamento (% o ml). */
  compositionSuffix?: boolean;
  wide?: boolean;
  /** Se muestra pero no se edita. */
  fixed?: boolean;
  /** Solo aparece al editar; en la vista va como unidad de otros campos. */
  editOnly?: boolean;
  required?: boolean;
  maxLength?: number;
  /** Se valida con la misma regla de correo que usa el servidor. */
  email?: boolean;
  /** Se valida con la misma regla de cédula que usa el formulario de alta. */
  cedula?: boolean;
  /** Para números: debe ser mayor que 0 (si no, alcanza con 0 o más). */
  positive?: boolean;
  /** Para números: tope exclusivo de la columna, comparado con el valor redondeado a 2 decimales. */
  below?: number;
  /** Para números: mínimo y máximo admitidos (inclusive). */
  min?: number;
  max?: number;
};

const DEPARTMENT_OPTIONS: readonly Option[] = UY_DEPARTMENTS.map((value) => ({
  value,
  label: UY_DEPARTMENT_LABELS[value],
}));

export const YES_NO: readonly Option[] = [
  { value: "si", label: "Sí" },
  { value: "no", label: "No" },
];

export const PATIENT_FIELDS: FieldDef[] = [
  { key: "initials", label: "Iniciales", kind: "text", maxLength: 4 },
  { key: "nationalId", label: "Número de cédula", kind: "text", cedula: true },
  { key: "sex", label: "Sexo", kind: "select", options: SEX_OPTIONS },
  { key: "weightKg", label: "Peso (kg)", kind: "number", positive: true, below: 10000 },
  { key: "heightM", label: "Talla (m)", kind: "number", positive: true, below: 100 },
  { key: "birthDate", label: "Fecha de nacimiento", kind: "date" },
  { key: "ageAtEventStart", label: "Edad al comienzo del evento adverso", kind: "integer", suffix: "años", max: MAX_DB_INTEGER },
  { key: "countryOfEventStart", label: "País donde comenzó el evento adverso", kind: "text" },
  { key: "department", label: "Departamento", kind: "select", options: DEPARTMENT_OPTIONS },
];

export const GENERAL_FIELDS: FieldDef[] = [
  { key: "adverseEventDescription", label: "Descripción del evento adverso", kind: "textarea", wide: true },
  { key: "severityGrade", label: "Clasificación de gravedad", kind: "select", options: SEVERITY_GRADE_OPTIONS },
  { key: "causality", label: "Relación causal", kind: "select", options: CAUSALITY_OPTIONS },
];

export const EVENT_FIELDS: FieldDef[] = [
  { key: "meddraTerm", label: "Reacción / síntoma", kind: "text", required: true },
  { key: "startDate", label: "Fecha de inicio", kind: "date" },
  { key: "endDate", label: "Fecha de finalización", kind: "date" },
  { key: "durationDays", label: "Duración del evento adverso", kind: "integer", suffix: "días", max: MAX_DB_INTEGER },
  { key: "outcome", label: "Estado actual del evento adverso", kind: "select", options: EVENT_OUTCOME_OPTIONS },
  { key: "isSerious", label: "¿El evento adverso fue grave?", kind: "yesno" },
  {
    key: "seriousnessCriterion",
    label: "Indicador de gravedad",
    kind: "select",
    options: SERIOUSNESS_OPTIONS,
    wide: true,
  },
];

export const MEDICINE_FIELDS: FieldDef[] = [
  { key: "name", label: "Nombre del medicamento", kind: "text", required: true },
  { key: "company", label: "Compañía productora / distribuidora", kind: "text" },
  { key: "batchNumber", label: "Número de lote", kind: "text" },
  { key: "accessForm", label: "Forma de acceso", kind: "select", options: ACCESS_FORM_OPTIONS },
  { key: "presentation", label: "Tipo de presentación", kind: "select", options: PRESENTATION_OPTIONS },
  { key: "dose", label: "Dosis", kind: "text" },
  {
    key: "compositionUnit",
    label: "Unidad de dosis/presentación",
    kind: "select",
    options: COMPOSITION_UNIT_OPTIONS,
    editOnly: true,
  },
  { key: "thcPercent", label: "Dosis/presentación (THC)", kind: "number", compositionSuffix: true },
  { key: "cbdPercent", label: "Dosis/presentación (CBD)", kind: "number", compositionSuffix: true },
  { key: "otherPercent", label: "Dosis/presentación (Otro)", kind: "number", compositionSuffix: true },
  { key: "dosesPerDay", label: "Posología (veces al día)", kind: "integer", positive: true, max: MAX_DOSES_PER_DAY },
  {
    key: "amountPerDose",
    label: "Posología (cantidad por vez)",
    kind: "number",
    positive: true,
    min: MIN_AMOUNT_PER_DOSE,
    max: MAX_AMOUNT_PER_DOSE,
  },
  { key: "administrationRoute", label: "Vía de administración", kind: "select", options: ROUTE_OPTIONS },
  { key: "administrationStartDate", label: "Inicio de la administración", kind: "date" },
  { key: "administrationEndDate", label: "Fin de la administración", kind: "date" },
  {
    key: "administrationDurationDays",
    label: "Duración de la administración",
    kind: "integer",
    suffix: "días",
    max: MAX_DB_INTEGER,
  },
  { key: "recentProductChange", label: "Cambio reciente de producto", kind: "yesno" },
  { key: "recentProductChangeDetail", label: "Detalle del cambio reciente", kind: "text", maxLength: 100 },
  { key: "indicationText", label: "Indicación", kind: "text" },
  { key: "indicationCategory", label: "Motivo principal de uso", kind: "select", options: INDICATION_OPTIONS },
  { key: "actionTaken", label: "Acción tomada con el medicamento", kind: "select", options: ACTION_TAKEN_OPTIONS },
  { key: "packageImageName", label: "Imagen del envase", kind: "text", fixed: true },
];

export const ADDITIONAL_FIELDS: FieldDef[] = [
  { key: "previousDiseases", label: "Enfermedades previas o actuales", kind: "textarea", wide: true, maxLength: 500 },
  { key: "hasConcomitantTreatments", label: "Tratamientos farmacológicos concomitantes", kind: "yesno" },
];

export const CONCOMITANT_FIELDS: FieldDef[] = [
  { key: "name", label: "Nombre del medicamento", kind: "text", required: true },
  { key: "mgPerDose", label: "Posología (mg por toma)", kind: "number", positive: true, below: 1e8 },
  { key: "dosesPerDay", label: "Posología (tomas por día)", kind: "integer", positive: true, max: MAX_DOSES_PER_DAY },
  { key: "startDate", label: "Fecha de inicio", kind: "date" },
  { key: "endDate", label: "Fecha de fin", kind: "date" },
  { key: "durationDays", label: "Duración del uso", kind: "integer", positive: true, suffix: "días", max: MAX_DB_INTEGER },
];

export const COMMENT_FIELDS: FieldDef[] = [
  { key: "additionalComments", label: "Comentarios adicionales", kind: "textarea", wide: true },
];

export const CONTACT_FIELDS: FieldDef[] = [
  { key: "reportingArea", label: "Área reportante", kind: "select", options: REPORTING_AREA_OPTIONS },
  { key: "reportingAreaOther", label: "Institución especificada", kind: "text", maxLength: 100 },
  { key: "profession", label: "Rol o profesión", kind: "select", options: PROFESSION_OPTIONS },
  { key: "firstName", label: "Nombre(s)", kind: "text", maxLength: 50 },
  { key: "lastName", label: "Apellido/s", kind: "text", maxLength: 50 },
  { key: "healthFacility", label: "Establecimiento de salud", kind: "text", maxLength: 100 },
  { key: "email", label: "Correo electrónico", kind: "text", email: true },
  { key: "phone", label: "Teléfono", kind: "text" },
];

/** Grupos de campos y dónde viven en el reporte. */
type Group = { base: string; fields: FieldDef[]; list?: "events" | "medicines" | "concomitantTreatments" };

const GROUPS: Group[] = [
  { base: "patient", fields: PATIENT_FIELDS },
  { base: "", fields: GENERAL_FIELDS },
  { base: "events", fields: EVENT_FIELDS, list: "events" },
  { base: "medicines", fields: MEDICINE_FIELDS, list: "medicines" },
  { base: "", fields: ADDITIONAL_FIELDS },
  { base: "concomitantTreatments", fields: CONCOMITANT_FIELDS, list: "concomitantTreatments" },
  { base: "", fields: COMMENT_FIELDS },
  { base: "contact", fields: CONTACT_FIELDS },
];

export const join = (...parts: (string | number)[]) => parts.filter((part) => part !== "").join(".");

function getPath(source: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>(
    (value, key) => (value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined),
    source,
  );
}

/** Todos los campos del reporte con su ruta (p. ej. `medicines.0.thcPercent`). */
function fieldsOf(report: AdverseEventReportDraft): { path: string; def: FieldDef }[] {
  return GROUPS.flatMap((group) => {
    const indexes = group.list ? report[group.list].map((_, index) => index) : [null];
    return indexes.flatMap((index) =>
      group.fields.map((def) => ({ path: join(group.base, index ?? "", def.key), def })),
    );
  });
}

export function labelOf(options: readonly Option[] | undefined, value: string): string {
  return options?.find((option) => option.value === value)?.label ?? value;
}

/** Texto de un valor guardado, como se muestra en la vista. */
export function displayValue(def: FieldDef, value: unknown, unit = ""): string {
  if (value === undefined || value === null || value === "") return "";
  if (def.kind === "yesno") return value ? "Sí" : "No";
  if (def.kind === "select") return labelOf(def.options, String(value));
  const suffix = def.compositionSuffix ? unit : def.suffix;
  return suffix ? `${value} ${suffix}` : String(value);
}

/** Unidad de la composición de un medicamento, para mostrar junto a THC/CBD/Otro. */
export const compositionUnit = (unit: string | undefined) => (unit === "ml" ? "ml" : "%");

/* ------------------------------------------------------------------ *
 * Edición: el formulario guarda todo como texto, por ruta.
 * ------------------------------------------------------------------ */

export type FormValues = Record<string, string>;

function toText(def: FieldDef, value: unknown): string {
  if (value === undefined || value === null) return "";
  if (def.kind === "yesno") return value ? "si" : "no";
  if (typeof value === "number") return formatDecimalText(value);
  return String(value);
}

export function toFormValues(report: AdverseEventReportDraft): FormValues {
  return Object.fromEntries(
    fieldsOf(report)
      .filter(({ def }) => !def.fixed)
      .map(({ path, def }) => [path, toText(def, getPath(report, path))]),
  );
}

const parseNumber = (raw: string) => {
  const parsed = parseDecimalText(raw);
  return "value" in parsed ? parsed.value : Number.NaN;
};

function fromText(def: FieldDef, raw: string): unknown {
  const value = raw.trim();
  if (def.kind === "yesno") return value === "" ? undefined : value === "si";
  if (def.kind === "number" || def.kind === "integer") return value === "" ? undefined : parseNumber(value);
  if (def.kind === "select") return value === "" ? undefined : value;
  // «5/3/2020» (sin el blur que completa los ceros) se guarda como «05/03/2020».
  if (def.kind === "date") return normalizeDateValue(value);
  return def.kind === "textarea" ? raw : value;
}

/** Reporte con los valores del formulario aplicados sobre `base`. */
export function fromFormValues(base: AdverseEventReportDraft, values: FormValues): AdverseEventReportDraft {
  const report = structuredClone(base) as unknown as Record<string, unknown>;
  for (const { path, def } of fieldsOf(base)) {
    if (def.fixed || !(path in values)) continue;
    const keys = path.split(".");
    const last = keys.pop()!;
    const parent = keys.reduce<Record<string, unknown>>(
      (node, key) => node[key] as Record<string, unknown>,
      report,
    );
    const value = fromText(def, values[path]!);
    if (value === undefined) delete parent[last];
    else parent[last] = value;
  }
  return report as unknown as AdverseEventReportDraft;
}

/** Errores por ruta; vacío si todo es válido. */
export function validateFormValues(base: AdverseEventReportDraft, values: FormValues): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const { path, def } of fieldsOf(base)) {
    if (def.fixed) continue;
    const raw = (values[path] ?? "").trim();
    if (def.required && !raw) errors[path] = "Campo obligatorio.";
    if (!raw) continue;
    if (def.maxLength && raw.length > def.maxLength) errors[path] = `Máximo ${def.maxLength} caracteres.`;
    if (def.kind === "date") {
      const error = dateValidationError(raw, { required: false });
      if (error) errors[path] = error;
    }
    if (def.cedula) {
      const error = uyCiError(raw, false);
      if (error) errors[path] = error;
    }
    if (def.email && !contactSchema.shape.email.safeParse(raw).success) {
      errors[path] = "Ingrese un correo electrónico válido.";
    }
    if (def.kind === "number" || def.kind === "integer") {
      const parsedRaw = parseDecimalText(raw);
      if ("error" in parsedRaw && parsedRaw.error === "ambiguous") {
        errors[path] = "Valor ambiguo: use coma para los decimales y no use punto de miles.";
        continue;
      }
      const value = parseNumber(raw);
      const unitPath = path.replace(/[^.]+$/, "compositionUnit");
      const max = def.compositionSuffix
        ? values[unitPath] === "ml" ? MAX_COMPOSITION_ML : 100
        : undefined;
      if (!Number.isFinite(value) || value < 0 || (def.positive && value === 0)) {
        errors[path] = def.positive ? "Ingrese un número mayor que 0." : "Ingrese un número válido.";
      } else if (def.kind === "integer" && !Number.isInteger(value)) {
        errors[path] = "Ingrese un número entero.";
      } else if (max !== undefined && value > max) {
        errors[path] = values[unitPath] === "ml"
          ? `Ingrese un volumen entre 0 y ${MAX_COMPOSITION_ML} ml.`
          : "Ingrese un porcentaje entre 0 y 100.";
      } else if (def.min !== undefined && value < def.min) {
        errors[path] = `El valor no puede ser menor que ${String(def.min).replace(".", ",")}.`;
      } else if (def.max !== undefined && value > def.max) {
        errors[path] = `El valor no puede superar ${def.max}.`;
      } else if (def.below !== undefined && Math.round(value * 100) / 100 >= def.below) {
        errors[path] = "Valor fuera del rango admitido.";
      }
    }
  }
  return errors;
}

/* ------------------------------------------------------------------ *
 * Historial de cambios.
 * ------------------------------------------------------------------ */

const ITEM_TITLES = {
  events: "Reacción",
  medicines: "Medicamento",
  concomitantTreatments: "Concomitante",
} as const;

function findField(path: string): { def: FieldDef; item?: { list: Group["list"]; index: number } } | null {
  const parts = path.split(".");
  for (const group of GROUPS) {
    if (group.list) {
      if (parts[0] !== group.list || parts.length !== 3) continue;
      const def = group.fields.find((field) => field.key === parts[2]);
      if (def) return { def, item: { list: group.list, index: Number(parts[1]) } };
    } else {
      const key = group.base ? (parts[0] === group.base ? parts.slice(1).join(".") : null) : path;
      const def = group.fields.find((field) => field.key === key);
      if (def) return { def };
    }
  }
  return null;
}

/** «Medicamento 1 (Aceite X) · Forma de acceso» para la ruta de un cambio. */
export function changeFieldLabel(path: string, report: AdverseEventReportDraft): string {
  const found = findField(path);
  if (!found) return path;
  if (!found.item?.list) return found.def.label;
  const { list, index } = found.item;
  const name = list === "events" ? report.events[index]?.meddraTerm : report[list][index]?.name;
  return `${ITEM_TITLES[list]} ${index + 1}${name ? ` (${name})` : ""} · ${found.def.label}`;
}

export function changeValueLabel(path: string, value: string | number | boolean | null): string {
  if (value === null || value === "") return "Sin dato";
  const def = findField(path)?.def;
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (def?.kind === "select") return labelOf(def.options, String(value));
  return typeof value === "number" ? String(value).replace(".", ",") : value;
}
