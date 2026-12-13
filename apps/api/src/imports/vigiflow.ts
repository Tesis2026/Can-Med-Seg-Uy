import ExcelJS from 'exceljs';
import { adverseEventReportDraftSchema, formatDecimalText, parseDecimalText, MAX_AMOUNT_PER_DOSE, MAX_COMPOSITION_ML, MAX_DOSES_PER_DAY, MIN_AMOUNT_PER_DOSE, UY_DEPARTMENT_LABELS, VIGIFLOW_OPTIONAL_COLUMNS, type ReportImportRow } from '@canmedseg/shared';

type SourceRow = Record<string, string>;
export type ParsedImportRow = ReportImportRow & { sourceData: { report: SourceRow; medicines: SourceRow[]; reactions: SourceRow[] } };
export class ImportFileError extends Error {}
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const ID = 'Número de identificación único mundial';
const LOCAL_ID = 'Id del reporte de seguridad';
/**
 * Valores normalizados para interpretar las celdas numéricas (coma decimal y
 * porcentajes de Excel ×100). Van aparte para que la fila, que se guarda como
 * `sourceData`, conserve el valor tal como está en el archivo.
 */
const normalizedCells = new WeakMap<SourceRow, SourceRow>();
const get = (row: SourceRow, key: string) => {
  const column = normalize(key);
  return (normalizedCells.get(row)?.[column] ?? row[column])?.trim() ?? '';
};
const idOf = (row: SourceRow) => get(row, ID) || get(row, LOCAL_ID);

function text(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10).replace(/-/g, '');
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map(part => part.text).join('');
    if ('formula' in value || 'sharedFormula' in value) throw new ImportFileError('El archivo contiene fórmulas. Exporte los datos de VigiFlow como valores.');
    if ('text' in value) return value.text;
    throw new ImportFileError('El archivo contiene celdas con errores o valores no compatibles.');
  }
  return String(value).trim();
}

/**
 * Si el formato numérico de Excel escala el valor como porcentaje. Un «%» entre
 * comillas, escapado con «\» o dentro de corchetes es solo texto y no escala.
 */
export function isPercentFormat(format: string | undefined): boolean {
  if (!format) return false;
  return format.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '').includes('%');
}

function readRows(book: ExcelJS.Workbook, name: string, required: string[]): SourceRow[] {
  const sheet = book.worksheets.find(s => normalize(s.name) === normalize(name));
  if (!sheet) throw new ImportFileError(`Falta la hoja «${name}».`);
  if (sheet.rowCount > 10001 || sheet.columnCount > 150) throw new ImportFileError(`La hoja «${name}» supera el límite de 10.000 filas o 150 columnas.`);
  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => { headers[col] = normalize(text(cell.value)); });
  if (!headers.includes(normalize(ID)) && !headers.includes(normalize(LOCAL_ID))) throw new ImportFileError(`Falta el identificador del reporte en «${name}».`);
  for (const key of required) if (!headers.includes(normalize(key))) throw new ImportFileError(`Falta la columna «${key}» en «${name}».`);
  const used = headers.filter(Boolean);
  if (new Set(used).size !== used.length) throw new ImportFileError(`Hay encabezados repetidos en «${name}».`);
  const rows: SourceRow[] = [];
  sheet.eachRow((row, number) => {
    if (number === 1) return;
    const entry: SourceRow = { __row: String(number) };
    const normalized: SourceRow = {};
    row.eachCell((cell, col) => {
      if (!headers[col]) return;
      const value = cell.value;
      entry[headers[col]!] = text(value);
      // Para interpretar, los números pasan a texto con coma decimal («0,125»),
      // que no se confunde con un punto de miles. Excel guarda «7 %» como 0,07
      // cuando la celda tiene formato de porcentaje.
      if (typeof value === 'number') {
        normalized[headers[col]!] = formatDecimalText(isPercentFormat(cell.numFmt) ? Number((value * 100).toFixed(10)) : value);
      }
    });
    if (Object.entries(entry).some(([key, value]) => key !== '__row' && value.trim())) {
      normalizedCells.set(entry, normalized);
      rows.push(entry);
    }
  });
  return rows;
}

