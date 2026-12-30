// This test runs with a fresh database, generated QR passes and a simulated camera.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createApp } = require('../app');
const { connect, checkSchema } = require('../config/db');
const { schoolClock } = require('../register');
const { hashPassword } = require('../auth');
const { randomBytes } = require('node:crypto');

async function run() {
  assert.equal(process.env.DB_NAME, 'register_test');
  const db = connect(process.env);
  let server, browser;
  try {
    await checkSchema(db);
    const password = randomBytes(20).toString('hex');
    for (const role of ['admin', 'teacher']) {
      await db.execute('INSERT INTO accounts (username, role, password_hash) VALUES (?, ?, ?)',
        [role, role, await hashPassword(password)]);
    }
    const face = {
      enroll: async () => JSON.stringify(Array(128).fill(0)),
      verify: async (frames, stored, actions) => {
        assert.equal(frames.length, 3);
        assert.ok(frames.every(frame => frame.startsWith('data:image/jpeg;base64,')));
        assert.deepEqual([...actions].sort(), ['eyes', 'mouth']);
        assert.equal(JSON.parse(stored).length, 128);
      }
    };
    server = createApp({ db, face, clock: schoolClock() }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async ({ video }) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 320;
        const context = canvas.getContext('2d');
        let code;
        if (video.facingMode.ideal === 'environment') {
          code = new Image();
          code.src = window.testPass;
          await code.decode();
        }
        const stream = canvas.captureStream(10);
        const timer = setInterval(() => {
          if (!stream.active) return clearInterval(timer);
          if (code) context.drawImage(code, 0, 0);
          else context.fillRect(0, 0, 320, 320);
        }, 80);
        return stream;
      };
    });

    const button = name => page.getByRole('button', { name, exact: true });
    async function signIn(role) {
      await page.getByLabel('Username').fill(role);
      await page.getByLabel('Password', {exact:true}).fill(password);
      await button('Sign in').click();
      await button('Sign out').waitFor();
    }
    async function checkIn() {
      await button('QR pass for Test Student').click();
      const pass = page.getByAltText('Student QR pass');
      await pass.waitFor();
      await pass.evaluate(img => { window.testPass = img.src; });
      await button('Close').click();
      await button('Scan QR').click();
      await button('Start scanner').click();
      await button('Start camera').click();
      await button('Begin camera check').click();
      for (let i = 1; i <= 3; i++) await button('Capture ' + i + ' of 3').click();
      await page.getByText('100%', { exact: true }).waitFor();
    }
    assert.equal((await page.request.get(url + '/students')).status(), 401);
    await page.goto(url);
    await signIn('admin');
    await page.getByRole('heading', { name: 'Today’s classes' }).waitFor();
    await button('Open register').click();
    await checkPlan(page, url);
    await page.getByText(/Add your first student/).waitFor();
    await button('New subject').click();
    await page.getByLabel('Subject name').fill('Operating Systems');
    await button('Create subject').click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    const slot = { action: 'save', subjectId: 2, weekday_no: 3, starts: '09:45', ends: '11:00', room: '' };
    assert.equal((await page.request.post(url + '/timetable', { data: slot })).status(), 409);
    assert.equal((await page.request.post(url + '/timetable', { data: { ...slot, starts: '10:00' } })).status(), 200);
    await button('Add student').click();
    await page.getByLabel('Full name').fill('Test Student');
    await page.getByLabel('Roll number', { exact: true }).fill('T-01');
    await button('Save student').click();
    await button('Start camera').click();
    await button('Capture & register').click();
    await checkIn();
    await button('Sign out').click();
    await signIn('teacher');
    assert.equal(await button('Add student').count(), 0);
    assert.equal((await page.request.get(url + '/admin/overview?cohortId=1')).status(), 403);
    assert.equal(await page.getByRole('link',{name:'Overview'}).count(), 0);
    for (const path of ['/admin/private/recovery', '/admin/private/backup', '/admin/private/student-access', '/admin/students']) {
      assert.equal((await page.request.post(url + path, { data: {adminPassword:password} })).status(), 403);
    }
    assert.equal((await page.request.post(url + '/subjects', { data: { name: 'Other' } })).status(), 403);
    for (const path of ['/register?subjectId=2', '/report?subjectId=2&month=2026-12', '/attendance?subjectId=2']) {
      assert.equal((await page.request.get(url + path)).status(), 403);
    }
    for (const path of ['/class-status', '/generate-qr/1', '/corrections', '/timetable']) {
      assert.equal((await page.request.post(url + path, { data: { subjectId: 2 } })).status(), 403);
    }
    assert.equal((await (await page.request.get(url + '/session')).json()).subjects.length, 1);
    await button('General').click();
    await page.getByText('0%', { exact: true }).waitFor();
    await checkIn();
    const [rows] = await db.query('SELECT subject_id, recorded_by FROM attendance ORDER BY subject_id');
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].subject_id, rows[1].subject_id);
    assert.notEqual(rows[0].recorded_by, rows[1].recorded_by);
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 850 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByText('Attendance history', { exact: true }).waitFor();
    await page.getByText('Test Student').first().waitFor();
    assert.equal(await page.locator('tbody tr').count(), 1);
    await page.getByRole('searchbox').fill('unknown');
    await page.getByText(/No matches/).waitFor();
    await page.setViewportSize({ width: 1366, height: 850 });
    await page.getByRole('link', { name: 'Daily register' }).click();
    await page.getByText('100%', { exact: true }).waitFor();
    await button('Close class').click();
    await button('Confirm').click();
    await button('Reopen class').waitFor();
    await button('Reopen class').click();
    await button('Confirm').click();
    await button('Close class').waitFor();
    await button('Close class').click();
    await button('Confirm').click();
    await button('Reopen class').waitFor();
    await db.execute("INSERT INTO students (name, roll_no) VALUES ('New Student','T-02')");
    const closed = await page.request.get(url + '/register?subjectId=1');
    assert.equal((await closed.json()).rows.length, 1, 'Later enrollments must not appear absent');
    await checkCorrections(page, url, db);
    await page.getByRole('link', { name: 'Reports' }).click();
    await page.getByText('At or above 75%').waitFor();
    const teacherMonth = schoolClock()().date.slice(0, 7);
    const scoped = await (await page.request.get(url + '/report?subjectId=1&compare=1&month=' + teacherMonth)).json();
    assert.deepEqual(scoped.comparison.map(row => row.id), [1]);
    assert.equal(scoped.comparison[0].total, 1);
    assert.equal(scoped.comparison[0].present, 1);
    const downloading = page.waitForEvent('download', { timeout: 10000 });
    await button('Download PDF').click();
    const file = await downloading;
    const pdf = require('node:fs').readFileSync(await file.path());
    assert.equal((await require('pdf-lib').PDFDocument.load(pdf)).getPageCount(), 1);
    // Assignment changes take effect without issuing a new session.
    await db.execute('UPDATE subjects SET teacher_id = NULL WHERE id = 1');
    assert.equal((await page.request.get(url + '/register?subjectId=1')).status(), 403);
    assert.equal((await page.request.get(url + '/students')).status(), 403);
    await button('Sign out').click();
    await db.execute(`INSERT INTO accounts (username, role, password_hash, student_id)
      SELECT 'student', 'student', ?, id FROM students WHERE roll_no = 'T-01'`, [await hashPassword(password)]);
    await signIn('student');
    await page.getByText('At or above 75%').waitFor();
    for (const path of ['/students', '/register?subjectId=1', '/attendance?subjectId=1', '/corrections?subjectId=1']) {
      assert.equal((await page.request.get(url + path)).status(), 403);
    }
    assert.equal((await page.request.post(url + '/class-status', { data: {} })).status(), 403);
    const readOnlyPlan = await (await page.request.get(url + '/timetable')).json();
    assert.equal(readOnlyPlan.teachers.length, 0);
    assert.equal(readOnlyPlan.slots.length, 2);
    assert.equal((await page.request.post(url + '/timetable', { data: {} })).status(), 403);
    assert.equal((await page.request.post(url + '/corrections', { data: {} })).status(), 403);
    const result = await page.request.get(url + '/report?month=' + schoolClock()().date.slice(0, 7) + '&studentId=2');
    assert.equal((await result.json()).rows.length, 1);
    const today = schoolClock()().date;
    await requestLeave(page, today);
    const leave = {subjectId:1, starts:today, ends:today, reason:'Overlapping dates'};
    assert.equal((await page.request.post(url + '/leave', {data:leave})).status(), 409);
    assert.equal((await page.request.post(url + '/leave', {data:{...leave,status:'approved'}})).status(), 403);
    await button('Sign out').click();
    await page.getByLabel('Username').waitFor();
    await seedLayout(db);
    await signIn('admin');
    await page.locator('.desk-link').first().waitFor();
    const summary = await (await page.request.get(url + '/admin/overview?cohortId=1')).json();
    assert.equal(summary.students, 14);
    assert.equal(summary.courses.find(c => c.id === 1).pending, 1);
    assert.equal(summary.closed.find(d => d.subjectId === 1).present, 1);
    assert.equal(summary.closed.find(d => d.subjectId === 1).total, 1);
    await button('Operating Systems').click();
    await page.locator('#rows .past').first().waitFor();
    for (const width of [1366, 390]) {
      await page.setViewportSize({ width, height: 860 });
      await snapshot(page, 'register' + width);
    }
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.getByRole('link', { name: 'Reports' }).click();
    await page.locator('.breakdown').waitFor();
    await snapshot(page, 'reports');
    assert.ok(await page.locator('.subject-rate').count() >= 2);
    await button('Notifications').click();
    await page.locator('#notification-list h3').first().waitFor();
    await button('Close notifications').click();
    await button('General').click();
    await approveLeave(page);
    const exam = await (await page.request.get(url + '/eligibility?subjectId=1&end=' + today)).json();
    assert.equal(exam.rows[0].excused, 1);
    assert.equal(exam.rows[0].present, 1);
    await checkClasses(page, url);
    await checkBackup(page, url, db, password);
    await checkRecovery(page, url, browser, password);
    await require('./students.cjs')(page, browser, url, password, db);
    await checkPreview(browser, errors);
    await checkInstallation(errors);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server?.close();
    await db.end();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});


