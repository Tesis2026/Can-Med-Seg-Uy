import assert from 'node:assert/strict';
import { test } from 'node:test';
import ExcelJS from 'exceljs';
import { isPercentFormat, parseVigiAge, parseVigiDate, parseVigiFlow, yearsBetween } from './vigiflow';

export function fixture(id = 'TEST-001') {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('Reportes').addRows([
    ['Número de identificación único mundial', 'Id del reporte de seguridad', 'Iniciales', 'Sexo', 'Caso narrativo', 'Fecha de nacimiento', 'Fecha de recepción inicial', 'Edad al comienzo de la reacción', 'Altura (cm)', 'Estado o provincia', 'País del notificador'],
    [id, id, 'AB', 'Femenino', 'Caso de prueba', 19950315, 20261001, '31 Año', 162, 'Montevideo', 'Uruguay'],
  ]);
  book.addWorksheet('Medicamentos').addRows([
    ['Número de identificación único mundial', 'Rol del medicamento', 'Nombre del medicamento (patente-WHODrug)', 'Comienzo de la administración', 'Concentración', 'Forma farmacéutica (EDQM)', 'Vía de administración (EDQM)'],
    [id, 'Sospechoso', 'Producto de prueba', 20260805, '10 %', 'Solución oral', 'Vía oral'],
  ]);
  book.addWorksheet('Reacciones').addRows([
    ['Número de identificación único mundial', 'Reacción / evento (MedDRA) LLT', 'Grave', 'Fecha de comienzo / Horario', 'Resultado'],
    [id, 'Somnolencia', 'No', '20260930 12:00:00', 'No recuperado/no resuelto'],
  ]);
  return book;
}
const parse = async (book: ExcelJS.Workbook) => parseVigiFlow(Buffer.from(await book.xlsx.writeBuffer()));

test('mapea fechas, talla y categorías sin inferir ubicación o composición', async () => {
  const [row] = await parse(fixture());
  assert.deepEqual(row!.errors, []);
  assert.equal(row!.report.patient.heightM, 1.62);
  assert.equal(row!.report.patient.birthDate, '15/03/1995');
  assert.equal(row!.report.patient.department, undefined);
  assert.equal(row!.report.patient.countryOfEventStart, '');
  assert.equal(row!.report.medicines[0]!.cbdPercent, undefined);
  assert.equal(row!.report.medicines[0]!.presentation, 'solucion_oral');
  assert.equal(row!.report.events[0]!.outcome, 'no_recuperada');
  assert.equal(row!.submittedAt, '2026-10-01T12:00:00.000Z');
  assert.equal(row!.sourceData.medicines[0]!['concentracion'], '10 %');
});
test('agrupa múltiples eventos y separa concomitantes', async () => {
  const book = fixture();
  book.getWorksheet('Reacciones')!.addRow(['TEST-001', 'Náuseas', '', 20260930]);
  book.getWorksheet('Medicamentos')!.addRow(['TEST-001', 'Concomitante', 'Otro medicamento', 20260805]);
  const [row] = await parse(book);
  assert.equal(row!.report.events.length, 2);
  assert.equal(row!.report.events[1]!.isSerious, undefined);
  assert.equal(row!.report.medicines.length, 1);
  assert.equal(row!.report.concomitantTreatments.length, 1);
});
test('rechaza relaciones huérfanas', async () => {
  const book = fixture();
  book.getWorksheet('Reacciones')!.addRow(['OTRO', 'Náuseas', 'No']);
  await assert.rejects(parse(book), /no se puede vincular/);
});
test('marca identificadores repetidos sin duplicar eventos silenciosamente', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.addRow(book.getWorksheet('Reportes')!.getRow(2).values);
  const rows = await parse(book);
  assert.ok(rows.every(row => row.errors.includes('Identificador repetido en la hoja Reportes.')));
});
test('rechaza hojas faltantes y archivos inválidos', async () => {
  const book = fixture(); book.removeWorksheet('Reacciones');
  await assert.rejects(parse(book), /Falta la hoja/);
  await assert.rejects(parseVigiFlow(Buffer.from('no es un xlsx')), /no es un XLSX/);
});
test('no interpreta fechas parciales o imposibles', () => {
  assert.equal(parseVigiDate('20260230'), '');
  assert.equal(parseVigiDate('2026'), '');
  assert.equal(parseVigiDate('20240229'), '29/02/2024');
});
test('rechaza fórmulas y roles desconocidos', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('E2').value = { formula: '1+1', result: 2 };
  await assert.rejects(parse(book), /fórmulas/);
  const other = fixture(); other.getWorksheet('Medicamentos')!.getCell('B2').value = 'Sin especificar';
  const [row] = await parse(other);
  assert.ok(row!.errors.some(error => error.includes('Rol del medicamento')));
});

