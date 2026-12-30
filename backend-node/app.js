const { saveCohort, sessionData, importStudents, leaves, changeLeave } = require('./academics');
const path = require('node:path');
const express = require('express');
const QRCode = require('qrcode');
const { checkAssignment, timetable, changePlan } = require('./timetable');
const { overview, withClass, setClosed, recentClasses, report, latest, history, correctionLog, correct } = require('./classes');
const { installSessions, adminOnly } = require('./auth');
const { Passes, RequestError, studentId, subjectId, studentDetails } = require('./register');

function createApp({ db, clock, face = require('./face'), passes = new Passes(), sessions = installSessions }) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff'
    });
    if (!['localhost', '127.0.0.1'].includes(req.hostname) ||
        (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
      throw new RequestError(403, 'Open the register on this computer.');
    }
    if (req.method === 'POST' && !req.is('application/json')) {
      throw new RequestError(415, 'Expected a JSON request.');
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/vendor/jsQR.js', (req, res) => res.sendFile(require.resolve('jsqr')));

  app.get('/vendor/zip.js', (req, res) => res.sendFile(
    path.join(path.dirname(require.resolve('@zip.js/zip.js/package.json')), 'dist/zip-native.min.js')));
  app.get('/vendor/pdf-lib.js', (req, res) => res.sendFile(require.resolve('pdf-lib/dist/pdf-lib.min.js')));
  sessions(app, db);
  require('./backup').installBackup(app, db, adminOnly);

  app.post('/admin/students', adminOnly, async (req, res) =>
    res.json(await require('./students').manageStudents(db, req.body || {}, clock().date)));

  app.get('/admin/overview', adminOnly, async (req, res) => res.json(await overview(db, req.query.cohortId, clock())));
  app.get('/session', async (req, res) => res.json(await sessionData(db, req.staff, clock().date)));
  app.post('/cohorts', adminOnly, async (req, res) => res.json(await saveCohort(db, req.body || {})));
  app.post('/import-students', adminOnly, async (req, res) => res.json(await importStudents(db, req.body || {})));
  app.get('/timetable', async (req, res) => res.json(await timetable(db, req.staff, req.query.cohortId)));

  app.post('/timetable', adminOnly, async (req, res) => res.json(await changePlan(db, req.body)));

  // Refresh access on each request, including passes issued before reassignment.
  app.use(async (req, res, next) => {
    if (req.staff.role !== 'teacher') return next();
    const value = req.method === 'POST' ? req.body?.subjectId : req.query.subjectId;
    if (value !== undefined) {
      const [[course]] = await db.execute('SELECT teacher_id FROM subjects WHERE id = ?', [subjectId(value)]);
      checkAssignment(req.staff, course);
    }
    next();
  });

  app.get('/leave', async (req, res) => res.json(await leaves(db, req.staff, req.query)));
  app.post('/leave', async (req, res) => res.json(await changeLeave(db, req.staff, req.body || {}, clock())));
  app.get('/eligibility', async (req, res) => res.json(await report(db, req.staff, req.query, true)));
  app.get('/report', async (req, res) => res.json(await report(db, req.staff, req.query)));

  // Everything below this boundary is staff-only, including QR issue and roster reads.
  app.use((req, res, next) => {
    if (!['teacher', 'admin'].includes(req.staff.role)) throw new RequestError(403, 'Staff access required.');
    next();
  });

  app.post('/class-status', async (req, res) => {
    res.json(await setClosed(db, req.staff.id, clock().date, req.body, req.staff));
  });

  app.post('/subjects', adminOnly, async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 80 || /\p{Cc}/u.test(name)) {
      throw new RequestError(400, 'Enter a subject name up to 80 characters.');
    }
    try {
      const [result] = await db.execute('INSERT INTO subjects (name, cohort_id) VALUES (?, ?)', [name, subjectId(req.body.cohortId)]);
      res.status(201).json({ id: result.insertId, name });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'That subject already exists.');
      throw error;
    }
  });

  async function subject(value) {
    const id = subjectId(value);
    const [[row]] = await db.execute('SELECT id FROM subjects WHERE id = ?', [id]);
    if (!row) throw new RequestError(404, 'Subject not found.');
    return id;
  }

  async function student(id, course) {
    const [[row]] = await db.execute(
      'SELECT id, name, roll_no, face_encoding FROM students WHERE id = ?' +
      (course ? ' AND cohort_id = (SELECT cohort_id FROM subjects WHERE id = ?)' : ''), course ? [id, course] : [id]);
    if (!row) throw new RequestError(404, 'Student not found.');
    return row;
  }

  app.post('/add-student', adminOnly, async (req, res) => {
    const { name, roll_no } = studentDetails(req.body || {});
    try {
      const [result] = await db.execute('INSERT INTO students (name, roll_no, cohort_id) VALUES (?, ?, ?)', [name, roll_no, subjectId(req.body.cohortId)]);
      res.status(201).json({ studentId: result.insertId, name, roll_no });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'That roll number already exists.');
      throw error;
    }
  });

  app.get('/students', async (req, res) => {
    const cohort = subjectId(req.query.cohortId ?? 1);
    if (req.staff.role === 'teacher') {
      const [[assigned]] = await db.execute('SELECT id FROM subjects WHERE teacher_id = ? AND cohort_id = ? LIMIT 1', [req.staff.id, cohort]);
      if (!assigned) throw new RequestError(403, 'Ask your administrator to assign a subject.');
    }
    const [rows] = await db.query(`
      SELECT s.id, s.name, s.roll_no, s.created_at, s.face_encoding IS NOT NULL AS registered
        ${req.staff.role === 'admin' ? ', a.username, a.active' : ''}
      FROM students s
        ${req.staff.role === 'admin' ? "LEFT JOIN accounts a ON a.student_id=s.id AND a.role='student'" : ''}
      WHERE s.cohort_id = ? ORDER BY s.name, s.id`, [cohort]);
    res.json(rows);
  });

  app.get('/register', async (req, res) => {
    const { date } = clock();
    const course = await subject(req.query.subjectId);
    const [rows] = await db.execute(`
      SELECT s.id, s.name, s.roll_no, s.face_encoding IS NOT NULL AS registered,
             a.time, IF(c.id IS NULL, COALESCE(a.status, 'pending'), IF(c.present,'present','absent')) AS status,
             d.closed_by IS NOT NULL AS closed, c.id AS revision
      FROM students s
      LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ? AND a.subject_id = ?
      LEFT JOIN class_days d ON d.date = ? AND d.subject_id = ?
      LEFT JOIN class_members m ON m.class_id = d.id AND m.student_id = s.id
      ${latest}
      WHERE (d.closed_by IS NOT NULL AND m.student_id IS NOT NULL)
         OR (d.closed_by IS NULL AND s.cohort_id = (SELECT cohort_id FROM subjects WHERE id = ?))
      ORDER BY s.roll_no, s.id`, [date, course, date, course, course]);
    const [[meeting]] = await db.execute(`
      SELECT LEFT(t.starts,5) AS starts, LEFT(t.ends,5) AS ends, t.room, a.username AS teacher
      FROM timetable t JOIN subjects s ON s.id = t.subject_id
      LEFT JOIN accounts a ON a.id = s.teacher_id
      WHERE t.subject_id = ? AND t.weekday_no = WEEKDAY(?) + 1`, [course, date]);
    res.json({ date, rows, meeting, closed: !!rows[0]?.closed, recent: await recentClasses(db, course, date) });
  });

  app.get('/attendance', async (req, res) => res.json(await history(db, await subject(req.query.subjectId))));
  app.get('/corrections', async (req, res) => res.json(await correctionLog(db, req.query)));
  app.post('/corrections', async (req, res) => res.json(await correct(db, req.staff, req.body || {}, clock())));

  app.post('/register-face', adminOnly, async (req, res) => {
    const id = studentId(req.body?.studentId);
    const row = await student(id);
    const conflict = new RequestError(409, 'This student already has a registered face.');
    if (row.face_encoding != null) throw conflict;
    const encoding = await face.enroll(req.body.image);
    const [result] = await db.execute(
      'UPDATE students SET face_encoding = ? WHERE id = ? AND face_encoding IS NULL', [encoding, id]);
    if (!result.affectedRows) throw conflict;
    res.json({ message: 'Face registered.' });
  });

  app.post('/generate-qr/:studentId', async (req, res) => {
    const course = await subject(req.body?.subjectId);
    const row = await student(studentId(req.params.studentId), course);
    if (!row.face_encoding) throw new RequestError(409, 'Register the student’s face first.');
    const pass = passes.issue(row.id, course, req.sessionKey);
    const qrCode = await QRCode.toDataURL(pass.token, { width: 320, margin: 4 });
    res.json({ qrCode, expiresAt: pass.expiresAt });
  });

  function scannedPass(req) {
    return passes.resolve(req.body?.token, subjectId(req.body?.subjectId), req.sessionKey);
  }

  app.post('/challenge', (req, res) => {
    res.json(passes.challenge(scannedPass(req)));
  });

  app.post('/resolve-qr', async (req, res) => {
    const { name, roll_no } = await student(scannedPass(req).id, subjectId(req.body.subjectId));
    res.json({ name, roll_no });
  });

  app.post('/mark-attendance', async (req, res) => {
    const { token, frames, challengeId } = req.body || {};
    const pass = scannedPass(req);
    const { id } = pass;
    const actions = passes.take(pass, challengeId);
    const row = await student(id, pass.subject);
    if (!row.face_encoding) throw new RequestError(409, 'Register the student’s face first.');
    await face.verify(frames, row.face_encoding, actions);
    // Recheck after inference, which can overlap another scan, expiry or pass replacement.
    passes.consume(token, pass);
    const { date, time } = clock();
    await withClass(db, pass.subject, date, async (conn, day) => {
      if (day?.closed_by) throw new RequestError(409, 'Class closed. Reopen it before scanning.');
      const [[current]] = await conn.execute('SELECT id FROM students WHERE id=? AND cohort_id=(SELECT cohort_id FROM subjects WHERE id=?)', [id, pass.subject]);
      if (!current) throw new RequestError(409, 'Student moved. Refresh the register.');
      try {
        await conn.execute(`
          INSERT INTO attendance (student_id, subject_id, recorded_by, date, time, qr_verified, face_verified, status)
          VALUES (?, ?, ?, ?, ?, 1, 1, 'present')`, [id, pass.subject, req.staff.id, date, time]);
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        // The old client could leave an incomplete record. Only that record can be upgraded.
        const [result] = await conn.execute(`
          UPDATE attendance SET time = ?, recorded_by = ?, qr_verified = 1, face_verified = 1, status = 'present'
          WHERE student_id = ? AND subject_id = ? AND date = ? AND status = 'incomplete'`,
          [time, req.staff.id, id, pass.subject, date]);
        if (!result.affectedRows) throw new RequestError(409, 'Already checked in today.');
      }
    }, req.staff);
    res.json({ name: row.name, roll_no: row.roll_no, date, time, status: 'present' });
  });

  app.use((error, req, res, next) => {
    if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Image is too large.' });
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    console.error('Request failed:', req.method, req.path, error.code || error.name);
    res.status(500).json({ error: 'Request failed. Check the server and try again.' });
  });
  return app;
}

module.exports = { createApp };
