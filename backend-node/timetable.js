const { RequestError, subjectId } = require('./register');

function checkAssignment(account, subject) {
  if (account.role === 'teacher' && subject?.teacher_id !== account.id) {
    throw new RequestError(403, 'This subject is no longer assigned to you. Reload to see your timetable.');
  }
}

async function timetable(db, account, selected) {
  const cohort = account.role === 'student'
    ? '(SELECT cohort_id FROM students WHERE id = ?)' : '?';
  const scope = account.role === 'student' ? account.student_id : subjectId(selected ?? 1);
  const scoped = account.role === 'teacher';
  const [courses] = await db.execute(`
    SELECT s.id, s.name, s.teacher_id, a.username AS teacher
    FROM subjects s LEFT JOIN accounts a ON a.id = s.teacher_id
    WHERE s.cohort_id = ${cohort} ${scoped ? 'AND s.teacher_id = ?' : ''} ORDER BY s.name`, scoped ? [scope, account.id] : [scope]);
  const [slots] = courses.length ? await db.query(`
    SELECT id, subject_id, weekday_no, LEFT(starts,5) AS starts, LEFT(ends,5) AS ends, room
    FROM timetable WHERE subject_id IN (?) ORDER BY weekday_no, starts`, [courses.map(s => s.id)]) : [[]];
  const [teachers] = account.role === 'admin'
    ? await db.query("SELECT id, username FROM accounts WHERE role = 'teacher' ORDER BY username") : [[]];
  return { courses, slots, teachers };
}

function parseSlot(body) {
  const { weekday_no, starts, ends, room } = body;
  const validTime = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  if (!Number.isInteger(weekday_no) || weekday_no < 1 || weekday_no > 7 ||
      !validTime(starts) || !validTime(ends) || starts >= ends) {
    throw new RequestError(400, 'Choose a weekday and an end time after the start.');
  }
  if (typeof room !== 'string' || room.trim().length > 50 || /\p{Cc}/u.test(room)) {
    throw new RequestError(400, 'Enter a room of up to 50 characters.');
  }
  return [weekday_no, starts, ends, room.trim()];
}

// Serialize edits to avoid concurrent roster and teacher conflicts.
async function changePlan(db, body) {
  const course = subjectId(body?.subjectId);
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [courses] = await conn.query('SELECT id, teacher_id, cohort_id FROM subjects ORDER BY id FOR UPDATE');
    const selected = courses.find(s => s.id === course);
    if (!selected) throw new RequestError(404, 'Subject not found.');
    if (body.action === 'assign') {
      if (selected.teacher_id !== body.previous) throw new RequestError(409, 'Assignment changed. Reload first.');
      if (body.teacherId !== null) {
        const [[teacher]] = await conn.execute("SELECT id FROM accounts WHERE id = ? AND role = 'teacher'", [subjectId(body.teacherId)]);
        if (!teacher) throw new RequestError(400, 'Choose a teacher account.');
        const [[conflict]] = await conn.execute(`
          SELECT other.id FROM timetable own JOIN timetable other
            ON other.weekday_no=own.weekday_no AND other.starts < own.ends AND other.ends > own.starts
          JOIN subjects s ON s.id=other.subject_id
          WHERE own.subject_id=? AND s.id<>? AND s.teacher_id=? LIMIT 1`, [course, course, teacher.id]);
        if (conflict) throw new RequestError(409, 'Teacher already has a class at this time.');
      }
      await conn.execute('UPDATE subjects SET teacher_id = ? WHERE id = ?', [body.teacherId, course]);
    } else {
      const id = body.id == null ? null : subjectId(body.id);
      if (id) {
        const [[slot]] = await conn.execute('SELECT subject_id FROM timetable WHERE id = ?', [id]);
        if (slot?.subject_id !== course) throw new RequestError(409, 'Slot changed. Reload first.');
      }
      if (body.action === 'remove' && id) {
        await conn.execute('DELETE FROM timetable WHERE id = ?', [id]);
      } else if (body.action === 'save') {
        const [day, start, end, room] = parseSlot(body);
        const [[overlap]] = await conn.execute(`
          SELECT t.id FROM timetable t JOIN subjects s ON s.id=t.subject_id
          WHERE t.weekday_no=? AND t.id<>? AND (s.id=? OR
            (t.starts < ? AND t.ends > ? AND (s.cohort_id=? OR s.teacher_id=? OR (?<>'' AND t.room=?))))
          LIMIT 1`, [day, id || 0, course, end, start, selected.cohort_id, selected.teacher_id, room, room]);
        if (overlap) throw new RequestError(409, 'Check for a class, teacher or room conflict, or a second meeting of this subject today.');
        // Replace the slot so an old editor cannot overwrite a newer change.
        if (id) await conn.execute('DELETE FROM timetable WHERE id = ?', [id]);
        await conn.execute('INSERT INTO timetable (subject_id, weekday_no, starts, ends, room) VALUES (?, ?, ?, ?, ?)',
          [course, day, start, end, room]);
      } else throw new RequestError(400, 'Choose a timetable action.');
    }
    await conn.commit();
    return { saved: true };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

module.exports = { checkAssignment, timetable, parseSlot, changePlan };
