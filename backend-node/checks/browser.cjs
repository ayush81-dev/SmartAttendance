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
      await page.getByLabel('Password').fill(password);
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
    await button('Sign out').click();
    await page.getByLabel('Username').waitFor();
    await seedLayout(db);
    await signIn('admin');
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
    await checkPreview(browser, errors);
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
  await page.getByText('View as staff').click();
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
  await page.getByRole('link', { name: 'Timetable' }).click();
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
