const test = require('node:test');
const assert = require('node:assert/strict');
const { IncomingMessage, ServerResponse } = require('node:http');
const { hashPassword, installSessions } = require('../auth');
const { createApp } = require('../app');
const { Passes, RequestError, schoolClock, studentDetails, studentId, subjectId, cohortId } = require('../register');
const { checkSchema } = require('../config/db');

// Exercise Express parsing, routes and error handling without opening a network port.
function post(app, path, body, origin = 'http://localhost', cookie = '') {
  const json = JSON.stringify(body);
  const req = new IncomingMessage(new (require('node:net').Socket)());
  req.method = 'POST';
  req.url = path;
  req.headers = { host: 'localhost', origin, cookie, 'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(json)) };
  req.push(Buffer.from(json));
  req.push(null);
  const res = new ServerResponse(req);
  return new Promise((resolve, reject) => {
    res.end = data => {
      try {
        resolve({ cookie: String(res.getHeader('set-cookie') || '').split(';')[0], status: res.statusCode, data: JSON.parse(String(data)) });
      } catch (error) {
        reject(error);
      }
    };
    app(req, res, reject);
  });
}

function fixture(classDays = []) {
  const calls = [];
  const student = { id: 4, name: 'Student A', roll_no: 'A-01', face_encoding: '[0]' };
  const db = {
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT')) return [[student]];
      return [{ affectedRows: 1 }];
    }
  };
  db.getConnection = async () => ({
    beginTransaction() {}, commit() {}, rollback() {}, release() {},
    execute: (sql, params) => sql.includes('FROM class_days') ? [classDays] : db.execute(sql, params)
  });
  const face = {
    async verify(frames, stored, actions) {
      assert.deepEqual([...actions].sort(), ['eyes', 'mouth']);
      const image = frames[0];
      assert.equal(stored, student.face_encoding);
      if (image !== 'match') throw new RequestError(422, 'No match.');
    }
  };
  const passes = new Passes();
  const clock = () => ({ date: '2026-12-30', time: '09:01:34' });
  const sessions = app => app.use((req, res, next) => {
    req.staff = { id: 5, role: 'admin' };
    req.sessionKey = 'session';
    next();
  });
  const app = createApp({ db, face, passes, clock, sessions });
  return { app, passes, calls, student, db };
}

test('date and time roll over together at midnight in India', () => {
  const clock = schoolClock();
  assert.deepEqual(clock(new Date('2026-12-29T18:29:59Z')), { date: '2026-12-29', time: '23:59:59' });
  assert.deepEqual(clock(new Date('2026-12-29T18:30:00Z')), { date: '2026-12-30', time: '00:00:00' });
});

test('roll numbers are normalized and names may be Unicode', () => {
  assert.deepEqual(studentDetails({ name: '  आशा  सिंह ', roll_no: ' ab-12 ' }), { name: 'आशा सिंह', roll_no: 'AB-12' });
  assert.throws(() => studentDetails({ name: ' ', roll_no: '123' }), RequestError);
  assert.throws(() => studentDetails({ name: 'Student', roll_no: 'x,y' }), RequestError);
});

test('passes are isolated by student, subject and session and expire in five minutes', () => {
  const passes = new Passes();
  const old = passes.issue(1, 2, 'a', 0);
  const other = passes.issue(2, 2, 'a', 0);
  const active = passes.issue(1, 2, 'a', 1);
  assert.throws(() => passes.resolve(old.token, 2, 'a', 2), RequestError);
  assert.equal(passes.resolve(other.token, 2, 'a', 299999).id, 2);
  assert.equal(passes.resolve(active.token, 2, 'a', 300000).id, 1);
  assert.throws(() => passes.resolve(active.token, 1, 'a', 3), RequestError);
  assert.throws(() => passes.resolve(active.token, 2, 'b', 3), RequestError);
  assert.throws(() => passes.resolve(active.token, 2, 'a', 300001), RequestError);
});

test('challenges expire and cannot be replayed or transferred between passes', () => {
  const passes = new Passes();
  const pass = { expiresAt: 90000 };
  const first = passes.challenge(pass, 0);
  assert.throws(() => passes.take(pass, first.id, 45000), RequestError);
  const second = passes.challenge(pass, 45001);
  assert.throws(() => passes.take({}, second.id, 46000), RequestError);
  assert.throws(() => passes.take(pass, first.id, 46000), RequestError);
  assert.deepEqual(passes.take(pass, second.id, 46000), second.actions);
  assert.throws(() => passes.take(pass, second.id, 47000), RequestError);
});