async function snapshot(page, name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: 'screens/' + name + '.png' });
}

async function seedLayout(db) {
  const names = ['Aarav Singh','Aditi Rao','Ananya Patel','Dev Kapoor','Isha Roy','Kabir Shah',
    'Neha Joshi','Pranav Iyer','Riya Sharma','Rohan Das','Sara Mehta','Vihaan Kumar'];
  await db.query('INSERT INTO students (name, roll_no, face_encoding) VALUES ?', [
    names.map((name, i) => [name, 'CS-' + (201 + i), '[0]'])
  ]);
  await db.query("INSERT INTO subjects (name) VALUES ('Computer Networks'), ('Database Systems')");
  const date = schoolClock()().date;
  for (let i = 0; i <= 12; i++) {
    const day = new Date(date + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() - i);
    const stamp = day.toISOString().slice(0,10);
    if (i) {
      const [result] = await db.execute('INSERT INTO class_days (subject_id, date, closed_by) VALUES (2, ?, 1)', [stamp]);
      await db.execute('INSERT INTO class_members SELECT ?,id FROM students', [result.insertId]);
    }
    await db.execute(`INSERT INTO attendance (subject_id, student_id, date, time, status, qr_verified, face_verified)
      SELECT 2, id, ?, MAKETIME(9, id, 0), 'present', 1, 1 FROM students WHERE id > 1 AND MOD(id * 3 + ?, 11) > MOD(?, 5)`, [stamp, i, i+2]);
  }
}

