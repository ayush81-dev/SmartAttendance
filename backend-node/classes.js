const { RequestError, subjectId, studentId } = require('./register');
const { validDate } = require('./academics');
const { checkAssignment } = require('./timetable');

async function requireSubject(db, value) {
  const id = subjectId(value);
  const [[row]] = await db.execute('SELECT id FROM subjects WHERE id = ?', [id]);
  if (!row) throw new RequestError(404, 'Subject not found.');
  return id;
}

// Lock just the chosen subject. Camera inference happens before taking this lock.
async function withClass(db, subject, date, work, account = {}) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[course]] = await conn.execute('SELECT id, teacher_id FROM subjects WHERE id = ? FOR UPDATE', [subject]);
    if (!course) throw new RequestError(404, 'Subject not found.');
    checkAssignment(account, course);
    const [[day]] = await conn.execute(
      'SELECT id, closed_by FROM class_days WHERE subject_id = ? AND date = ?', [subject, date]);
    const result = await work(conn, day);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

async function setClosed(db, actor, date, body, account) {
  const subject = subjectId(body?.subjectId);
  if (date !== body.date || typeof body.closed !== 'boolean') {
    throw new RequestError(400, 'Refresh the register before changing class status.');
  }
  return withClass(db, subject, date, async (conn, day) => {
    if (Boolean(day?.closed_by) === body.closed) throw new RequestError(409, 'Class status changed. Refresh the register.');
    let id = day?.id;
    if (!id) {
      const [result] = await conn.execute('INSERT INTO class_days (subject_id, date) VALUES (?, ?)', [subject, date]);
      id = result.insertId;
    }
    if (!body.closed) {
      const [[moved]] = await conn.execute(`SELECT m.student_id FROM class_members m JOIN students s ON s.id=m.student_id
        WHERE m.class_id=? AND s.cohort_id<>(SELECT cohort_id FROM subjects WHERE id=?) LIMIT 1`, [id,subject]);
      if (moved) throw new RequestError(409, 'This roster includes transferred students. Make corrections in History.');
      const [[correction]] = await conn.execute('SELECT id FROM corrections WHERE class_id = ? LIMIT 1', [id]);
      if (correction) throw new RequestError(409, 'This class has corrections. Make further changes in History.');
    }
    if (body.closed) {
      // Freeze exactly the student IDs seen by this transaction, even if enrollment races the close.
      const [roster] = await conn.execute(`
        SELECT s.id, a.id IS NOT NULL AS present FROM students s LEFT JOIN attendance a
        ON s.id = a.student_id AND a.subject_id = ? AND a.date = ? AND a.status = 'present'
        WHERE s.cohort_id = (SELECT cohort_id FROM subjects WHERE id = ?)`, [subject, date, subject]);
      const present = roster.filter(row => row.present).length;
      if (!roster.length || roster.length !== body.total || present !== body.present) {
        throw new RequestError(409, 'The roster changed. Refresh and review the new counts.');
      }
      const [previous] = await conn.execute('SELECT student_id FROM class_members WHERE class_id = ?', [id]);
      const existing = new Set(previous.map(row => row.student_id));
      const additions = roster.filter(row => !existing.has(row.id)).map(row => [id, row.id]);
      if (additions.length) await conn.query('INSERT INTO class_members (class_id, student_id) VALUES ?', [additions]);
    }
    await conn.execute('UPDATE class_days SET closed_by = ? WHERE id = ?', [body.closed ? actor : null, id]);
    return { closed: body.closed };
  }, account);
}

// Keep scanner evidence unchanged. Only the latest correction affects the register.
const latest = `
  LEFT JOIN corrections c ON c.id = (
    SELECT MAX(rev.id) FROM corrections rev
    WHERE rev.class_id = m.class_id AND rev.student_id = m.student_id)`;
const effective = "COALESCE(c.present, a.id IS NOT NULL)";
const marks = `
  FROM class_days d JOIN class_members m ON m.class_id = d.id
  LEFT JOIN attendance a ON a.subject_id = d.subject_id AND a.date = d.date
    AND a.student_id = m.student_id AND a.status = 'present' ${latest}`;