test('acepta más de 1.000 reportes y conserva sus relaciones', async () => {
  const book = fixture('VOLUMEN-0');
  for (let i = 1; i < 1001; i++) {
    const id = `VOLUMEN-${i}`;
    book.getWorksheet('Reportes')!.addRow([id, id, 'AB', 'Femenino', `Caso ${i}`, 19950315, 20261001]);
    book.getWorksheet('Medicamentos')!.addRow([id, 'Sospechoso', `Producto ${i}`]);
    book.getWorksheet('Reacciones')!.addRow([id, `Reacción ${i}`, 'No']);
  }
  const rows = await parse(book);
  assert.equal(rows.length, 1001);
  assert.ok(rows.every(row => row.errors.length === 0));
  assert.equal(rows[1000]!.report.medicines[0]!.name, 'Producto 1000');
  assert.equal(rows[1000]!.report.events[0]!.meddraTerm, 'Reacción 1000');
});

test('vincula mediante el ID de seguridad cuando falta el ID mundial', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('A2').value = '';
  const [row] = await parse(book);
  assert.equal(row!.externalId, 'TEST-001');
  assert.deepEqual(row!.errors, []);
});

test('vincula el ID alternativo sin mezclar reportes', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('B2').value = 'LOCAL-01';
  book.getWorksheet('Medicamentos')!.getCell('A2').value = 'LOCAL-01';
  assert.equal((await parse(book))[0]!.report.medicines.length, 1);
});

test('rechaza alias compartidos por distintos reportes', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.addRow(['OTRO', 'TEST-001', 'CD', 'Masculino', 'Otro caso', 19900101, 20261001]);
  await assert.rejects(parse(book), /más de un reporte/);
});

for (const [name, change, message] of [
  ['encabezado requerido ausente', (book: ExcelJS.Workbook) => { book.getWorksheet('Reportes')!.getCell('C1').value = 'Otra columna'; }, /Falta la columna/],
  ['encabezados duplicados', (book: ExcelJS.Workbook) => { book.getWorksheet('Reportes')!.getCell('L1').value = '  INICIALES  '; }, /encabezados repetidos/],
  ['archivo sin reportes', (book: ExcelJS.Workbook) => { book.getWorksheet('Reportes')!.spliceRows(2, 1); }, /no contiene reportes/],
  ['celda con error de Excel', (book: ExcelJS.Workbook) => { book.getWorksheet('Reportes')!.getCell('E2').value = { error: '#VALUE!' }; }, /celdas con errores/],
] as const) {
  test(`rechaza ${name}`, async () => {
    const book = fixture(); change(book);
    await assert.rejects(parse(book), message);
  });
}

for (const [name, change, message] of [
  ['fecha de recepción inválida', (book: ExcelJS.Workbook) => { book.getWorksheet('Reportes')!.getCell('G2').value = '20260230'; }, /fecha de recepción/],
  ['iniciales demasiado largas', (book: ExcelJS.Workbook) => { book.getWorksheet('Reportes')!.getCell('C2').value = 'ABCDE'; }, /iniciales exceden/],
  ['reacción sin MedDRA', (book: ExcelJS.Workbook) => { book.getWorksheet('Reacciones')!.getCell('B2').value = ''; }, /sin término MedDRA/],
  ['medicamento sin nombre', (book: ExcelJS.Workbook) => { book.getWorksheet('Medicamentos')!.getCell('C2').value = ''; }, /medicamentos sin nombre/],
  ['sin medicamentos sospechosos', (book: ExcelJS.Workbook) => { book.getWorksheet('Medicamentos')!.getCell('B2').value = 'Concomitante'; }, /no tiene medicamentos sospechosos/],
  ['sin reacciones', (book: ExcelJS.Workbook) => { book.getWorksheet('Reacciones')!.spliceRows(2, 1); }, /no tiene filas en Reacciones/],
] as const) {
  test(`marca el reporte con ${name}`, async () => {
    const book = fixture(); change(book);
    const [row] = await parse(book);
    assert.ok(row!.errors.some(error => message.test(error)));
  });
}