async function checkPreview(browser, errors) {
  const page = await browser.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(7000);
  const html = require('node:fs').readFileSync('../SmartAttendance-Preview.html', 'utf8');
  const requests = [];
  await page.route('**/*', route => {
    requests.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: html });
  });
  await page.goto('http://preview.test/');
  await page.locator('.lesson-line').first().waitFor();
  assert.equal(await page.locator('.lesson-line').count(), 3);
  await page.locator('#cohort').selectOption('2');
  await page.getByRole('heading', { name: 'ECE Semester 3 · Section B' }).waitFor();
  await page.locator('#class-counts').getByText('1 subject', { exact: true }).waitFor();
  await page.locator('#cohort').selectOption('1');
  await page.getByRole('heading', { name: 'CSE Semester 5 · Section A' }).waitFor();
  await page.locator('#refresh-overview').click();
  await page.locator('#class-counts').getByText('16 students', { exact: true }).waitFor();
  for (const width of [1366,1024,640,320,375]) {
    await page.setViewportSize({width,height:900});
    await snapshot(page, 'dashboard' + width);
  }
  await page.getByRole('button',{name:/Database backup/}).click();
  await page.getByText(/offline sample has no database/).waitFor();
  await page.getByRole('button',{name:'Done'}).click();
  await page.locator('.desk-link').filter({ hasText:'Face registration' }).click();
  await page.getByText('1–1 of 1',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Overview'}).click();
  await page.locator('.lesson-line').filter({hasText:'Operating Systems'}).click();
  await page.locator('#rows tr').first().waitFor();
  assert.match(await page.locator('#today-slot').innerText(), /B-204/);
  await page.getByText('Close class', { exact: true }).click();
  await page.locator('#confirm-class').click();
  await page.getByText('Reopen class').waitFor();
  await page.getByText('View as student').click();
  await page.locator('#report .breakdown .low').first().waitFor();
  assert.equal(await page.locator('#report tbody tr').count(), 3);
  const download = page.waitForEvent('download');
  await page.locator('#pdf').click();
  assert.equal((await download).suggestedFilename(), 'attendance-2026-12.pdf');
  await page.setViewportSize({ width: 375, height: 820 });
  await snapshot(page, 'student');
  assert.equal(await page.locator('.subject-rate').count(), 3);
  await page.locator('.month-grid button').first().click();
  await page.locator('.day-detail').getByText(/Operating Systems/).waitFor();
  assert.equal(await page.locator('.day-detail p').count(), 3);
  await page.locator('#bell').click();
  await page.getByRole('button', {name:'Check my attendance'}).click();
  await page.waitForURL('**/#reports');
  await page.locator('.month-grid button[aria-pressed=true]').filter({hasText:'30'}).waitFor();
  await page.locator('.personal-marks td.low').first().scrollIntoViewIfNeeded();
  await page.locator('.personal-marks td.low').filter({hasText:'days left this month'}).first().waitFor();
  await snapshot(page, 'student-advice');
  const noteWidth = await page.locator('.personal-marks td.low').first().evaluate(td =>
    td.clientWidth / td.parentElement.clientWidth);
  assert.ok(noteWidth > 0.95, 'The attendance advice should span the whole mobile row, got ' + noteWidth);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.locator('.personal-marks td.low').first().scrollIntoViewIfNeeded();
  await snapshot(page, 'student320');
  await page.setViewportSize({ width: 375, height: 820 });
  assert.equal(await page.getByRole('navigation').getByRole('link').count(), 4);
  await page.getByRole('link', {name:'Timetable'}).click();
  await page.locator('#schedule').waitFor();
  await page.getByRole('link', {name:'My attendance'}).click();
  await page.locator('#report tbody tr').first().waitFor();
  await page.getByText('View as staff').click();
  await page.locator('#bell').click();
  await page.locator('#notification-list button').filter({hasText:'below 75%'}).click();
  await page.getByRole('button', {name:'Export list'}).waitFor();
  assert.ok(await page.locator('#report tbody tr').count() > 0);
  assert.equal(await page.locator('#report tbody tr:not(:has(td.low))').count(), 0);
  const listDownload = page.waitForEvent('download');
  await page.getByRole('button', {name:'Export list'}).click();
  const csvFile = await listDownload;
  assert.equal(csvFile.suggestedFilename(), 'below-75-2026-12.csv');
  const lines = require('node:fs').readFileSync(await csvFile.path(), 'utf8').trim().split(/\r?\n/);
  assert.equal(lines.length, 1 + await page.locator('#report tbody tr').count());
  assert.match(lines.join(' '), /Ananya Patel/);
  await page.locator('.roster-tools').scrollIntoViewIfNeeded();
  await snapshot(page, 'low-mobile');
  assert.ok(await page.locator('#report td.low').first().evaluate(td => td.clientWidth > 0.95 * td.parentElement.clientWidth));
  await page.getByRole('link', {name:'Daily register'}).click();
  await page.getByText('Reopen class').waitFor();
  await page.locator('#scan').waitFor({ state: 'hidden' });
  await page.getByRole('link', { name: 'Students', exact: true }).click();
  await page.getByRole('heading', { name: 'Class roster' }).waitFor();
  await page.getByRole('searchbox').fill('CS-203');
  await page.getByText('1–1 of 1', { exact: true }).waitFor();
  await page.getByRole('link', { name: 'History' }).click();
  await page.getByRole('button', { name: 'Correct Ananya Patel on 2026-12-30' }).click();
  await page.getByLabel('Reason for correction').fill('Verified on classroom sheet');
  await page.getByRole('button', { name: 'Mark present' }).click();
  await page.getByRole('button', { name: 'Review Ananya Patel on 2026-12-30' }).click();
  await page.getByText('Verified on classroom sheet').waitFor();
  await page.getByRole('button', { name: 'Close editor' }).click();
  await snapshot(page, 'history-mobile');
  await page.getByRole('button', {name:'More',exact:true}).click();
  await page.getByRole('dialog').getByRole('link', { name: 'Timetable' }).click();
  assert.equal(await page.locator('#more-menu').isVisible(), false);
  await page.getByRole('button', { name: 'Add class time' }).click();
  await page.getByLabel('Day of week').selectOption('6');
  await page.getByLabel('Room (optional)').fill('Test hall');
  await page.getByRole('button', { name: 'Save class time' }).click();
  await page.getByText(/Test hall/).waitFor();
  await snapshot(page, 'timetable-mobile');
  await page.locator('.assignment button').first().click();
  await page.getByLabel('Teacher account').selectOption('2');
  await page.getByRole('button', { name: 'Save assignment' }).click();
  await page.getByText('s.iyer · Test hall').waitFor();
  await page.setViewportSize({ width: 1300, height: 850 });
  await snapshot(page, 'weekly');
  await page.getByText('View as student').click();
  await page.getByRole('link', { name: 'My attendance' }).waitFor();
  await page.getByText('s.iyer · Test hall').waitFor();
  assert.equal(await page.locator('#schedule button').count(), 0);
  await requestLeave(page, '2026-12-01');
  await page.getByText('View as staff').click();
  await approveLeave(page);
  await page.getByText('View as student').click();
  await page.locator('#bell').click();
  await page.locator('#notification-list').getByText('Approved').waitFor();
  await snapshot(page, 'alerts');
  await page.locator('#close-notifications').click();
  await page.getByRole('link', {name:'Eligibility'}).click();
  await page.locator('.exam-table').waitFor();
  await page.getByText('1 on approved leave').waitFor();
  await page.locator('#exclude').check();
  await page.getByText('1 excluded', {exact:true}).waitFor();
  await page.setViewportSize({width:375,height:840});
  await snapshot(page, 'eligibility');
  await page.getByText('View as staff').click();
  await page.locator('#cohort').selectOption('2');
  await page.getByRole('link', {name:'Students',exact:true}).click();
  await page.getByRole('heading', {name:'Class roster'}).waitFor();
  await importWorkbook(page);
  await checkRosterPreview(page);
  assert.deepEqual(requests, ['http://preview.test/']);
}

