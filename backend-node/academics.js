const { RequestError, studentDetails, subjectId } = require('./register');
const { checkAssignment } = require('./timetable');

function cohortDetails(body) {
  const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  const department = clean(body.department);
  const section = clean(body.section).toUpperCase();
  const semester = body.semester;
  if (!department || department.length > 60 || !section || section.length > 20 ||
      !Number.isInteger(semester) || semester < 1 || semester > 16 || /\p{Cc}/u.test(department + section)) {
    throw new RequestError(400, 'Enter a department, semester (1–16) and section.');
  }
  return [department, semester, section];
}

async function transaction(db, work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function saveCohort(db, body) {
  const details = cohortDetails(body);
  return transaction(db, async conn => {
    try {
      if (body.id != null) {
        const id = subjectId(body.id);
        const [result] = await conn.execute('UPDATE cohorts SET department=?, semester=?, section=? WHERE id=?', [...details,id]);
        if (!result.affectedRows) throw new RequestError(404, 'Class not found.');
        return { id };
      }
      const [result] = await conn.execute('INSERT INTO cohorts (department, semester, section) VALUES (?,?,?)', details);
      await conn.execute("INSERT INTO subjects (cohort_id, name) VALUES (?, 'General')", [result.insertId]);
      return { id: result.insertId };
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'This class already exists.');
      throw err;
    }
  });
}

async function sessionData(db, account, date) {
  const student = account.role === 'student';
  const teacher = account.role === 'teacher';
  const profile = { role: account.role, date };
  if (student) {
    const [[person]] = await db.execute('SELECT name, roll_no, cohort_id FROM students WHERE id = ?', [account.student_id]);
    if (!person) throw new RequestError(403, 'Student account is no longer linked.');
    Object.assign(profile, person);
  } else profile.username = account.username;
  const [subjects] = await db.execute('SELECT id, name, cohort_id FROM subjects ' +
    (student ? 'WHERE cohort_id = ?' : teacher ? 'WHERE teacher_id = ?' : '') + ' ORDER BY id',
    student ? [profile.cohort_id] : teacher ? [account.id] : []);
  const ids = [...new Set(subjects.map(s => s.cohort_id))];
  const [cohorts] = ids.length ? await db.query('SELECT * FROM cohorts WHERE id IN (?) ORDER BY department, semester, section', [ids]) : [[]];
  return { ...profile, subjects, cohorts };
}

function normalizeRoster(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw new RequestError(400, 'Choose 1–500 students.');
  const seen = new Set();
  return rows.map((row, i) => {
    try {
      const student = studentDetails(row || {});
      if (seen.has(student.roll_no)) throw new RequestError(400, 'Duplicate roll number ' + student.roll_no);
      seen.add(student.roll_no);
      return student;
    } catch (err) {
      throw new RequestError(400, 'Student ' + (i + 1) + ' · ' + err.message);
    }
  });
}

async function importStudents(db, body) {
  const cohort = subjectId(body.cohortId);
  const rows = normalizeRoster(body.rows);
  const [existing] = await db.query('SELECT roll_no FROM students WHERE roll_no IN (?)', [rows.map(r => r.roll_no)]);
  if (existing.length) throw new RequestError(409, 'Already enrolled · ' + existing.slice(0, 8).map(r => r.roll_no).join(', '));
  if (body.preview === true) return { rows };
  if (body.preview !== false) throw new RequestError(400, 'Confirm the roster before importing.');
  try {
    // A single InnoDB statement prevents a partially imported roster.
    const [result] = await db.query('INSERT INTO students (cohort_id, name, roll_no) VALUES ?',
      [rows.map(r => [cohort, r.name, r.roll_no])]);
    return { added: result.affectedRows };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'A roll number already exists. Review the sheet again.');
    if (err.code === 'ER_NO_REFERENCED_ROW_2') throw new RequestError(404, 'Class not found.');
    throw err;
  }
}

function validDate(date) {
  return typeof date === 'string' && /^20\d\d-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
}

function leaveDetails({ starts, ends, reason }) {
  if (!validDate(starts) || !validDate(ends) || starts > ends) throw new RequestError(400, 'Check the leave dates.');
  if (typeof reason !== 'string' || reason.trim().length < 3 || reason.length > 240 || /\p{Cc}/u.test(reason)) {
    throw new RequestError(400, 'Give a short reason in 3–240 characters.');
  }
  return [starts, ends, reason.trim()];
}

async function leaves(db, account, query) {
  const own = account.role === 'student';
  const [rows] = await db.execute(`
    SELECT l.id, s.name, s.roll_no, l.subject_id, b.name AS subject, l.starts, l.ends, l.reason,
           l.status, l.requested_at, l.decided_at, a.username AS reviewer
    FROM leave_requests l JOIN subjects b ON b.id = l.subject_id
    JOIN students s ON s.id = l.student_id LEFT JOIN accounts a ON a.id = l.decided_by
    WHERE ${own ? 'l.student_id' : 'l.subject_id'} = ?
    ORDER BY l.status = 'pending' DESC, l.id DESC`, [own ? account.student_id : subjectId(query.subjectId)]);
  return rows;
}

async function changeLeave(db, account, body, now) {
  const subject = subjectId(body.subjectId);
  const stamp = now.date + ' ' + now.time;
  return transaction(db, async conn => {
    const [[course]] = await conn.execute('SELECT teacher_id, cohort_id FROM subjects WHERE id=? FOR UPDATE', [subject]);
    if (!course) throw new RequestError(404, 'Subject not found.');
    if (account.role === 'student') {
      if (body.status != null || body.id != null) throw new RequestError(403, 'Staff review required.');
      const [[person]] = await conn.execute('SELECT cohort_id FROM students WHERE id=?', [account.student_id]);
      if (person?.cohort_id !== course.cohort_id) throw new RequestError(403, 'Choose a subject from your class.');
      const [start, end, reason] = leaveDetails(body);
      const [[overlap]] = await conn.execute(`SELECT id FROM leave_requests
        WHERE student_id=? AND subject_id=? AND status <> 'rejected' AND starts <= ? AND ends >= ? LIMIT 1`,
        [account.student_id, subject, end, start]);
      if (overlap) throw new RequestError(409, 'A pending or approved request already covers these dates.');
      await conn.execute(`INSERT INTO leave_requests (student_id, subject_id, starts, ends, reason, requested_at)
        VALUES (?,?,?,?,?,?)`, [account.student_id, subject, start, end, reason, stamp]);
      return { status: 'pending' };
    }
    checkAssignment(account, course);
    if (!['approved','rejected'].includes(body.status)) throw new RequestError(400, 'Choose approve or reject.');
    const [result] = await conn.execute(`UPDATE leave_requests SET status=?, decided_by=?, decided_at=?
      WHERE id=? AND subject_id=? AND status='pending'`, [body.status, account.id, stamp, subjectId(body.id), subject]);
    if (!result.affectedRows) throw new RequestError(409, 'Request unavailable or already reviewed. Refresh the list.');
    return { status: body.status };
  });
}

module.exports = { transaction, cohortDetails, saveCohort, sessionData, normalizeRoster, importStudents, validDate, leaveDetails, leaves, changeLeave };