test('conserva texto enriquecido y convierte fechas tipadas de Excel', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('E2').value = { richText: [{ text: 'Narrativa ' }, { text: 'completa' }] };
  book.getWorksheet('Reportes')!.getCell('F2').value = new Date('1995-03-15T00:00:00Z');
  const [row] = await parse(book);
  assert.equal(row!.report.adverseEventDescription, 'Narrativa completa');
  assert.equal(row!.report.patient.birthDate, '15/03/1995');
});

test('normaliza encabezados y categorías sin depender de tildes o mayúsculas', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('A1').value = ' NUMERO DE IDENTIFICACION UNICO MUNDIAL ';
  book.getWorksheet('Reportes')!.getCell('D2').value = ' FEMENINO ';
  book.getWorksheet('Reacciones')!.getCell('C2').value = 'SÍ';
  const [row] = await parse(book);
  assert.equal(row!.report.patient.sex, 'femenino');
  assert.equal(row!.report.events[0]!.isSerious, true);
  assert.ok(row!.warnings.some(warning => warning.includes('criterio único')));
});

test('valores ajenos a las categorías se conservan sin romper el análisis', async () => {
  for (const value of ['Sin especificar', 'constructor', '__proto__', 'toString']) {
    const book = fixture(); book.getWorksheet('Reportes')!.getCell('D2').value = value;
    const [row] = await parse(book);
    assert.equal(row!.report.patient.sex, undefined);
    assert.ok(row!.warnings.some(warning => warning.includes(value)));
  }
});

test('convierte coma decimal y la edad de lactantes a años cumplidos', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('I2').value = '162,5';
  book.getWorksheet('Reportes')!.getCell('H2').value = '6 Mes';
  const [row] = await parse(book);
  assert.equal(row!.report.patient.heightM, 1.625);
  assert.equal(row!.report.patient.ageAtEventStart, 0);
  assert.ok(!row!.warnings.some(warning => warning.includes('Edad')));
});

test('convierte cada unidad de edad de VigiFlow a años cumplidos', () => {
  const cases: [string, number | null][] = [
    ['31 Año', 31], ['5 años', 5], ['4 Mes', 0], ['11 meses', 0], ['18 Mes', 1], ['24 Mes', 2], ['36 meses', 3],
    ['2 Década', 20], ['3 decadas', 30], ['10 Semana', 0], ['160 semanas', 3], ['20 Día', 0], ['800 días', 2],
    ['12 Hora', 0], ['1,5 Año', 1], ['  7  AÑO ', 7],
    ['Año', null], ['31', null], ['31 lunas', null], ['', null], ['-3 Año', null],
  ];
  for (const [value, expected] of cases) assert.equal(parseVigiAge(value), expected, value);
});

test('calcula años cumplidos entre fechas', () => {
  assert.equal(yearsBetween('15/03/1995', '14/03/2026'), 30);
  assert.equal(yearsBetween('15/03/1995', '15/03/2026'), 31);
  assert.equal(yearsBetween('01/09/2026', '30/09/2026'), 0);
  assert.equal(yearsBetween('01/10/2026', '30/09/2026'), null);
  assert.equal(yearsBetween('', '30/09/2026'), null);
});

test('sin edad declarada usa la fecha de nacimiento al comienzo de la reacción', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('H2').value = null;
  // Nacimiento 15/03/1995, reacción 30/09/2026 → 31 años.
  const [row] = await parse(book);
  assert.equal(row!.report.patient.ageAtEventStart, 31);
  assert.ok(row!.warnings.some(warning => warning.includes('Edad calculada con la fecha de nacimiento')));

  // Un lactante: nace el 01/03/2026 y la reacción es el 30/09/2026 → 0 años.
  book.getWorksheet('Reportes')!.getCell('F2').value = 20260301;
  const [infant] = await parse(book);
  assert.equal(infant!.report.patient.ageAtEventStart, 0);
});

test('la edad declarada tiene prioridad sobre la fecha de nacimiento', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('H2').value = '2 Década';
  const [row] = await parse(book);
  assert.equal(row!.report.patient.ageAtEventStart, 20);
});

test('edad con formato desconocido cae a la fecha de nacimiento', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('H2').value = 'adulto';
  const [row] = await parse(book);
  assert.equal(row!.report.patient.ageAtEventStart, 31);
  assert.ok(row!.warnings.some(warning => warning.includes('adulto')));
});