test('staff sessions enforce roles, logout, password resets and expiry', async () => {
  const password = 'test-only-password';
  const account = { id: 7, username: 'staff', role: 'teacher', revision: 1, password_hash: await hashPassword(password) };
  let now = 1000;
  const db = { execute: async (sql, args) => {
    if (sql.includes('WHERE username')) return [[account]];
    return [args[1] === account.revision ? [account] : []];
  } };
  const sessions = (app, store) => installSessions(app, store, () => now);
  const app = createApp({ db, sessions });
  const login = () => post(app, '/login', { username: 'staff', password });
  const send = (path, cookie) => post(app, path, {}, undefined, cookie);
  assert.equal((await send('/add-student')).status, 401);
  assert.equal((await post(app, '/login', { username: 'staff', password: 'wrong-password' })).status, 401);
  const first = await login();
  assert.equal(first.status, 200);
  assert.deepEqual(first.data, { username: 'staff', role: 'teacher' });
  for (const path of ['/subjects', '/add-student', '/register-face']) {
    assert.equal((await send(path, first.cookie)).status, 403);
  }
  await send('/logout', first.cookie);
  assert.equal((await send('/subjects', first.cookie)).status, 401);
  const reset = await login();
  account.revision++;
  assert.equal((await send('/subjects', reset.cookie)).status, 401);
  const expiring = await login();
  now += 8 * 60 * 60_000;
  assert.equal((await send('/add-student', expiring.cookie)).status, 401);
});

test('student sessions cannot reach staff or admin writes in any router', async () => {
  const sessions = app => app.use((req, res, next) => {
    req.staff = { id: 8, role: 'student', student_id: 4 };
    next();
  });
  const app = createApp({ db: {}, sessions });
  for (const path of ['/admin/students', '/cohorts', '/import-students', '/timetable', '/subjects',
    '/add-student', '/register-face', '/class-status', '/corrections', '/generate-qr/4', '/challenge',
    '/resolve-qr', '/mark-attendance']) {
    assert.equal((await post(app, path, { subjectId: 2 })).status, 403, path);
  }
});

test('a teacher loses access to an issued pass when the subject is reassigned', async () => {
  const passes = new Passes();
  const { token } = passes.issue(4, 2, 'session');
  let teacher = 5;
  const db = {
    async execute(sql) {
      if (sql.includes('SELECT teacher_id')) return [[{ teacher_id: teacher }]];
      return [[{ name: 'Student A', roll_no: 'A-01' }]];
    }
  };
  const sessions = app => app.use((req, res, next) => {
    req.staff = { id: 5, role: 'teacher' };
    req.sessionKey = 'session';
    next();
  });
  const app = createApp({ db, passes, sessions });
  const scan = path => post(app, path, { token, subjectId: 2 });
  assert.deepEqual((await scan('/resolve-qr')).data, { name: 'Student A', roll_no: 'A-01' });
  teacher = 9;
  assert.equal((await scan('/resolve-qr')).status, 403);
  assert.equal((await scan('/challenge')).status, 403);
});

test('login throttles repeated requests', async () => {
  const app = createApp({ db: {} });
  for (let i = 0; i < 10; i++) await post(app, '/login', { username: 'teacher' });
  assert.equal((await post(app, '/login', { username: 'teacher' })).status, 429);
});

test('startup checks account, subject and attendance constraints', async () => {
  const indexes = [{ tbl: 'students', cols: 'roll_no' }];
  const db = { query: async () => [indexes] };
  await assert.rejects(checkSchema(db), /attendance/);
  indexes.push({ tbl: 'attendance', cols: 'date,student_id' });
  await assert.rejects(checkSchema(db), /previous daily/);
  indexes.pop();
  indexes.push({ tbl: 'attendance', cols: 'date,student_id,subject_id' },
    { tbl: 'accounts', cols: 'username' }, { tbl: 'class_days', cols: 'date,subject_id' },
    { tbl: 'class_members', cols: 'class_id,student_id' }, { tbl: 'subjects', cols: 'cohort_id,name' },
    { tbl: 'cohorts', cols: 'department,section,semester' }, { tbl: 'leave_requests', cols: 'id' },
    { tbl: 'timetable', cols: 'subject_id,weekday_no' }, { tbl: 'corrections', cols: 'id' });
  await checkSchema(db);
});

test('client flags cannot mark attendance, cross-origin requests are blocked', async () => {
  const { app, calls } = fixture();
  const flags = { studentId: 4, qrVerified: true, faceVerified: true };
  assert.equal((await post(app, '/mark-attendance', flags)).status, 400);
  assert.equal((await post(app, '/add-student', {}, 'https://example.test')).status, 403);
  assert.equal(calls.length, 0);
});

test('the QR contains a renderable image and never returns the stored face', async () => {
  const { app, student } = fixture();
  const response = await post(app, '/generate-qr/4', { subjectId: 3 });
  assert.equal(response.status, 200);
  assert.match(response.data.qrCode, /^data:image\/png;base64,/);
  assert.deepEqual(Object.keys(response.data).sort(), ['expiresAt', 'qrCode']);
  student.face_encoding = null;
  assert.equal((await post(app, '/generate-qr/4', { subjectId: 3 })).status, 409);
});