async function checkPlan(page, url) {
  const plan = async () => (await page.request.get(url + '/timetable')).json();
  const edit = async data => (await page.request.post(url + '/timetable', { data })).status();
  const [{ id }] = (await plan()).teachers;
  const assignment = { action: 'assign', subjectId: 1, teacherId: id, previous: null };
  assert.equal(await edit(assignment), 200);
  assert.equal(await edit(assignment), 409);
  const slot = { action: 'save', subjectId: 1, weekday_no: 3, starts: '09:00', ends: '10:00', room: 'B-12' };
  assert.equal(await edit(slot), 200);
  assert.equal(await edit(slot), 409);
  const first = (await plan()).slots[0];
  assert.equal(first.starts, '09:00');
  assert.equal(await edit({ ...slot, id: first.id, room: 'Annex' }), 200);
  assert.equal(await edit({ action: 'remove', subjectId: 1, id: first.id }), 409);
  assert.equal((await plan()).slots[0].room, 'Annex');
}

async function checkCorrections(page, url, db) {
  const date = schoolClock()().date;
  const read = async path => (await page.request.get(url + path)).json();
  const change = async data => (await page.request.post(url + '/corrections', { data })).status();
  const [row] = await read('/attendance?subjectId=1');
  const body = { classId: row.classId, subjectId: 1, studentId: row.id, date,
    present: false, revision: 0, reason: 'Duplicate attendance identified' };
  assert.equal(await change({ ...body, studentId: 2 }), 404);
  assert.equal(await change(body), 200);
  const reopen = await page.request.post(url + '/class-status', { data: { subjectId: 1, date, closed: false } });
  assert.equal(reopen.status(), 409);
  const report = await read('/report?subjectId=1&month=' + date.slice(0, 7));
  assert.equal(report.rows[0].present, 0);
  assert.equal((await read('/register?subjectId=1')).rows[0].status, 'absent');
  const mark = (await read('/attendance?subjectId=1'))[0];
  assert.equal(await change({ ...body, present: true }), 409);
  assert.equal(await change({ ...body, present: true, revision: mark.revision, reason: 'Roll number confirmed' }), 200);
  const log = await read('/corrections?subjectId=1&classId=' + row.classId + '&studentId=' + row.id);
  assert.equal(log.length, 2);
  assert.equal(log[0].username, 'teacher');
  const [[raw]] = await db.query('SELECT status, face_verified FROM attendance WHERE subject_id=1');
  assert.equal(raw.status, 'present');
  assert.equal(raw.face_verified, 1);
}