test('sin fecha de comienzo de la reacción usa la recepción inicial', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('H2').value = null;
  book.getWorksheet('Reacciones')!.getCell('D2').value = null;
  // Nacimiento 15/03/1995, recepción 01/10/2026 → 31 años.
  const [row] = await parse(book);
  assert.equal(row!.report.patient.ageAtEventStart, 31);
});

test('sin edad ni fecha de nacimiento la edad queda vacía', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('H2').value = null;
  book.getWorksheet('Reportes')!.getCell('F2').value = null;
  const [row] = await parse(book);
  assert.equal(row!.report.patient.ageAtEventStart, undefined);
});

test('duraciones y edades fuera del rango de almacenamiento generan errores por reporte', async () => {
  const book = fixture();
  book.getWorksheet('Reportes')!.getCell('H2').value = '2147483648 Año';
  book.getWorksheet('Reacciones')!.getCell('F1').value = 'Duración';
  book.getWorksheet('Reacciones')!.getCell('F2').value = '2147483648 Días';
  const [row] = await parse(book);
  assert.ok(row!.errors.some(error => error.includes('Edad')));
  assert.ok(row!.errors.some(error => error.includes('Duración')));
});

test('rechaza un ZIP truncado y un tamaño descomprimido excesivo', async () => {
  const buffer = Buffer.from(await fixture().xlsx.writeBuffer());
  await assert.rejects(parseVigiFlow(buffer.subarray(0, buffer.length - 10)), /no es un XLSX/);
  const modified = Buffer.from(buffer);
  const end = modified.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const central = modified.readUInt32LE(end + 16);
  modified.writeUInt32LE(51 * 1024 * 1024, central + 24);
  await assert.rejects(parseVigiFlow(modified), /50 MB/);
});

/** Agrega columnas opcionales (encabezado y valor de la fila 2) al final de una hoja. */
function addColumns(book: ExcelJS.Workbook, sheet: string, values: Record<string, ExcelJS.CellValue>) {
  const worksheet = book.getWorksheet(sheet)!;
  let column = worksheet.getRow(1).cellCount + 1;
  for (const [header, value] of Object.entries(values)) {
    worksheet.getRow(1).getCell(column).value = header;
    worksheet.getRow(2).getCell(column).value = value;
    column++;
  }
}

test('columnas opcionales completan los datos de cannabis y el departamento', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', {
    'Forma de acceso': 'Farmacia comunitaria',
    'Unidad de dosis/presentación': '%',
    'Dosis/presentación (THC)': 0,
    'Dosis/presentación (CBD)': '7,5 %',
    'Dosis/presentación (Otro)': 1,
    'Posología (veces al día)': 2,
    'Posología (cantidad por cada vez)': 5,
  });
  addColumns(book, 'Reportes', { 'Departamento del paciente': 'Paysandú' });
  const [row] = await parse(book);
  const medicine = row!.report.medicines[0]!;
  assert.deepEqual(row!.errors, []);
  assert.equal(medicine.accessForm, 'farmacia_comunitaria');
  assert.equal(medicine.compositionUnit, 'percent');
  assert.equal(medicine.thcPercent, 0);
  assert.equal(medicine.cbdPercent, 7.5);
  assert.equal(medicine.otherPercent, 1);
  assert.equal(medicine.dosesPerDay, 2);
  assert.equal(medicine.amountPerDose, 5);
  assert.equal(row!.report.patient.department, 'paysandu');
  assert.ok(!row!.warnings.some(warning => warning.includes('no se infiere composición')));
  assert.ok(!row!.warnings.some(warning => warning.includes('departamento del paciente')));
  // El valor original del archivo se conserva igual.
  assert.equal(row!.sourceData.medicines[0]!['dosis/presentacion (cbd)'], '7,5 %');
});

test('sin columnas opcionales los datos de cannabis quedan sin dato', async () => {
  const [row] = await parse(fixture());
  const medicine = row!.report.medicines[0]!;
  assert.equal(medicine.accessForm, undefined);
  assert.equal(medicine.thcPercent, undefined);
  assert.equal(medicine.dosesPerDay, undefined);
  assert.equal(medicine.compositionUnit, 'percent');
  assert.ok(row!.warnings.some(warning => warning.includes('no se infiere composición')));
});

