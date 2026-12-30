const path = require('node:path');
const express = require('express');
const { installSessions, adminOnly } = require('./auth');
const { installBackup } = require('./backup');
const { Passes, RequestError, subjectId } = require('./register');
const { checkAssignment } = require('./timetable');
const { academicRoutes } = require('./routes/academics');
const { reportRoutes } = require('./routes/reports');
const { studentRoutes } = require('./routes/students');
const { attendanceRoutes } = require('./routes/attendance');
const { checkInRoutes } = require('./routes/check-in');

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
  installBackup(app, db, adminOnly);
  app.use(academicRoutes({ db, clock }));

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
  app.use(reportRoutes({ db, clock }));

  // Everything below this boundary is staff-only, including QR issue and roster reads.
  app.use((req, res, next) => {
    if (!['teacher', 'admin'].includes(req.staff.role)) throw new RequestError(403, 'Staff access required.');
    next();
  });
  app.use(studentRoutes({ db, face }));
  app.use(attendanceRoutes({ db, clock }));
  app.use(checkInRoutes({ db, clock, face, passes }));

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