async function recentClasses(db, subject, date) {
  const [days] = await db.execute(`
    SELECT id, date FROM class_days WHERE subject_id = ? AND date < ? AND closed_by IS NOT NULL
    ORDER BY date DESC LIMIT 5`, [subject, date]);
  if (!days.length) return [];
  const [rows] = await db.query(`
    SELECT d.id, m.student_id, ${effective} AS present ${marks} WHERE d.id IN (?)`, [days.map(d => d.id)]);
  return days.reverse().map(day => ({
    date: day.date,
    marks: Object.fromEntries(rows.filter(row => row.id === day.id).map(row => [row.student_id, !!row.present]))
  }));
}

function monthRange(month) {
  if (typeof month !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) {
    throw new RequestError(400, 'Choose a month between 2000 and 2099.');
  }
  const [year, number] = month.split('-').map(Number);
  return [month + '-01', new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10)];
}

async function report(db, account, query, exam = false) {
  const [start, end] = exam ? [query.start || '2000-01-01', query.end] : monthRange(query.month);
  if (exam && (!validDate(start) || !validDate(end) || start > end)) {
    throw new RequestError(400, 'Choose a valid attendance period.');
  }
  const leave = exam ? `, EXISTS (SELECT 1 FROM leave_requests l
    WHERE l.student_id=m.student_id AND l.subject_id=d.subject_id
    AND l.status='approved' AND d.date BETWEEN l.starts AND l.ends) AS excused` : '';
  const personal = account.role === 'student';
  const field = personal ? 'd.subject_id' : 'm.student_id';
  const scope = personal ? 'm.student_id = ?' : 'd.subject_id = ?';
  const key = personal ? account.student_id : subjectId(query.subjectId);
  const [rows] = await db.execute(`
    SELECT ${field} AS id, d.date, a.time, c.id IS NOT NULL AS corrected, ${effective} AS present ${leave} ${marks}
    WHERE d.closed_by IS NOT NULL AND d.date >= ? AND d.date ${exam ? '<=' : '<'} ? AND ${scope}
    ORDER BY d.date, id`, [start, end, key]);
  // Keep transferred students and former subjects visible only for periods with their own marks.
  const prior = [...new Set(rows.map(row => row.id))];
  const [labels] = await db.query(personal
    ? `SELECT b.id, IF(b.cohort_id=me.cohort_id, b.name,
          CONCAT(b.name, ' · ', c.department, ' Sem ', c.semester, ' ', c.section)) AS name
       FROM subjects b JOIN cohorts c ON c.id=b.cohort_id JOIN students me ON me.id=?
       WHERE b.cohort_id=me.cohort_id ${prior.length ? 'OR b.id IN (?)' : ''} ORDER BY name, b.id`
    : `SELECT id, name, roll_no FROM students WHERE cohort_id=(SELECT cohort_id FROM subjects WHERE id=?)
       ${prior.length ? 'OR id IN (?)' : ''} ORDER BY name, id`, prior.length ? [key,prior] : [key]);
  if (personal || exam || query.compare !== '1') return { rows, labels };

  // Aggregate only visible subjects in the selected class. No other rosters leave MySQL.
  const teacher = account.role === 'teacher';
  const [comparison] = await db.execute(`
    SELECT s.id, s.name, COUNT(*) AS total, CAST(SUM(${effective}) AS UNSIGNED) AS present
    ${marks} JOIN subjects s ON s.id = d.subject_id
    WHERE d.closed_by IS NOT NULL AND d.date >= ? AND d.date < ?
      AND s.cohort_id = (SELECT cohort_id FROM subjects WHERE id = ?)
      ${teacher ? 'AND s.teacher_id = ?' : ''}
    GROUP BY s.id, s.name ORDER BY s.name`,
  teacher ? [start, end, key, account.id] : [start, end, key]);
  return { rows, labels, comparison };
}

async function history(db, course) {
  // Closed days have an explicit roster. Open and pre-migration days have check-ins only.
  const [rows] = await db.execute(`
    SELECT s.id, s.name, s.roll_no, d.date, a.time, IF(${effective}, 'present', 'absent') AS status,
      d.id AS classId, COALESCE(c.id, 0) AS revision
    ${marks} JOIN students s ON s.id = m.student_id
    WHERE d.subject_id = ? AND d.closed_by IS NOT NULL
    UNION ALL
    SELECT s.id, s.name, s.roll_no, a.date, a.time, a.status, NULL, 0
    FROM attendance a JOIN students s ON s.id = a.student_id
    LEFT JOIN class_days d ON d.subject_id = a.subject_id AND d.date = a.date
    WHERE a.subject_id = ? AND d.closed_by IS NULL
    ORDER BY date DESC, roll_no`, [course, course]);
  return rows;
}

