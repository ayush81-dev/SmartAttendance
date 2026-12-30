const test = require('node:test');
const assert = require('node:assert/strict');
const { IncomingMessage, ServerResponse } = require('node:http');
const { createApp } = require('../app');
const { Passes, RequestError, schoolClock, studentDetails, studentId } = require('../register');
const { checkSchema } = require('../config/db');

// Exercise Express parsing, routes and error handling without opening a network port.
function post(app, path, body, origin = 'http://localhost') {
  const json = JSON.stringify(body);
  const req = new IncomingMessage(new (require('node:net').Socket)());
  req.method = 'POST';
  req.url = path;
  req.headers = { host: 'localhost', origin, 'content-type': 'application/json',
    'content-length': String(Buffer.byteLength(json)) };
  req.push(Buffer.from(json));
  req.push(null);
  const res = new ServerResponse(req);
  return new Promise((resolve, reject) => {
    res.end = data => {
      try {
        resolve({ status: res.statusCode, data: JSON.parse(String(data)) });
      } catch (error) {
        reject(error);
      }
    };
    app(req, res, reject);
  });
}

function fixture() {
  const calls = [];
  const student = { id: 4, name: 'Student A', roll_no: 'A-01', face_encoding: '[0]' };
  const db = {
    async execute(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT')) return [[student]];
      return [{ affectedRows: 1 }];
    }
  };
  const face = {
    async verify(image, stored) {
      assert.equal(stored, student.face_encoding);
      if (image !== 'match') throw new RequestError(422, 'No match.');
    }
  };
  const passes = new Passes();
  const clock = () => ({ date: '2026-12-30', time: '09:01:34' });
  const app = createApp({ db, face, passes, clock });
  return { app, passes, calls, student, db };
}

test('date and time roll over together at midnight in India', () => {
  const clock = schoolClock();
  assert.deepEqual(clock(new Date('2026-12-29T18:29:59Z')), { date: '2026-12-29', time: '23:59:59' });
  assert.deepEqual(clock(new Date('2026-12-29T18:30:00Z')), { date: '2026-12-30', time: '00:00:00' });
});

test('roll numbers are normalized, names may be Unicode, IDs must be integers', () => {
  assert.deepEqual(studentDetails({ name: '  आशा  सिंह ', roll_no: ' ab-12 ' }), { name: 'आशा सिंह', roll_no: 'AB-12' });
  assert.throws(() => studentDetails({ name: ' ', roll_no: '123' }), RequestError);
  assert.throws(() => studentDetails({ name: 'Student', roll_no: 'x,y' }), RequestError);
  for (const invalid of [true, 1.5, -2, 0, '', '01', [1], '4294967296']) {
    assert.throws(() => studentId(invalid), RequestError);
  }
});

test('passes expire after five minutes and replacing one leaves other students alone', () => {
  const passes = new Passes();
  const old = passes.issue(1, 0);
  const other = passes.issue(2, 0);
  const active = passes.issue(1, 1);
  assert.throws(() => passes.resolve(old.token, 2), RequestError);
  assert.equal(passes.resolve(other.token, 299999), 2);
  assert.equal(passes.resolve(active.token, 300000), 1);
  assert.throws(() => passes.resolve(active.token, 300001), RequestError);
});

test('startup requires both database uniqueness guarantees', async () => {
  const indexes = [{ tbl: 'students', cols: 'roll_no' }];
  const db = { query: async () => [indexes] };
  await assert.rejects(checkSchema(db), /attendance/);
  indexes.push({ tbl: 'attendance', cols: 'date,student_id' });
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
  const response = await post(app, '/generate-qr/4', {});
  assert.equal(response.status, 200);
  assert.match(response.data.qrCode, /^data:image\/png;base64,/);
  assert.deepEqual(Object.keys(response.data).sort(), ['expiresAt', 'qrCode']);
  student.face_encoding = null;
  assert.equal((await post(app, '/generate-qr/4', {})).status, 409);
});

test('a mismatch does not write or burn the pass, success binds the scanned student', async () => {
  const { app, passes, calls } = fixture();
  const { token } = passes.issue(4);
  const preview = await post(app, '/resolve-qr', { token });
  assert.deepEqual(preview.data, { name: 'Student A', roll_no: 'A-01' });
  const mark = image => post(app, '/mark-attendance', { studentId: 123, token, image });
  assert.equal((await mark('mismatch')).status, 422);
  assert.equal(calls.length, 2);
  assert.equal((await mark('match')).status, 200);
  assert.deepEqual(calls.at(-1).params, [4, '2026-12-30', '09:01:34']);
  assert.equal((await mark('match')).status, 400);
});

test('concurrent scans of the same pass produce a single insert', async () => {
  const { app, passes, calls } = fixture();
  const { token } = passes.issue(4);
  const mark = () => post(app, '/mark-attendance', { token, image: 'match' });
  const results = await Promise.all([mark(), mark()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 400]);
  assert.equal(calls.filter(c => c.sql.includes('INSERT')).length, 1);
});

test('a second pass cannot overwrite an existing check-in', async () => {
  const { app, passes, db } = fixture();
  const original = db.execute;
  db.execute = async (sql, args) => {
    if (sql.includes('INSERT')) throw Object.assign(new Error(), { code: 'ER_DUP_ENTRY' });
    if (sql.includes('UPDATE')) return [{ affectedRows: 0 }];
    return original(sql, args);
  };
  const { token } = passes.issue(4);
  assert.equal((await post(app, '/mark-attendance', { token, image: 'match' })).status, 409);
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