test('columnas opcionales vacías no generan observaciones', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Forma de acceso': '', 'Dosis/presentación (CBD)': '', 'Posología (veces al día)': '' });
  addColumns(book, 'Reportes', { 'Departamento del paciente': '' });
  const [row] = await parse(book);
  assert.deepEqual(row!.errors, []);
  assert.equal(row!.report.medicines[0]!.cbdPercent, undefined);
  assert.ok(!row!.warnings.some(warning => warning.includes('valor no reconocido') || warning.includes('sin equivalencia')));
});

test('celda con formato de porcentaje de Excel se lee como porcentaje', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Dosis/presentación (CBD)': 0.07 });
  const sheet = book.getWorksheet('Medicamentos')!;
  sheet.getRow(2).getCell(sheet.getRow(1).cellCount).numFmt = '0%';
  const [row] = await parse(book);
  assert.equal(row!.report.medicines[0]!.cbdPercent, 7);
});

test('acepta composición en ml con su propio límite', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Unidad de dosis/presentación': 'ml', 'Dosis/presentación (THC)': 250 });
  const [row] = await parse(book);
  assert.equal(row!.report.medicines[0]!.compositionUnit, 'ml');
  assert.equal(row!.report.medicines[0]!.thcPercent, 250);
});

for (const [header, value] of [
  ['Dosis/presentación (CBD)', '150'],
  ['Dosis/presentación (THC)', '-1'],
  ['Dosis/presentación (THC)', 'alto'],
  ['Posología (veces al día)', '1,5'],
  ['Posología (veces al día)', '0'],
  ['Posología (cantidad por cada vez)', '0'],
  // Fuera de los topes realistas (y, sin tope, de las columnas de la base).
  ['Posología (veces al día)', '25'],
  ['Posología (cantidad por cada vez)', '100000000'],
  ['Posología (cantidad por cada vez)', '0,001'],
  // Solo la unidad, sin número.
  ['Dosis/presentación (THC)', '%'],
  ['Dosis/presentación (THC)', 'ml'],
  // Formatos que Number() aceptaría pero no son números escritos a mano.
  ['Posología (veces al día)', '0x10'],
  ['Dosis/presentación (CBD)', '1e2'],
] as const) {
  test(`valor inválido en «${header}» (${value}) queda sin dato con una observación`, async () => {
    const book = fixture();
    addColumns(book, 'Medicamentos', { [header]: value });
    const [row] = await parse(book);
    assert.deepEqual(row!.errors, []);
    const medicine = row!.report.medicines[0]!;
    assert.equal(medicine.thcPercent ?? medicine.cbdPercent ?? medicine.dosesPerDay ?? medicine.amountPerDose, undefined);
    assert.ok(row!.warnings.some(warning => warning.startsWith(`${header}: valor no reconocido`)));
  });
}

test('forma de acceso, unidad y departamento desconocidos quedan sin dato con una observación', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Forma de acceso': 'Autocultivo', 'Unidad de dosis/presentación': 'mg' });
  addColumns(book, 'Reportes', { 'Departamento del paciente': 'Buenos Aires' });
  const [row] = await parse(book);
  assert.deepEqual(row!.errors, []);
  assert.equal(row!.report.medicines[0]!.accessForm, undefined);
  assert.equal(row!.report.medicines[0]!.compositionUnit, 'percent');
  assert.equal(row!.report.patient.department, undefined);
  for (const header of ['Forma de acceso', 'Unidad de dosis/presentación', 'Departamento del paciente']) {
    assert.ok(row!.warnings.some(warning => warning.startsWith(`${header}:`)), header);
  }
});

test('solo un «%» sin comillas ni escape en el formato de Excel escala el valor', () => {
  assert.equal(isPercentFormat('0%'), true);
  assert.equal(isPercentFormat('0.00%'), true);
  assert.equal(isPercentFormat('0.0" %"'), false);
  assert.equal(isPercentFormat('0.0\\%'), false);
  assert.equal(isPercentFormat('[Red]0.0'), false);
  assert.equal(isPercentFormat('General'), false);
  assert.equal(isPercentFormat(undefined), false);
});

test('celda con «%» como texto del formato no se multiplica por 100', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Dosis/presentación (CBD)': 7.5 });
  const sheet = book.getWorksheet('Medicamentos')!;
  sheet.getRow(2).getCell(sheet.getRow(1).cellCount).numFmt = '0.0" %"';
  const [row] = await parse(book);
  assert.equal(row!.report.medicines[0]!.cbdPercent, 7.5);
});