test('a mismatch does not write or burn the pass, success binds the scanned student', async () => {
  const { app, passes, calls } = fixture();
  const { token } = passes.issue(4, 3, 'session');
  const preview = await post(app, '/resolve-qr', { token, subjectId: 3 });
  assert.deepEqual(preview.data, { name: 'Student A', roll_no: 'A-01' });
  const mark = async image => {
    const body = { subjectId: 3, token };
    const challenge = await post(app, '/challenge', body);
    return post(app, '/mark-attendance', { ...body, studentId: 123, challengeId: challenge.data.id, frames: [image] });
  };
  assert.equal((await mark('mismatch')).status, 422);
  assert.equal(calls.length, 2);
  assert.equal((await mark('match')).status, 200);
  assert.deepEqual(calls.at(-1).params, [4, 3, 5, '2026-12-30', '09:01:34']);
  assert.equal((await mark('match')).status, 400);
});

test('a closed class rejects the scan without wasting the QR pass', async () => {
  const day = { id: 8, closed_by: 5 };
  const { app, passes, calls } = fixture([day]);
  const { token } = passes.issue(4, 3, 'session');
  const body = { token, subjectId: 3 };
  const mark = challengeId => post(app, '/mark-attendance', { ...body, challengeId, frames: ['match'] });
  const first = await post(app, '/challenge', body);
  assert.equal((await mark(first.data.id)).status, 409);
  assert.equal(calls.some(c => c.sql.includes('INSERT INTO attendance')), false);

  day.closed_by = null;
  assert.equal((await mark(first.data.id)).status, 400);
  const retry = await post(app, '/challenge', body);
  assert.equal(retry.status, 200);
  assert.equal((await mark(retry.data.id)).status, 200);
  assert.equal((await post(app, '/challenge', body)).status, 400);
  assert.equal(calls.filter(c => c.sql.includes('INSERT INTO attendance')).length, 1);
});

test('concurrent scans of the same pass produce a single insert', async () => {
  const { app, passes, calls } = fixture();
  const { token } = passes.issue(4, 3, 'session');
  const { data } = await post(app, '/challenge', { token, subjectId: 3 });
  const mark = () => post(app, '/mark-attendance', { token, subjectId: 3, challengeId: data.id, frames: ['match'] });
  const results = await Promise.all([mark(), mark()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  assert.equal(calls.filter(c => c.sql.includes('INSERT')).length, 1);
});

test('a second pass cannot overwrite an existing check-in', async () => {
  const { app, passes, db } = fixture();
  const original = db.execute;
  db.execute = async (sql, args) => {
    if (sql.includes('INSERT')) throw Object.assign(new Error(), { code: 'ER_DUP_ENTRY' });
    if (sql.includes('UPDATE attendance')) return [{ affectedRows: 0 }];
    return original(sql, args);
  };
  const { token } = passes.issue(4, 3, 'session');
  const { data } = await post(app, '/challenge', { token, subjectId: 3 });
  const body = { token, subjectId: 3, challengeId: data.id, frames: ['match'] };
  assert.equal((await post(app, '/mark-attendance', body)).status, 409);
});

test('a registered face cannot be replaced from the enrollment screen', async () => {
  const { app, calls } = fixture();
  assert.equal((await post(app, '/register-face', { studentId: 4 })).status, 409);
  assert.equal(calls.length, 1);
});

test('search and status apply together, CSV escapes quotes and formula starters', async () => {
  const { csv, filterRecords } = await import('../public/records.mjs');
  const rows = [{ name: 'A, "B"', roll_no: 'AA-03', state: 'Present', date: '2026-12-30' }];
  const filters = { search: 'aa-0', status: 'Present', date: '2026-12-30' };
  assert.deepEqual(filterRecords(rows, filters), rows);
  assert.deepEqual(filterRecords(rows, { ...filters, status: 'Pending' }), []);
  assert.equal(csv([[rows[0].name, '=1+1']]), '"A, ""B""","\'=1+1"');
});

test('record IDs share the unsigned integer range and identify the invalid field', () => {
  for (const [parse, message] of [[studentId, /student/], [subjectId, /subject/], [cohortId, /class/]]) {
    assert.equal(parse(1), 1);
    assert.equal(parse('4294967295'), 4294967295);
    for (const value of [null, undefined, true, false, [3], '', '01', 0, -1, 1.5, 4294967296, '4294967296']) {
      assert.throws(() => parse(value), { status: 400, message });
    }
  }
});

test('spreadsheet downloads preserve the UTF-8 marker, line breaks and escaped values', async () => {
  const { csvFile } = await import('../public/records.mjs');
  const file = csvFile([['Name', 'Roll'], ['आशा', '=1+1']]);
  assert.equal(file.type, 'text/csv;charset=utf-8');
  const contents = Buffer.from(await file.arrayBuffer()).toString('utf8');
  assert.equal(contents, '\ufeff"Name","Roll"\r\n"आशा","\'=1+1"');
});