async function importWorkbook(page) {
  const { ZipReader, ZipWriter, Uint8ArrayReader, Uint8ArrayWriter, TextWriter, TextReader } = require('@zip.js/zip.js/index-native.js');
  const dialog = page.locator('#import-dialog');
  await page.getByRole('button', { name: 'Import Excel' }).click();
  const downloading = page.waitForEvent('download');
  await dialog.getByText('Download template').click();
  const bytes = require('node:fs').readFileSync(await (await downloading).path());
  const reader = new ZipReader(new Uint8ArrayReader(bytes), {useWebWorkers:false});
  const writer = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers:false});
  for (const entry of await reader.getEntries()) {
    let xml = await entry.getData(new TextWriter());
    if (entry.filename.endsWith('sheet1.xml')) {
      xml = xml.replace('</sheetData>', '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="inlineStr"><is><t>00123</t></is></c></row></sheetData>');
    }
    await writer.add(entry.filename, new TextReader(xml));
  }
  await reader.close();
  await writer.add('xl/sharedStrings.xml', new TextReader('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Ritu Sen</t></si></sst>'));
  await dialog.locator('input').setInputFiles({ name:'class.xlsx', mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await writer.close()) });
  await dialog.locator('.import-note:not(:empty)').waitFor();
  assert.match(await dialog.locator('.import-note').innerText(), /1 ready to import/);
  await dialog.getByText('00123').waitFor();
  await dialog.getByRole('button', { name:'Import students' }).click();
  await page.locator('#rows').getByText('Ritu Sen').waitFor();
}

