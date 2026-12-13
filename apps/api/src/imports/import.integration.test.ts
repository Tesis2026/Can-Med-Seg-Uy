import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import ExcelJS from 'exceljs';

// Ejecutar con IMPORT_TEST_DB=1 contra una base local migrada.
test('integración del importador con API y PostgreSQL', { skip: process.env.IMPORT_TEST_DB !== '1' }, async t => {
  const { pool } = await import('../database/pool');
  const { auth } = await import('../auth/betterAuth');
  const { assignInitialRoles } = await import('../admin/userAdminRepository');
  const { buildApp } = await import('../app');
  const app = await buildApp();
  const suffix = randomUUID();
  const email = `import-test-${suffix}@example.invalid`;
  const password = randomUUID();
  let userId: string | undefined;
  let otherUserId: string | undefined;
  try {
    const created = await auth.api.createUser({ body: { email, password, name: 'Prueba importador', role: 'user' } });
    userId = created.user.id;
    const signIn = await app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:5173' }, payload: { email, password } });
    assert.equal(signIn.statusCode, 200, signIn.body);
    const cookie = signIn.cookies.map(entry => `${entry.name}=${entry.value}`).join('; ');
    const book = new ExcelJS.Workbook();
    const externalId = `IMPORT-TEST-${suffix}`;
    book.addWorksheet('Reportes').addRows([
      ['Número de identificación único mundial', 'Iniciales', 'Sexo', 'Caso narrativo', 'Fecha de recepción inicial', 'Departamento del paciente'],
      [externalId, 'TT', '', 'Prueba sintética del importador', 20261001, 'Montevideo'],
    ]);
    book.addWorksheet('Medicamentos').addRows([
      ['Número de identificación único mundial', 'Rol del medicamento', 'Nombre del medicamento (patente-WHODrug)',
        'Forma de acceso', 'Unidad de dosis/presentación', 'Dosis/presentación (THC)', 'Dosis/presentación (CBD)',
        'Posología (veces al día)', 'Posología (cantidad por cada vez)'],
      [externalId, 'Sospechoso', 'Medicamento de prueba', 'Farmacia comunitaria', '%', 3, 7, 2, 5],
      [externalId, 'Concomitante', 'Concomitante de prueba'],
    ]);
    book.addWorksheet('Reacciones').addRows([
      ['Número de identificación único mundial', 'Reacción / evento (MedDRA) LLT', 'Grave'],
      [externalId, 'Reacción de prueba', ''], [externalId, 'Segunda reacción', 'No'],
    ]);
    const payload = { filename: 'prueba.xlsx', data: Buffer.from(await book.xlsx.writeBuffer()).toString('base64') };
    const inject = (action: string, authenticated = true) => app.inject({ method: 'POST', url: `/api/imports/vigiflow/${action}`, headers: authenticated ? { cookie } : {}, payload });
    assert.equal((await inject('preview', false)).statusCode, 401);
    assert.equal((await inject('confirm')).statusCode, 403);
    await t.test('administrador sin rol investigador no puede importar', async () => {
      await assignInitialRoles(pool, userId!, [{ role: 'admin', healthProfessionSubtype: null }], null);
      assert.equal((await inject('preview')).statusCode, 403);
      assert.equal((await inject('confirm')).statusCode, 403);
      await pool.query("DELETE FROM user_roles WHERE user_id = $1 AND role = 'admin'", [userId]);
    });
    await assignInitialRoles(pool, userId, [{ role: 'investigador', healthProfessionSubtype: null }], null);
    const post = (body: unknown, action = 'preview') => app.inject({ method: 'POST', url: `/api/imports/vigiflow/${action}`, headers: { cookie }, payload: body as Record<string, unknown> });
    for (const [name, body, status] of [
      ['extensión incorrecta', { ...payload, filename: 'prueba.csv' }, 400],
      ['base64 inválido', { ...payload, data: '???' }, 400],
      ['archivo vacío', { ...payload, data: '' }, 400],
      ['contenido que no es XLSX', { ...payload, data: Buffer.from('texto').toString('base64') }, 400],
      ['archivo superior a 5 MB', { ...payload, data: Buffer.alloc(5 * 1024 * 1024 + 1).toString('base64') }, 413],
      ['solicitud demasiado grande', { ...payload, data: 'A'.repeat(7_100_001) }, 413],
    ] as const) {
      await t.test(`API rechaza ${name}`, async () => {
        const response = await post(body);
        assert.equal(response.statusCode, status, response.body);
      });
    }
    const preview = await inject('preview');
    assert.equal(preview.statusCode, 200, preview.body);
    assert.equal(preview.json().rows[0].duplicate, false);
    await t.test('analizar no escribe reportes', async () => {
      const count = await pool.query('SELECT count(*)::int AS total FROM reports WHERE notifier_user_id = $1', [userId]);
      assert.equal(count.rows[0].total, 0);
    });
    const responses = await Promise.all([inject('confirm'), inject('confirm')]);
    for (const response of responses) assert.equal(response.statusCode, 201, response.body);
    assert.equal(responses.reduce((sum, response) => sum + response.json().imported, 0), 1);
    assert.equal(responses.reduce((sum, response) => sum + response.json().skipped, 0), 1);
    assert.equal((await inject('preview')).json().rows[0].duplicate, true);
    const id = responses.flatMap(response => response.json().ids)[0];
    const detail = await app.inject({ method: 'GET', url: `/api/reports/${id}`, headers: { cookie } });
    assert.equal(detail.statusCode, 200, detail.body);
    assert.equal(detail.json().status, 'aprobado_local');
    assert.equal(detail.json().importDetails.externalId, externalId);
    assert.equal(detail.json().report.events.length, 2);
    assert.equal(detail.json().report.concomitantTreatments.length, 1);
    await t.test('columnas opcionales de cannabis se guardan y se pueden filtrar', async () => {
      const medicine = detail.json().report.medicines[0];
      assert.equal(medicine.accessForm, 'farmacia_comunitaria');
      assert.equal(medicine.compositionUnit, 'percent');
      assert.equal(medicine.thcPercent, 3);
      assert.equal(medicine.cbdPercent, 7);
      assert.equal(medicine.dosesPerDay, 2);
      assert.equal(medicine.amountPerDose, 5);
      assert.equal(detail.json().report.patient.department, 'montevideo');
      const { getReportTable } = await import('../analytics/reportTableRepository');
      const query = { dateField: 'notificacion', page: 1, pageSize: 20, sort: 'submittedAt', direction: 'desc', search: 'Prueba sintética del importador' } as const;
      const inRange = await getReportTable(pool, { ...query, cbd: '5_10' });
      assert.ok(inRange.rows.some(row => row.id === id));
      const outOfRange = await getReportTable(pool, { ...query, cbd: '10_20' });
      assert.ok(!outOfRange.rows.some(row => row.id === id));
      const byRegion = await getReportTable(pool, { ...query, region: 'montevideo' });
      assert.ok(byRegion.rows.some(row => row.id === id));
    });
    await t.test('editar la copia de trabajo de un reporte importado', async () => {
      const put = (body: unknown, headers: Record<string, string> = { cookie }) =>
        app.inject({ method: 'PUT', url: `/api/reports/${id}/imported-copy`, headers, payload: body as Record<string, unknown> });
      const original = detail.json().report;
      let version = 0;
      const edited = (change: (report: typeof original) => void) => {
        const report = structuredClone(original);
        change(report);
        return { version, report };
      };
      const valid = edited(report => {
        report.patient.department = 'salto';
        report.patient.weightKg = 70.5;
        report.severityGrade = 'moderado';
        report.events[1].outcome = 'en_recuperacion';
        Object.assign(report.medicines[0], { accessForm: 'uso_compasivo', cbdPercent: 12, dosesPerDay: 3 });
        report.contact.firstName = 'Ana';
      });

      assert.equal(detail.json().editable, true);
      assert.deepEqual(detail.json().changes, []);
      assert.equal(detail.json().version, 0);
      assert.equal((await put(valid, {})).statusCode, 401);
      assert.equal((await put(edited(report => { report.medicines = []; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.events.pop(); }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.medicines[0].cbdPercent = 150; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.medicines[0].dosesPerDay = 1.5; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.medicines[0].name = ' '; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.patient.initials = 'ABCDE'; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.patient.birthDate = '31/02/1990'; }))).statusCode, 400);
      // Topes de las columnas: devuelven 400 en vez de fallar al escribir en la base.
      assert.equal((await put(edited(report => { report.medicines[0].dosesPerDay = 3000000000; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.medicines[0].dosesPerDay = 25; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.medicines[0].amountPerDose = 0.001; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.patient.ageAtEventStart = 3000000000; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.events[0].durationDays = 3000000000; }))).statusCode, 400);
      assert.equal((await put(edited(report => { report.patient.weightKg = 9999.996; }))).statusCode, 400);
      const badEmail = await put(edited(report => { report.contact.email = 'ana@'; }));
      assert.equal(badEmail.statusCode, 400);
      assert.equal(badEmail.json().message, 'Ingrese un correo electrónico válido');

      // Otro investigador ve el reporte pero no lo puede editar.
      const otherEmail = `import-test-otro-${suffix}@example.invalid`;
      otherUserId = (await auth.api.createUser({ body: { email: otherEmail, password, name: 'Otro investigador', role: 'user' } })).user.id;
      await assignInitialRoles(pool, otherUserId, [{ role: 'investigador', healthProfessionSubtype: null }], null);
      const otherSignIn = await app.inject({ method: 'POST', url: '/api/auth/sign-in/email', headers: { origin: 'http://localhost:5173' }, payload: { email: otherEmail, password } });
      const otherCookie = otherSignIn.cookies.map(entry => `${entry.name}=${entry.value}`).join('; ');
      const otherDetail = await app.inject({ method: 'GET', url: `/api/reports/${id}`, headers: { cookie: otherCookie } });
      assert.equal(otherDetail.json().editable, false);
      assert.equal((await put(valid, { cookie: otherCookie })).statusCode, 404);

      assert.equal((await put({ report: valid.report })).statusCode, 400);
      const saved = await put(valid);
      assert.equal(saved.statusCode, 200, saved.body);
      const body = saved.json();
      assert.equal(body.report.medicines[0].cbdPercent, 12);
      assert.equal(body.report.patient.weightKg, 70.5);
      assert.equal(body.report.contact.firstName, 'Ana');
      assert.equal(body.changes.length, 1);
      assert.deepEqual(
        body.changes[0].fields.map((change: { field: string }) => change.field).sort(),
        [
          'contact.firstName', 'events.1.outcome', 'medicines.0.accessForm', 'medicines.0.cbdPercent',
          'medicines.0.dosesPerDay', 'patient.department', 'patient.weightKg', 'severityGrade',
        ],
      );
      assert.deepEqual(body.changes[0].fields.find((change: { field: string }) => change.field === 'medicines.0.cbdPercent'), { field: 'medicines.0.cbdPercent', before: 7, after: 12 });
      assert.equal(body.changes[0].changedBy, 'Prueba importador');
      assert.equal(body.version, 1);

      // Las tablas que usa el dashboard quedan al día y el archivo original no cambia.
      const stored = await pool.query('SELECT cbd_percent::float AS cbd, access_form, doses_per_day FROM report_medicines WHERE report_id = $1', [id]);
      assert.deepEqual(stored.rows[0], { cbd: 12, access_form: 'uso_compasivo', doses_per_day: 3 });
      const columns = await pool.query('SELECT patient_weight_kg::float AS weight, contact_first_name FROM reports WHERE id = $1', [id]);
      assert.deepEqual(columns.rows[0], { weight: 70.5, contact_first_name: 'Ana' });
      const events = await pool.query('SELECT outcome FROM report_adverse_events WHERE report_id = $1 ORDER BY position', [id]);
      assert.equal(events.rows[1].outcome, 'en_recuperacion');
      assert.equal(body.importDetails.sourceData.medicines[0]['dosis/presentacion (cbd)'], '7');
      const { getReportTable } = await import('../analytics/reportTableRepository');
      const query = { dateField: 'notificacion', page: 1, pageSize: 20, sort: 'submittedAt', direction: 'desc', search: 'Prueba sintética del importador' } as const;
      assert.ok((await getReportTable(pool, { ...query, cbd: '10_20' })).rows.some(row => row.id === id));
      assert.ok(!(await getReportTable(pool, { ...query, cbd: '5_10' })).rows.some(row => row.id === id));
      assert.ok((await getReportTable(pool, { ...query, region: 'norte' })).rows.some(row => row.id === id));

      // Guardar desde una copia vieja no pisa el cambio nuevo.
      const stale = await put(edited(report => { report.patient.department = 'rivera'; }));
      assert.equal(stale.statusCode, 409);
      const afterStale = await pool.query('SELECT patient_department, (SELECT count(*)::int FROM report_field_changes WHERE report_id = $1) AS changes FROM reports WHERE id = $1', [id]);
      assert.deepEqual(afterStale.rows[0], { patient_department: 'salto', changes: 1 });

      // Guardar sin cambios no agrega registros; vaciar un dato sí.
      version = 1;
      valid.version = 1;
      assert.equal((await put(valid)).json().changes.length, 1);
      const withoutCbd = structuredClone(valid);
      delete withoutCbd.report.medicines[0].cbdPercent;
      const cleared = await put(withoutCbd);
      assert.equal(cleared.json().changes.length, 2);
      assert.equal(cleared.json().report.medicines[0].cbdPercent, undefined);
      assert.deepEqual(cleared.json().changes[0].fields, [{ field: 'medicines.0.cbdPercent', before: 12, after: null }]);
    });
    const stored = await pool.query('SELECT is_serious FROM report_adverse_events WHERE report_id = $1 ORDER BY position', [id]);
    assert.equal(stored.rows[0].is_serious, null);
    const { getReportTable } = await import('../analytics/reportTableRepository');
    const table = await getReportTable(pool, { dateField: 'notificacion', page: 1, pageSize: 20, sort: 'submittedAt', direction: 'desc', search: 'Prueba sintética del importador' });
    assert.equal(table.rows.find(row => row.id === id)?.serious, null);
    const { buildExportBundle } = await import('../exports/exportBuilder');
    const bundle = await buildExportBundle(pool, { dateField: 'notificacion' }, 'Prueba de importación');
    assert.ok(bundle.sheets[0]!.rows.some(row => row[0] === id));
    const exportedEvents = bundle.sheets[1]!.rows.filter(row => row[0] === id);
    assert.equal(exportedEvents.length, 2);
    assert.equal(exportedEvents[0]![7], '');
    await t.test('reimportar no sobrescribe datos existentes', async () => {
      book.getWorksheet('Reportes')!.getCell('D2').value = 'Cambio que no debe persistir';
      const response = await post({ filename: 'otra-version.xlsx', data: Buffer.from(await book.xlsx.writeBuffer()).toString('base64') }, 'confirm');
      assert.equal(response.statusCode, 201, response.body);
      assert.equal(response.json().imported, 0);
      assert.equal(response.json().skipped, 1);
      const storedReport = await pool.query('SELECT adverse_event_description FROM reports WHERE id = $1', [id]);
      assert.equal(storedReport.rows[0].adverse_event_description, 'Prueba sintética del importador');
    });
    await t.test('lote mixto importa solo nuevos válidos y omite duplicados y errores', async () => {
      for (const [tail, date] of [['VALIDO', 20261001], ['INVALIDO', 20260230]] as const) {
        const key = `${externalId}-${tail}`;
        book.getWorksheet('Reportes')!.addRow([key, 'MM', '', 'Prueba de lote mixto', date]);
        book.getWorksheet('Medicamentos')!.addRow([key, 'Sospechoso', 'Medicamento del lote']);
        book.getWorksheet('Reacciones')!.addRow([key, 'Reacción del lote', 'No']);
      }
      const body = { filename: 'mixto.xlsx', data: Buffer.from(await book.xlsx.writeBuffer()).toString('base64') };
      const response = await post(body, 'confirm');
      assert.equal(response.statusCode, 201, response.body);
      assert.equal(response.json().imported, 1);
      assert.equal(response.json().skipped, 2);
      const invalid = await pool.query('SELECT id FROM reports WHERE external_report_id = $1', [`${externalId}-INVALIDO`]);
      assert.equal(invalid.rowCount, 0);
      const count = await pool.query('SELECT count(*)::int AS total FROM reports WHERE notifier_user_id = $1', [userId]);
      assert.equal(count.rows[0].total, 2);
    });
    await t.test('eliminar desde el historial borra solo el reporte propio y sus datos asociados', async () => {
      const response = await app.inject({ method: 'DELETE', url: `/api/reports/history/${id}`, headers: { cookie } });
      assert.equal(response.statusCode, 204, response.body);
      const detail = await app.inject({ method: 'GET', url: `/api/reports/${id}`, headers: { cookie } });
      assert.equal(detail.statusCode, 404);
      const history = await app.inject({ method: 'GET', url: '/api/reports/history', headers: { cookie } });
      assert.ok(history.json().every((report: { id: string }) => report.id !== id));
      const importedDetails = await pool.query('SELECT count(*)::int AS total FROM report_import_details WHERE report_id = $1', [id]);
      assert.equal(importedDetails.rows[0].total, 0);
    });
  } finally {
    if (userId) {
      await pool.query('DELETE FROM reports WHERE notifier_user_id = $1', [userId]);
      await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    }
    if (otherUserId) await pool.query('DELETE FROM users WHERE id = $1', [otherUserId]);
    await app.close();
  }
});