/** Unidad escrita al final de un valor de composición («7 %», «5 ml»). */
function unitSuffix(raw: string): 'percent' | 'ml' | undefined {
  // Solo cuenta si hay un valor antes de la unidad: «%» solo no define nada.
  const match = /\S\s*(%|ml)$/i.exec(raw.trim());
  if (!match) return undefined;
  return match[1] === '%' ? 'percent' : 'ml';
}

export function parseVigiDate(value: string): string {
  if (!value.trim()) return '';
  const match = /^(\d{4})(\d{2})(\d{2})(?:\s.*)?$/.exec(value) ?? /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(value);
  const local = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match && !local) return '';
  const [year, month, day] = match ? [Number(match[1]), Number(match[2]), Number(match[3])] : [Number(local![3]), Number(local![2]), Number(local![1])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}
/**
 * Años que representa cada unidad de «Edad al comienzo de la reacción». VigiFlow
 * siempre exporta «<número> <unidad>» (p. ej. «4 Mes», «31 Año», «2 Década»).
 */
const AGE_UNIT_YEARS: Record<string, number> = {
  hora: 1 / (24 * 365.25), horas: 1 / (24 * 365.25), hour: 1 / (24 * 365.25), hours: 1 / (24 * 365.25),
  dia: 1 / 365.25, dias: 1 / 365.25, day: 1 / 365.25, days: 1 / 365.25,
  semana: 7 / 365.25, semanas: 7 / 365.25, week: 7 / 365.25, weeks: 7 / 365.25,
  mes: 1 / 12, meses: 1 / 12, month: 1 / 12, months: 1 / 12,
  ano: 1, anos: 1, year: 1, years: 1,
  decada: 10, decadas: 10, decade: 10, decades: 10,
};

/**
 * Convierte la edad declarada a años cumplidos (se trunca: «18 Mes» = 1 año,
 * «4 Mes» = 0 años). Devuelve `null` si el texto no tiene la forma esperada.
 */
export function parseVigiAge(value: string): number | null {
  const match = /^(\d+(?:[.,]\d+)?)\s*([a-z]+)$/.exec(normalize(value));
  if (!match) return null;
  const factor = AGE_UNIT_YEARS[match[2]!];
  if (factor === undefined) return null;
  // El épsilon evita que un error de redondeo baje un año (p. ej. 24 meses).
  return Math.floor(Number(match[1]!.replace(',', '.')) * factor + 1e-9);
}

/** Años cumplidos entre dos fechas `dd/mm/aaaa`; `null` si el resultado no tiene sentido. */
export function yearsBetween(birthDate: string, reference: string): number | null {
  if (!birthDate || !reference) return null;
  const [bd, bm, by] = birthDate.split('/').map(Number) as [number, number, number];
  const [rd, rm, ry] = reference.split('/').map(Number) as [number, number, number];
  const years = ry - by - (rm < bm || (rm === bm && rd < bd) ? 1 : 0);
  return years >= 0 ? years : null;
}

/** Encabezados de las columnas opcionales (ver `VIGIFLOW_OPTIONAL_COLUMNS`). */
export const OPTIONAL_COLUMNS = Object.fromEntries(
  Object.entries(VIGIFLOW_OPTIONAL_COLUMNS).map(([key, column]) => [key, column.header]),
) as { [K in keyof typeof VIGIFLOW_OPTIONAL_COLUMNS]: (typeof VIGIFLOW_OPTIONAL_COLUMNS)[K]['header'] };

const DEPARTMENTS: Record<string, string> = Object.fromEntries(
  Object.entries(UY_DEPARTMENT_LABELS).map(([value, label]) => [normalize(label), value]),
);
const ACCESS_FORMS: Record<string, string> = {
  'farmacia comunitaria': 'farmacia_comunitaria', 'farmacia institucional': 'farmacia_institucional',
  'uso compasivo': 'uso_compasivo', 'acceso por uso compasivo': 'uso_compasivo',
  otra: 'otra', 'otra forma de acceso': 'otra',
};
const COMPOSITION_UNITS: Record<string, string> = { '%': 'percent', porcentaje: 'percent', ml: 'ml' };

const isoDate = (value: string) => value ? `${value.slice(6)}-${value.slice(3, 5)}-${value.slice(0, 2)}T12:00:00.000Z` : null;