test('sin columna de unidad, la unidad sale de los valores', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Dosis/presentación (THC)': '5 ml', 'Dosis/presentación (CBD)': '250' });
  const [row] = await parse(book);
  const medicine = row!.report.medicines[0]!;
  assert.equal(medicine.compositionUnit, 'ml');
  assert.equal(medicine.thcPercent, 5);
  assert.equal(medicine.cbdPercent, 250);
});

test('un valor con una unidad distinta a la del medicamento queda sin dato con una observación', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', {
    'Unidad de dosis/presentación': '%',
    'Dosis/presentación (THC)': '5 ml',
    'Dosis/presentación (CBD)': '7 %',
  });
  const [row] = await parse(book);
  const medicine = row!.report.medicines[0]!;
  assert.equal(medicine.compositionUnit, 'percent');
  assert.equal(medicine.thcPercent, undefined);
  assert.equal(medicine.cbdPercent, 7);
  assert.ok(row!.warnings.some(warning => warning.startsWith('Dosis/presentación (THC): «5 ml» no coincide')));
});

test('sin columna de unidad y con unidades mezcladas se descarta lo que no es %', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Dosis/presentación (THC)': '5 ml', 'Dosis/presentación (CBD)': '7 %' });
  const [row] = await parse(book);
  const medicine = row!.report.medicines[0]!;
  assert.equal(medicine.compositionUnit, 'percent');
  assert.equal(medicine.thcPercent, undefined);
  assert.equal(medicine.cbdPercent, 7);
  assert.ok(row!.warnings.some(warning => warning.includes('no coincide con la unidad')));
});

test('punto de miles: se lee si no hay duda y se rechaza si es ambiguo', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', {
    'Unidad de dosis/presentación': 'ml',
    'Dosis/presentación (THC)': '1.000 ml',
    'Dosis/presentación (CBD)': '1.000,5',
    'Dosis/presentación (Otro)': '2,5',
  });
  const [row] = await parse(book);
  const medicine = row!.report.medicines[0]!;
  assert.equal(medicine.thcPercent, undefined);
  assert.equal(medicine.cbdPercent, 1000.5);
  assert.equal(medicine.otherPercent, 2.5);
  assert.ok(row!.warnings.some(warning => warning.startsWith('Dosis/presentación (THC): valor ambiguo «1.000 ml»')));
});

test('celdas numéricas de Excel con decimales se leen con punto decimal', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Dosis/presentación (CBD)': 7.5, 'Posología (cantidad por cada vez)': 0.5 });
  const [row] = await parse(book);
  assert.equal(row!.report.medicines[0]!.cbdPercent, 7.5);
  assert.equal(row!.report.medicines[0]!.amountPerDose, 0.5);
});

test('celdas numéricas con tres decimales no se toman como punto de miles', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Posología (cantidad por cada vez)': 0.125, 'Dosis/presentación (CBD)': 0.07125 });
  const sheet = book.getWorksheet('Medicamentos')!;
  sheet.getRow(2).getCell(sheet.getRow(1).cellCount).numFmt = '0.000%';
  book.getWorksheet('Reportes')!.getRow(1).getCell(12).value = 'Peso (kg)';
  book.getWorksheet('Reportes')!.getRow(2).getCell(12).value = 3.255;
  const [row] = await parse(book);
  const medicine = row!.report.medicines[0]!;
  assert.equal(medicine.amountPerDose, 0.125);
  assert.equal(medicine.cbdPercent, 7.125);
  assert.equal(row!.report.patient.weightKg, 3.255);
  assert.ok(!row!.warnings.some(warning => warning.includes('ambiguo')));
  // El original guarda el valor del archivo; el porcentaje no se multiplica.
  assert.equal(row!.sourceData.medicines[0]!['posologia (cantidad por cada vez)'], '0.125');
  assert.equal(row!.sourceData.medicines[0]!['dosis/presentacion (cbd)'], '0.07125');
  assert.equal(row!.sourceData.report['peso (kg)'], '3.255');
});

test('texto «0.250» se lee como decimal y no como ambiguo', async () => {
  const book = fixture();
  addColumns(book, 'Medicamentos', { 'Posología (cantidad por cada vez)': '0.250' });
  const [row] = await parse(book);
  assert.equal(row!.report.medicines[0]!.amountPerDose, 0.25);
  assert.ok(!row!.warnings.some(warning => warning.includes('ambiguo')));
});