async function checkClasses(page, url) {
  const api = async (path,data) => page.request.post(url + path, { data });
  await page.getByRole('button', { name:'New class', exact:true }).click();
  await page.getByLabel('Department').fill('CSE');
  await page.getByLabel('Semester').selectOption('5');
  await page.getByLabel('Section', {exact:true}).fill('A');
  await page.getByRole('button', { name:'Create class' }).click();
  await page.getByRole('dialog').waitFor({ state:'hidden' });
  await page.locator('#cohort option:checked[value="2"]').waitFor({state:'attached'});
  await page.getByRole('link', {name:'Students', exact:true}).click();
  await page.getByRole('heading', {name:'Class roster'}).waitFor();
  await importWorkbook(page);
  const read = async path => (await page.request.get(url + path)).json();
  const roster = await read('/students?cohortId=2');
  assert.equal(roster.length, 1);
  assert.equal(roster[0].roll_no, '00123');
  const subject = (await read('/session')).subjects.find(s => s.cohort_id === 2);
  assert.equal((await read('/register?subjectId=' + subject.id)).rows.length, 1);
  const empty = await read('/report?compare=1&month=' + schoolClock()().date.slice(0,7) + '&subjectId=' + subject.id);
  assert.deepEqual(empty.comparison, []);
  assert.equal((await api('/generate-qr/' + roster[0].id, {subjectId:1})).status(), 404);
  const duplicate = {cohortId:2, preview:false, rows:[{name:'Other',roll_no:'00124'}, {name:'Existing',roll_no:'T-01'}]};
  assert.equal((await api('/import-students',duplicate)).status(), 409);
  assert.equal((await read('/students?cohortId=2')).length, 1);
  const slot = {action:'save',subjectId:subject.id,weekday_no:3,starts:'09:00',ends:'09:30',room:'Annex'};
  assert.equal((await api('/timetable',slot)).status(), 409);
  assert.equal((await api('/timetable',{...slot,room:'C-03'})).status(), 200);
}

