const { Router } = require('express');
const QRCode = require('qrcode');
const { requireSubject, withClass } = require('../classes');
const { RequestError, studentId, subjectId } = require('../register');
const { requireStudent } = require('../students');

function checkInRoutes({ db, clock, face, passes }) {
  const router = Router();

  router.post('/generate-qr/:studentId', async (req, res) => {
    const course = await requireSubject(db, req.body?.subjectId);
    const row = await requireStudent(db, studentId(req.params.studentId), course);
    if (!row.face_encoding) throw new RequestError(409, 'Register the student’s face first.');
    const pass = passes.issue(row.id, course, req.sessionKey);
    const qrCode = await QRCode.toDataURL(pass.token, { width: 320, margin: 4 });
    res.json({ qrCode, expiresAt: pass.expiresAt });
  });

  function scannedPass(req) {
    return passes.resolve(req.body?.token, subjectId(req.body?.subjectId), req.sessionKey);
  }

  router.post('/challenge', (req, res) => {
    res.json(passes.challenge(scannedPass(req)));
  });

  router.post('/resolve-qr', async (req, res) => {
    const pass = scannedPass(req);
    const { name, roll_no } = await requireStudent(db, pass.id, pass.subject);
    res.json({ name, roll_no });
  });

  router.post('/mark-attendance', async (req, res) => {
    const { token, frames, challengeId } = req.body || {};
    const pass = scannedPass(req);
    const { id } = pass;
    const actions = passes.take(pass, challengeId);
    const row = await requireStudent(db, id, pass.subject);
    if (!row.face_encoding) throw new RequestError(409, 'Register the student’s face first.');
    await face.verify(frames, row.face_encoding, actions);
    const { date, time } = clock();
    await withClass(db, pass.subject, date, async (conn, day) => {
      if (day?.closed_by) throw new RequestError(409, 'Class closed. Reopen it before scanning.');
      const [[current]] = await conn.execute('SELECT id FROM students WHERE id=? AND cohort_id=(SELECT cohort_id FROM subjects WHERE id=?)', [id, pass.subject]);
      if (!current) throw new RequestError(409, 'Student moved. Refresh the register.');
      // The class may have closed during the face check. Revalidate the pass
      // after waiting for the class lock and consume it just before the write.
      passes.consume(token, pass);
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

  return router;
}

module.exports = { checkInRoutes };
