const { RequestError, studentId, studentDetails, cohortId } = require('./register');
const { withTransaction } = require('./config/db');

async function requireStudent(db, id, course) {
  const [[row]] = await db.execute(
    'SELECT id, name, roll_no, face_encoding FROM students WHERE id = ?' +
    (course ? ' AND cohort_id = (SELECT cohort_id FROM subjects WHERE id = ?)' : ''), course ? [id, course] : [id]);
  if (!row) throw new RequestError(404, 'Student not found.');
  return row;
}

function selection(body) {
  const from = cohortId(body.cohortId);
  if (!Array.isArray(body.students) || !body.students.length || body.students.length > 500) {
    throw new RequestError(400, 'Choose 1–500 students.');
  }
  const ids = body.students.map(row => studentId(row?.id));
  if (new Set(ids).size !== ids.length) throw new RequestError(400, 'Choose each student only once.');
  if (body.action === 'edit' && ids.length === 1) return { from, ids, edit: studentDetails(body) };
  const to = cohortId(body.destination);
  if (from === to || !(body.action === 'promote' || (body.action === 'transfer' && ids.length === 1))) {
    throw new RequestError(400, 'Choose another class or a valid promotion.');
  }
  return { from, to, ids };
}

function checkDestination(action, source, destination) {
  if (!source || !destination) throw new RequestError(409, 'Class unavailable. Reload the roster.');
  if (action === 'promote' && (source.department.toLowerCase() !== destination.department.toLowerCase() ||
      destination.semester !== source.semester + 1)) {
    throw new RequestError(400, 'Promotion requires the next semester in the same department.');
  }
}

async function manageStudents(db, body, date) {
  const { from, to, ids, edit } = selection(body);
  return withTransaction(db, async conn => {
    if (to) {
      const [classes] = await conn.execute('SELECT * FROM cohorts WHERE id IN (?,?) ORDER BY id FOR UPDATE', [from,to]);
      checkDestination(body.action, classes.find(c => c.id === from), classes.find(c => c.id === to));
      // Lock in the same order as register writes. No scan or closure can slip between checks.
      await conn.execute('SELECT id FROM subjects WHERE cohort_id IN (?,?) ORDER BY id FOR UPDATE', [from,to]);
    }
    const [rows] = await conn.query('SELECT id, name, roll_no FROM students WHERE cohort_id=? AND id IN (?) ORDER BY id FOR UPDATE', [from,ids]);
    const selected = new Map(rows.map(row => [row.id, row]));
    if (body.students.some((item, i) => {
      const row = selected.get(ids[i]);
      return !row || row.name !== item.name || row.roll_no !== item.roll_no;
    })) throw new RequestError(409, 'The roster changed. Refresh and review the selection.');
    if (edit) {
      try {
        await conn.execute('UPDATE students SET name=?, roll_no=? WHERE id=?', [edit.name,edit.roll_no,ids[0]]);
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'This roll number is already in use.');
        throw error;
      }
    } else {
      const [[pending]] = await conn.query(`
        SELECT s.name FROM subjects s
        LEFT JOIN class_days d ON d.subject_id=s.id AND d.date=?
        WHERE s.cohort_id=? AND d.closed_by IS NULL AND (
          EXISTS (SELECT 1 FROM attendance a WHERE a.subject_id=s.id AND a.date=? AND a.status='present' AND a.student_id IN (?))
          OR EXISTS (SELECT 1 FROM class_members m WHERE m.class_id=d.id AND m.student_id IN (?)))
        LIMIT 1`, [date,from,date,ids,ids]);
      if (pending) throw new RequestError(409, 'Close today’s ' + pending.name + ' register before moving these students.');
      await conn.query('UPDATE students SET cohort_id=? WHERE id IN (?)', [to,ids]);
    }
    await conn.query("UPDATE accounts SET revision=revision+1 WHERE role='student' AND student_id IN (?)", [ids]);
    return { changed: ids.length };
  });
}

module.exports = { requireStudent, selection, checkDestination, manageStudents };