async function requestLeave(page, date) {
  await page.getByRole('link', { name: 'Leave', exact: true }).click();
  await page.getByRole('button', { name: 'Request leave' }).click();
  await page.getByLabel('First day').fill(date);
  await page.getByLabel('Last day').fill(date);
  await page.getByLabel('Reason', {exact:true}).fill('College event');
  await page.getByRole('button', { name: 'Submit request' }).click();
  await page.locator('.leave-line').getByText('Pending').waitFor();
}

async function approveLeave(page) {
  await page.getByRole('link', { name: 'Leave', exact: true }).click();
  await page.getByRole('button', { name:'Approve', exact:true }).click();
  await page.getByRole('button', { name:'Approve request' }).click();
  await page.locator('.leave-line').getByText('Approved').waitFor();
}

async function checkBackup(page, url, db, password) {
  const { snapshot, restore, decode } = require('../backup');
  const passphrase = randomBytes(20).toString('hex');
  const endpoint = url + '/admin/private/backup';
  const denied = await page.request.post(endpoint, {data:{adminPassword:'incorrect-password',passphrase}});
  assert.equal(denied.status(), 403);
  await page.getByRole('link', {name:'Overview'}).click();
  await page.getByRole('button', {name:/Database backup/}).click();
  await page.getByLabel('Your administrator password').fill(password);
  await page.getByLabel(/Backup passphrase/).fill(passphrase);
  await page.getByLabel('Repeat passphrase').fill(passphrase);
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name:'Download encrypted ZIP'}).click();
  const data = await decode(require('node:fs').readFileSync(await (await download).path()), passphrase);
  await page.getByRole('button', {name:'Done'}).click();
  assert.deepEqual(data.tables, (await snapshot(db)).tables);
  assert.equal(data.tables.corrections.length, 2);
  assert.ok(data.tables.leave_requests.length > 0);
  assert.equal(process.env.CI, 'true');
  const target = connect({ ...process.env, DB_HOST:'127.0.0.1', DB_PORT:'3307', DB_NAME:'restore_test' });
  try {
    await restore(target, data);
    await checkSchema(target);
    assert.deepEqual((await snapshot(target)).tables, data.tables);
    await assert.rejects(restore(target, data), /empty database/);
  } finally {
    await target.end();
  }
}

