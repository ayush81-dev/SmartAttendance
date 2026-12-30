const { RequestError, subjectId } = require('./register');

// Lock just the chosen subject. Camera inference happens before taking this lock.
async function withClass(db, subject, date, work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[course]] = await conn.execute('SELECT id FROM subjects WHERE id = ? FOR UPDATE', [subject]);
    if (!course) throw new RequestError(404, 'Subject not found.');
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

async function setClosed(db, actor, date, body) {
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
    if (body.closed) {
      // Freeze exactly the student IDs seen by this transaction, even if enrollment races the close.
      const [roster] = await conn.execute(`
        SELECT s.id, a.id IS NOT NULL AS present FROM students s LEFT JOIN attendance a
        ON s.id = a.student_id AND a.subject_id = ? AND a.date = ? AND a.status = 'present'`, [subject, date]);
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
  });
}

const marks = `
  FROM class_days d JOIN class_members m ON m.class_id = d.id
  LEFT JOIN attendance a ON a.subject_id = d.subject_id AND a.date = d.date
    AND a.student_id = m.student_id AND a.status = 'present'`;

async function recentClasses(db, subject, date) {
  const [days] = await db.execute(`
    SELECT id, date FROM class_days WHERE subject_id = ? AND date < ? AND closed_by IS NOT NULL
    ORDER BY date DESC LIMIT 5`, [subject, date]);
  if (!days.length) return [];
  const [rows] = await db.query(`
    SELECT d.id, m.student_id, a.id IS NOT NULL AS present ${marks} WHERE d.id IN (?)`, [days.map(d => d.id)]);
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

async function report(db, account, query) {
  const [start, end] = monthRange(query.month);
  const personal = account.role === 'student';
  const field = personal ? 'd.subject_id' : 'm.student_id';
  const scope = personal ? 'm.student_id = ?' : 'd.subject_id = ?';
  const key = personal ? account.student_id : subjectId(query.subjectId);
  const [rows] = await db.execute(`
    SELECT ${field} AS id, d.date, a.time, a.id IS NOT NULL AS present ${marks}
    WHERE d.closed_by IS NOT NULL AND d.date >= ? AND d.date < ? AND ${scope}
    ORDER BY d.date, id`, [start, end, key]);
  const [labels] = await db.query(personal
    ? 'SELECT id, name FROM subjects ORDER BY name'
    : 'SELECT id, name, roll_no FROM students ORDER BY name, id');
  return { rows, labels };
}

module.exports = { withClass, setClosed, recentClasses, monthRange, report };
