const path = require('node:path');
const express = require('express');
const QRCode = require('qrcode');
const { Passes, RequestError, studentId, studentDetails } = require('./register');

function createApp({ db, clock, face = require('./face'), passes = new Passes() }) {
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
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/vendor/jsQR.js', (req, res) => res.sendFile(require.resolve('jsqr')));

  async function student(id) {
    const [[row]] = await db.execute(
      'SELECT id, name, roll_no, face_encoding FROM students WHERE id = ?', [id]);
    if (!row) throw new RequestError(404, 'Student not found.');
    return row;
  }

  app.post('/add-student', async (req, res) => {
    const { name, roll_no } = studentDetails(req.body || {});
    try {
      const [result] = await db.execute('INSERT INTO students (name, roll_no) VALUES (?, ?)', [name, roll_no]);
      res.status(201).json({ studentId: result.insertId, name, roll_no });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'That roll number already exists.');
      throw error;
    }
  });

  app.get('/students', async (req, res) => {
    const [rows] = await db.query(`
      SELECT id, name, roll_no, created_at, face_encoding IS NOT NULL AS registered
      FROM students ORDER BY name, id`);
    res.json(rows);
  });

  app.get('/register', async (req, res) => {
    const { date } = clock();
    const [rows] = await db.execute(`
      SELECT s.id, s.name, s.roll_no, s.face_encoding IS NOT NULL AS registered,
             a.time, COALESCE(a.status, 'pending') AS status
      FROM students s LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ?
      ORDER BY a.time DESC, s.name, s.id`, [date]);
    res.json({ date, rows });
  });

  app.get('/attendance', async (req, res) => {
    const [rows] = await db.query(`
      SELECT a.id, s.name, s.roll_no, a.date, a.time, a.qr_verified, a.face_verified, a.status
      FROM attendance a JOIN students s ON a.student_id = s.id
      ORDER BY a.date DESC, a.time DESC, a.id DESC`);
    res.json(rows);
  });

  app.post('/register-face', async (req, res) => {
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
    const row = await student(studentId(req.params.studentId));
    if (!row.face_encoding) throw new RequestError(409, 'Register the student’s face first.');
    const pass = passes.issue(row.id);
    const qrCode = await QRCode.toDataURL(pass.token, { width: 320, margin: 4 });
    res.json({ qrCode, expiresAt: pass.expiresAt });
  });

  app.post('/resolve-qr', async (req, res) => {
    const { name, roll_no } = await student(passes.resolve(req.body?.token));
    res.json({ name, roll_no });
  });

  app.post('/mark-attendance', async (req, res) => {
    const { token, image } = req.body || {};
    const id = passes.resolve(token);
    const row = await student(id);
    if (!row.face_encoding) throw new RequestError(409, 'Register the student’s face first.');
    await face.verify(image, row.face_encoding);
    // Recheck after inference, which can overlap another scan, expiry or pass replacement.
    passes.consume(token);
    const { date, time } = clock();
    try {
      await db.execute(`
        INSERT INTO attendance (student_id, date, time, qr_verified, face_verified, status)
        VALUES (?, ?, ?, 1, 1, 'present')`, [id, date, time]);
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      // The old client could leave an incomplete record. Only that record can be upgraded.
      const [result] = await db.execute(`
        UPDATE attendance SET time = ?, qr_verified = 1, face_verified = 1, status = 'present'
        WHERE student_id = ? AND date = ? AND status = 'incomplete'`, [time, id, date]);
      if (!result.affectedRows) throw new RequestError(409, 'Already checked in today.');
    }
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
