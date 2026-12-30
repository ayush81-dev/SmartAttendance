const { Router } = require('express');
const { adminOnly } = require('../auth');
const { RequestError, studentDetails, studentId, subjectId } = require('../register');
const { requireStudent } = require('../students');

function studentRoutes({ db, face }) {
  const router = Router();

  router.post('/add-student', adminOnly, async (req, res) => {
    const { name, roll_no } = studentDetails(req.body || {});
    try {
      const [result] = await db.execute('INSERT INTO students (name, roll_no, cohort_id) VALUES (?, ?, ?)', [name, roll_no, subjectId(req.body.cohortId)]);
      res.status(201).json({ studentId: result.insertId, name, roll_no });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'That roll number already exists.');
      throw error;
    }
  });

  router.get('/students', async (req, res) => {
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

  router.post('/register-face', adminOnly, async (req, res) => {
    const id = studentId(req.body?.studentId);
    const row = await requireStudent(db, id);
    const conflict = new RequestError(409, 'This student already has a registered face.');
    if (row.face_encoding != null) throw conflict;
    const encoding = await face.enroll(req.body.image);
    const [result] = await db.execute(
      'UPDATE students SET face_encoding = ? WHERE id = ? AND face_encoding IS NULL', [encoding, id]);
    if (!result.affectedRows) throw conflict;
    res.json({ message: 'Face registered.' });
  });

  return router;
}

module.exports = { studentRoutes };