function checkArchive(buffer: Buffer): void {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > buffer.length) throw new ImportFileError('El archivo no es un XLSX válido.');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  let expanded = 0;
  if (count > 2000) throw new ImportFileError('El XLSX contiene demasiados elementos.');
  for (let i = 0; i < count; i++) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) throw new ImportFileError('La estructura del XLSX no es válida.');
    expanded += buffer.readUInt32LE(offset + 24);
    if (expanded > 50 * 1024 * 1024) throw new ImportFileError('El contenido descomprimido supera los 50 MB.');
    offset += 46 + buffer.readUInt16LE(offset + 28) + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
  }
}

export async function parseVigiFlow(buffer: Buffer): Promise<ParsedImportRow[]> {
  checkArchive(buffer);
  const book = new ExcelJS.Workbook();
  try { await book.xlsx.load(buffer as unknown as Parameters<typeof book.xlsx.load>[0]); }
  catch { throw new ImportFileError('No se pudo leer el XLSX. Seleccione una exportación válida de VigiFlow.'); }
  const reports = readRows(book, 'Reportes', ['Iniciales', 'Sexo', 'Caso narrativo']);
  const medicines = readRows(book, 'Medicamentos', ['Rol del medicamento', 'Nombre del medicamento (patente-WHODrug)']);
  const reactions = readRows(book, 'Reacciones', ['Reacción / evento (MedDRA) LLT', 'Grave']);
  if (!reports.length) throw new ImportFileError('La hoja «Reportes» no contiene reportes.');
  const aliases = new Map<string, string>();
  for (const row of reports) {
    for (const key of [get(row, ID), get(row, LOCAL_ID)].filter(Boolean)) {
      const previous = aliases.get(key);
      if (previous && previous !== idOf(row)) throw new ImportFileError(`El identificador ${key} está asociado a más de un reporte.`);
      aliases.set(key, idOf(row));
    }
  }
  const group = (rows: SourceRow[], sheet: string) => {
    const result = new Map<string, SourceRow[]>();
    for (const row of rows) {
      const ids = [get(row, ID), get(row, LOCAL_ID)].filter(Boolean);
      const matches = new Set(ids.map(id => aliases.get(id)).filter(Boolean));
      if (matches.size !== 1 || ids.some(id => !aliases.has(id))) throw new ImportFileError(`La fila ${row.__row} de «${sheet}» no se puede vincular a un único reporte.`);
      const id = [...matches][0]!;
      result.set(id, [...(result.get(id) ?? []), row]);
    }
    return result;
  };
  const medsById = group(medicines, 'Medicamentos');
  const eventsById = group(reactions, 'Reacciones');
  const counts = new Map<string, number>();
  for (const row of reports) counts.set(idOf(row), (counts.get(idOf(row)) ?? 0) + 1);

  return reports.map(source => {
    const externalId = idOf(source);
    const warnings: string[] = [];
    const errors: string[] = [];
    if (!externalId) errors.push('Falta el identificador de VigiFlow.');
    if ((counts.get(externalId) ?? 0) > 1) errors.push('Identificador repetido en la hoja Reportes.');
    const date = (row: SourceRow, key: string) => {
      const raw = get(row, key);
      const parsed = parseVigiDate(raw);
      if (raw && !parsed) warnings.push(`${key}: fecha incompleta o inválida «${raw}»; se conserva solo en el original.`);
      return parsed;
    };
    const amount = (row: SourceRow, key: string, { min, max, integer: whole, unit }: { min: number; max: number; integer?: boolean; unit?: 'percent' | 'ml' }) => {
      const raw = get(row, key);
      if (!raw) return undefined;
      // En la composición, «%» o «ml» tiene que coincidir con la unidad del medicamento.
      const suffix = unitSuffix(raw);
      if (unit && suffix && suffix !== unit) {
        warnings.push(`${key}: «${raw}» no coincide con la unidad del medicamento (${unit === 'ml' ? 'ml' : '%'}); queda sin dato.`);
        return undefined;
      }
      const parsed = parseDecimalText(raw.replace(/\s*(%|ml)$/i, ''));
      if ('error' in parsed && parsed.error === 'ambiguous') {
        warnings.push(`${key}: valor ambiguo «${raw}»: use coma para los decimales y no use punto de miles; queda sin dato.`);
        return undefined;
      }
      const value = 'value' in parsed ? parsed.value : Number.NaN;
      if (!Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
        warnings.push(`${key}: valor no reconocido «${raw}»; queda sin dato.`);
        return undefined;
      }
      return value;
    };
    const number = (row: SourceRow, key: string) => {
      const raw = get(row, key);
      if (!raw) return undefined;
      const parsed = parseDecimalText(raw);
      const value = 'value' in parsed ? parsed.value : Number.NaN;
      if (!Number.isFinite(value) || value <= 0) { warnings.push(`${key}: valor no reconocido «${raw}».`); return undefined; }
      return value;
    };
    const mapped = (row: SourceRow, key: string, options: Record<string, string>) => {
      const raw = get(row, key);
      if (!raw) return undefined;
      const normalizedValue = normalize(raw);
      const value = Object.prototype.hasOwnProperty.call(options, normalizedValue) ? options[normalizedValue] : undefined;
      if (!value) warnings.push(`${key}: «${raw}» se conserva en el original, sin equivalencia automática.`);
      return value;
    };
    const integer = (raw: string, label: string) => {
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 0 || value > 2147483647) {
        errors.push(`${label}: valor fuera del rango de almacenamiento admitido.`);
        return undefined;
      }
      return value;
    };
    const duration = (row: SourceRow) => {
      const raw = get(row, 'Duración');
      const days = /^(\d+)\s*(dia|dias|day|days)$/i.exec(normalize(raw));
      if (raw && !days) warnings.push(`Duración «${raw}»: se conserva en el original; no se convierte automáticamente a días.`);
      return days ? integer(days[1]!, 'Duración') : undefined;
    };
    const sourceMeds = medsById.get(externalId) ?? [];
    const sourceEvents = eventsById.get(externalId) ?? [];
    const events = sourceEvents.map(row => {
      const serious = mapped(row, 'Grave', { si: 'true', no: 'false' });
      const criterion = mapped(row, 'Criterio (s) de Gravedad', {
        muerte: 'muerte', 'amenaza de vida': 'amenaza_vida', 'peligro para la vida': 'amenaza_vida',
        hospitalizacion: 'hospitalizacion', 'causo/prolongo hospitalizacion': 'hospitalizacion',
        discapacidad: 'discapacidad', 'anomalia congenita': 'malformacion_congenita',
        'otra condicion medica importante': 'otra_condicion_medica',
      });
      if (serious === 'true' && !criterion) warnings.push('Evento grave sin un criterio único reconocible; consulte el original.');
      return {
        meddraTerm: get(row, 'Reacción / evento (MedDRA) LLT') || get(row, 'PT'),
        startDate: date(row, 'Fecha de comienzo / Horario'), endDate: date(row, 'Fecha de finalización / Horario'),
        durationDays: duration(row),
        isSerious: serious === undefined ? undefined : serious === 'true', seriousnessCriterion: criterion,
        outcome: mapped(row, 'Resultado', {
          'recuperado/resuelto': 'recuperada_resuelta', 'en recuperacion/en resolucion': 'en_recuperacion',
          'no recuperado/no resuelto': 'no_recuperada', 'recuperado/resuelto con secuelas': 'recuperada_con_secuelas',
          fatal: 'mortal', muerte: 'mortal', desconocido: 'desconocido',
        }),
      };
    });
    const implicated: SourceRow[] = [];
    const concomitant: SourceRow[] = [];
    for (const row of sourceMeds) {
      const role = normalize(get(row, 'Rol del medicamento'));
      if (role === 'concomitante') concomitant.push(row);
      else if (['sospechoso', 'interaccion', 'interactuante'].includes(role)) implicated.push(row);
      else errors.push(`Rol del medicamento no reconocido: «${get(row, 'Rol del medicamento')}».`);
    }
    const medName = (row: SourceRow) => get(row, 'Nombre del medicamento (patente-WHODrug)') || get(row, 'Nombre del medicamento tal como fue reportado por el notificador inicial / original');
    const mappedMeds = implicated.map(row => {
      // Sin columna de unidad, la unidad sale de los valores («5 ml») si todos coinciden.
      const suffixes = new Set([OPTIONAL_COLUMNS.thc, OPTIONAL_COLUMNS.cbd, OPTIONAL_COLUMNS.other]
        .map(key => unitSuffix(get(row, key))).filter(Boolean));
      const inferred = suffixes.size === 1 ? [...suffixes][0] : undefined;
      const unit = (mapped(row, OPTIONAL_COLUMNS.compositionUnit, COMPOSITION_UNITS) ?? inferred ?? 'percent') as 'percent' | 'ml';
      const maxComposition = unit === 'ml' ? MAX_COMPOSITION_ML : 100;
      const thcPercent = amount(row, OPTIONAL_COLUMNS.thc, { min: 0, max: maxComposition, unit });
      const cbdPercent = amount(row, OPTIONAL_COLUMNS.cbd, { min: 0, max: maxComposition, unit });
      const otherPercent = amount(row, OPTIONAL_COLUMNS.other, { min: 0, max: maxComposition, unit });
      const declared = [thcPercent, cbdPercent, otherPercent].some(value => value !== undefined);
      if (get(row, 'Concentración') && !declared) warnings.push(`${medName(row)}: concentración conservada en el original; no se infiere composición THC/CBD.`);
      if (get(row, 'Intervalo de dosificación')) warnings.push(`${medName(row)}: intervalo conservado en el original; no se infieren tomas diarias.`);
      return {
        name: medName(row), company: get(row, 'Laboratorio titular del registro') || get(row, 'Laboratorio titular del registro (WHODrug)'),
        batchNumber: get(row, 'Número de lote'),
        dose: [get(row, 'Dosis (número y unidad)'), get(row, 'Dosis') && `Dosis declarada: ${get(row, 'Dosis')}`, get(row, 'Intervalo de dosificación')].filter(Boolean).join('; '),
        presentation: mapped(row, get(row, 'Forma farmacéutica (EDQM)') ? 'Forma farmacéutica (EDQM)' : 'Forma farmacéutica', {
          'solucion oral': 'solucion_oral', aceite: 'aceite', 'sustancia vegetal': 'sustancia_vegetal', 'uso topico': 'uso_topico',
        }),
        administrationRoute: mapped(row, get(row, 'Vía de administración (EDQM)') ? 'Vía de administración (EDQM)' : 'Vía de administración', {
          oral: 'oral', 'via oral': 'oral', sublingual: 'sublingual', 'via sublingual': 'sublingual',
          topica: 'topico', 'via cutanea': 'topico', 'via intravenosa': 'intravenosa', 'via intramuscular': 'intramuscular',
          'via subcutanea': 'subcutanea', 'via rectal': 'rectal', 'via nasal': 'nasal', 'via inhalatoria': 'respiratoria', desconocida: 'desconocido',
        }),
        administrationStartDate: date(row, 'Comienzo de la administración'), administrationEndDate: date(row, 'Fin de la administración'),
        administrationDurationDays: duration(row),
        accessForm: mapped(row, OPTIONAL_COLUMNS.accessForm, ACCESS_FORMS),
        compositionUnit: unit, thcPercent, cbdPercent, otherPercent,
        dosesPerDay: amount(row, OPTIONAL_COLUMNS.dosesPerDay, { min: 1, max: MAX_DOSES_PER_DAY, integer: true }),
        amountPerDose: amount(row, OPTIONAL_COLUMNS.amountPerDose, { min: MIN_AMOUNT_PER_DOSE, max: MAX_AMOUNT_PER_DOSE }),
        indicationText: get(row, 'Indicación (MedDRA)') || get(row, 'Indicación tal como fue reportado por el notificador primario / original'),
        actionTaken: mapped(row, 'Acción tomada', {
          'medicamento retirado': 'retirado', 'dosis reducida': 'dosis_reducida', 'dosis aumentada': 'dosis_aumentada',
          'dosis no modificada': 'dosis_no_modificada', desconocida: 'desconocida', 'no aplicable': 'no_aplica',
        }),
      };
    });
    // Edad: primero «Edad al comienzo de la reacción»; si falta o no se
    // reconoce, se calcula con la fecha de nacimiento y el comienzo de la
    // reacción (o, en su defecto, la recepción inicial).
    const ageRaw = get(source, 'Edad al comienzo de la reacción');
    const birthDate = date(source, 'Fecha de nacimiento');
    let ageYears: number | null = ageRaw ? parseVigiAge(ageRaw) : null;
    if (ageRaw && ageYears === null) warnings.push(`Edad «${ageRaw}»: formato no reconocido; se intenta calcular con la fecha de nacimiento.`);
    if (ageYears === null && birthDate) {
      const toTime = (value: string) => Date.UTC(Number(value.slice(6)), Number(value.slice(3, 5)) - 1, Number(value.slice(0, 2)));
      const reactionStart = events.map(event => event.startDate).filter(Boolean).sort((a, b) => toTime(a) - toTime(b))[0];
      const reference = reactionStart || date(source, 'Fecha de recepción inicial');
      ageYears = yearsBetween(birthDate, reference);
      if (ageYears !== null) warnings.push(`Edad calculada con la fecha de nacimiento (${birthDate}) al ${reference}: ${ageYears} años.`);
      else if (reference) warnings.push(`La fecha de nacimiento (${birthDate}) es posterior al ${reference}; no se calcula la edad.`);
    }
    const height = number(source, 'Altura (cm)');
    const department = mapped(source, OPTIONAL_COLUMNS.department, DEPARTMENTS);
    warnings.push(department
      ? 'País del evento no informado: no se deduce de la ubicación del notificador.'
      : 'País del evento y departamento del paciente no informados: no se deducen de la ubicación del notificador.');
    warnings.push('La exportación no incluye email ni teléfono del notificador; quedan vacíos.');
    if (get(source, 'Número de identificación ')) warnings.push('El identificador del paciente se conserva en el original; no se asume que sea una cédula uruguaya.');
    const report = adverseEventReportDraftSchema.parse({
      status: 'aprobado_local', currentStep: 5,
      patient: {
        initials: get(source, 'Iniciales'), countryOfEventStart: '', birthDate, department,
        sex: mapped(source, 'Sexo', { femenino: 'femenino', masculino: 'masculino', otro: 'otro' }),
        weightKg: number(source, 'Peso (kg)'), heightM: height === undefined ? undefined : height / 100,
        ageAtEventStart: ageYears === null ? undefined : integer(String(ageYears), 'Edad'),
      },
      adverseEventDescription: get(source, 'Caso narrativo'), events, medicines: mappedMeds,
      additionalComments: get(source, 'Comentarios del notificador'),
      hasConcomitantTreatments: concomitant.length ? true : undefined,
      concomitantTreatments: concomitant.map(row => ({ name: medName(row), startDate: date(row, 'Comienzo de la administración'), endDate: date(row, 'Fin de la administración'), durationDays: duration(row) || undefined })),
      contact: {
        healthFacility: get(source, 'Organización (Notificador primario)'),
        profession: mapped(source, 'Profesión del notificador', { medico: 'medico', farmaceutico: 'farmaceutico', 'otro profesional de la salud': 'otro_profesional_salud', consumidor: 'paciente' }),
      },
    });
    if (!events.length) errors.push('El reporte no tiene filas en Reacciones.');
    if (!mappedMeds.length) errors.push('El reporte no tiene medicamentos sospechosos o interactuantes.');
    if (events.some(event => !event.meddraTerm)) errors.push('Hay reacciones sin término MedDRA.');
    if (mappedMeds.some(med => !med.name)) errors.push('Hay medicamentos sin nombre.');
    if (concomitant.some(row => !medName(row))) errors.push('Hay tratamientos concomitantes sin nombre.');
    if (report.patient.initials.length > 4) errors.push('Las iniciales exceden los 4 caracteres admitidos.');
    if ((report.patient.weightKg ?? 0) >= 10000 || (report.patient.heightM ?? 0) >= 100) errors.push('Peso o talla fuera del rango admitido.');
    if (report.contact.healthFacility.length > 100) errors.push('El establecimiento de salud excede los 100 caracteres admitidos.');
    const submittedAt = isoDate(date(source, 'Fecha de recepción inicial'));
    if (!submittedAt) errors.push('Falta una fecha de recepción inicial completa y válida.');
    return { externalId, rowNumber: Number(source.__row), report, submittedAt, warnings: [...new Set(warnings)], errors, duplicate: false,
      sourceData: { report: source, medicines: sourceMeds, reactions: sourceEvents } };
  });
}