async function checkRecovery(page, url, browser, password) {
  const learner = await browser.newPage();
  learner.setDefaultTimeout(10000);
  const username = 'student';
  assert.equal((await learner.request.post(url + '/login', {data:{username,password}})).status(), 200);
  const issue = async target => page.request.post(url + '/admin/private/recovery', { data:{username:target,adminPassword:password} });
  assert.equal((await issue('admin')).status(), 404);
  await page.getByRole('button', {name:/Account recovery/}).click();
  await page.getByLabel('Student or teacher username').fill(username);
  await page.getByLabel('Your administrator password').fill(password);
  await page.getByRole('button',{name:'Issue one-time code'}).click();
  await page.locator('#issued-code').waitFor();
  const code = await page.locator('#issued-code').textContent();
  assert.equal(code.length, 24);
  await page.getByRole('button', {name:'Done'}).click();
  await page.waitForFunction(() => !document.getElementById('issued-code').textContent);
  await learner.goto(url + '/login.html');
  await learner.getByText('Forgot password?').click();
  const updated = randomBytes(20).toString('hex');
  await learner.getByLabel('One-time code').fill(code);
  await learner.getByLabel('New password', {exact:true}).fill(updated);
  await learner.getByLabel('Confirm password').fill(updated);
  await learner.getByRole('button',{name:'Reset password'}).click();
  await learner.getByText(/Password updated/).waitFor();
  assert.equal((await learner.request.get(url + '/session')).status(), 401);
  assert.equal((await learner.request.post(url + '/recover', {data:{code,password}})).status(), 400);
  assert.equal((await learner.request.post(url + '/login', {data:{username,password}})).status(), 401);
  assert.equal((await learner.request.post(url + '/login', {data:{username,password:updated}})).status(), 200);
  await learner.close();
}

// Stop only this disposable server so the installed worker experiences a real outage.
async function checkInstallation(errors) {
  // Chrome disables installation in the incognito contexts used by the other tests.
  // An empty directory argument creates an isolated temporary profile.
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome', viewport: { width: 375, height: 820 }
  });
  const server = createApp({}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  const url = 'http://127.0.0.1:' + port;
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(url + '/login.html');
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated');
    await page.reload();
    assert.ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)));
    const cdp = await page.context().newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    assert.deepEqual(manifest.errors.filter(e => e.critical), []);
    assert.equal(JSON.parse(manifest.data).display, 'standalone');
    assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors, []);
    await snapshot(page, 'signin-mobile');
    await new Promise(resolve => server.close(resolve));
    const response = await page.goto(url + '/');
    assert.equal(response.status(), 503);
    assert.equal(response.fromServiceWorker(), true);
    await page.getByRole('heading', {name:'Register unavailable'}).waitFor();
    assert.equal(await page.locator('input').count(), 0);
    assert.deepEqual(await page.evaluate(() => caches.keys()), []);
    await snapshot(page, 'server-stopped');
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
    await page.getByRole('link', {name:'Try again'}).click();
    await page.getByLabel('Username').waitFor();
    assert.equal(await page.evaluate(async () => (await fetch('/session')).status), 401);
  } finally {
    server.close();
    await context.close();
  }
}

async function checkRosterPreview(page) {
  const button = name => page.getByRole('button', {name, exact:true});
  const editor = page.locator('#editor');
  await page.locator('#cohort').selectOption('1');
  await button('Manage Neha Joshi CS-207').waitFor();
  await snapshot(page, 'students-mobile');
  await button('Manage Neha Joshi CS-207').click();
  await snapshot(page, 'profile-mobile');
  await editor.getByLabel('Full name').fill('Neha Rao');
  await button('Save profile').click();
  await button('Manage Neha Rao CS-207').click();
  await button('Create account').click();
  await editor.getByLabel('Student username').fill('neha.sample');
  assert.equal(await editor.locator('input[type=password]').count(), 0);
  await page.locator('#submit-edit').click();
  await button('Done').click();
  await button('Manage Neha Rao CS-207').click();
  await editor.getByText('neha.sample · Active').waitFor();
  await button('Close editor').click();
  await button('Promote').click();
  await editor.getByRole('combobox', { name:'Destination class', exact:true }).selectOption('3');
  await editor.getByLabel(/CS-207/).check();
  await editor.getByLabel(/I have checked/).check();
  await snapshot(page,'promotion-mobile');
  await button('Confirm promotion').click();
  await button('Done').click();
  await page.locator('#cohort').selectOption('3');
  await button('Manage Neha Rao CS-207').click();
  await button('Transfer student').click();
  await editor.getByRole('combobox', { name:'Destination class', exact:true }).selectOption('2');
  await editor.getByLabel(/I have checked/).check();
  await button('Confirm transfer').click();
  await button('Done').click();
  await page.locator('#cohort').selectOption('2');
  await button('Manage Neha Rao CS-207').waitFor();
}