async function correctionLog(db, query) {
  const [rows] = await db.execute(`
    SELECT c.was_present, c.present, c.reason, c.changed_at, a.username
    FROM corrections c JOIN accounts a ON a.id = c.actor_id JOIN class_days d ON d.id = c.class_id
    WHERE d.subject_id = ? AND c.class_id = ? AND c.student_id = ? ORDER BY c.id DESC`,
  [subjectId(query.subjectId), subjectId(query.classId), studentId(query.studentId)]);
  return rows;
}

function correctionDetails(body) {
  const id = studentId(body.studentId);
  const course = subjectId(body.subjectId);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 240 || /\p{Cc}/u.test(reason)) {
    throw new RequestError(400, 'Give a reason in 3–240 characters on one line.');
  }
  if (typeof body.present !== 'boolean' || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
      typeof body.date !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(body.date) ||
      !Number.isFinite(Date.parse(body.date)) || new Date(body.date).toISOString().slice(0,10) !== body.date) {
    throw new RequestError(400, 'Choose a valid class and attendance status.');
  }
  return { id, course, reason };
}

async function correct(db, account, body, now) {
  const { id, course, reason } = correctionDetails(body);
  return withClass(db, course, body.date, async (conn, day) => {
    if (!day?.closed_by || day.id !== body.classId || body.date > now.date) {
      throw new RequestError(409, 'Only closed classes can be corrected. Refresh history.');
    }
    const [[row]] = await conn.execute(`
      SELECT ${effective} AS present, COALESCE(c.id, 0) AS revision ${marks}
      WHERE d.id = ? AND m.student_id = ?`, [day.id, id]);
    if (!row) throw new RequestError(404, 'Student was outside this class roster.');
    if (row.revision !== body.revision || !!row.present === body.present) {
      throw new RequestError(409, 'Mark changed or already saved. Refresh history.');
    }
    const [result] = await conn.execute(`
      INSERT INTO corrections (class_id, student_id, actor_id, was_present, present, reason, changed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, [day.id, id, account.id, row.present, body.present, reason, now.date + ' ' + now.time]);
    return { revision: result.insertId };
  }, account);
}

async function overview(db, cohortId, {date, time}) {
  const cohort = subjectId(cohortId);
  const [[roster]] = await db.execute(`
    SELECT COUNT(*) AS students, COUNT(*) - COUNT(face_encoding) AS missingFaces
    FROM students WHERE cohort_id=?`, [cohort]);
  const [courses] = await db.execute(`
    SELECT s.id, s.name, a.username AS teacher, LEFT(t.starts,5) AS starts, LEFT(t.ends,5) AS ends, t.room,
      (SELECT COUNT(*) FROM leave_requests l WHERE l.subject_id=s.id AND l.status='pending') AS pending,
      (SELECT COUNT(*) FROM attendance x WHERE x.subject_id=s.id AND x.date=? AND x.status='present') AS checkins
    FROM subjects s LEFT JOIN accounts a ON a.id=s.teacher_id
    LEFT JOIN timetable t ON t.subject_id=s.id AND t.weekday_no=WEEKDAY(?) + 1
    WHERE s.cohort_id=? ORDER BY t.starts IS NULL, t.starts, s.name`, [date, date, cohort]);
  // Reuse the report's effective marks, including manual corrections and the closed roster.
  const [closed] = await db.execute(`
    SELECT d.subject_id AS subjectId, d.date, COUNT(*) AS total, CAST(SUM(${effective}) AS UNSIGNED) AS present
    ${marks} JOIN subjects s ON s.id=d.subject_id
    WHERE s.cohort_id=? AND d.closed_by IS NOT NULL AND d.date BETWEEN DATE_SUB(?,INTERVAL 6 DAY) AND ?
    GROUP BY d.subject_id, d.date ORDER BY d.date`, [cohort,date,date]);
  return { ...roster, courses, closed, date, time };
}

module.exports = { requireSubject, overview, withClass, setClosed, recentClasses, monthRange, report, latest, history, correctionLog, correctionDetails, correct };
