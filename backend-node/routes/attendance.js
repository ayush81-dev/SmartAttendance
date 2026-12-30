const { Router } = require('express');
const { adminOnly } = require('../auth');
const { requireSubject, setClosed, recentClasses, latest, history, correctionLog, correct } = require('../classes');
const { RequestError, subjectId } = require('../register');

function attendanceRoutes({ db, clock }) {
  const router = Router();

  router.post('/class-status', async (req, res) => {
    res.json(await setClosed(db, req.staff.id, clock().date, req.body, req.staff));
  });

  router.post('/subjects', adminOnly, async (req, res) => {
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

  router.get('/register', async (req, res) => {
    const { date } = clock();
    const course = await requireSubject(db, req.query.subjectId);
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

  router.get('/attendance', async (req, res) => res.json(await history(db, await requireSubject(db, req.query.subjectId))));
  router.get('/corrections', async (req, res) => res.json(await correctionLog(db, req.query)));
  router.post('/corrections', async (req, res) => res.json(await correct(db, req.staff, req.body || {}, clock())));

  return router;
}

module.exports = { attendanceRoutes };
