// Fictional records for the offline preview only. Nothing leaves the page.
const sampleDate = '2026-12-30';
const sampleClasses = [{ id: 1, department: 'CSE', semester: 5, section: 'A' }, { id: 2, department: 'ECE', semester: 3, section: 'B' },
  { id: 3, department: 'CSE', semester: 6, section: 'A' }];
const students = [
  'Aarav Singh', 'Aditi Rao', 'Ananya Patel', 'Dev Kapoor', 'Isha Roy', 'Kabir Shah',
  'Neha Joshi', 'Pranav Iyer', 'Riya Sharma', 'Rohan Das', 'Sara Mehta', 'Vihaan Kumar',
  'Nitya Verma', 'Arjun Sen', 'Sahil Nair', 'Tara Dutta'
].map((name, i) => ({ id: i + 1, cohort_id: 1, name, roll_no: 'CS-' + (201 + i), registered: i !== 6 }));
const subjects = ['Operating Systems', 'Computer Networks', 'Database Systems']
  .map((name, i) => ({ id: i + 1, cohort_id: 1, name, teacher_id: i + 1 }));
const faculty = ['k.sharma', 's.iyer', 'r.das'].map((username, i) => ({ id: i + 1, username }));
const slots = [[1,1],[1,2],[2,3],[3,1],[3,2],[3,3],[4,1],[4,3],[5,2]].map(([weekday_no, subject_id], i) => ({
  weekday_no, subject_id, id: i + 1, starts: ['09:00','11:00','14:00'][subject_id - 1],
  ends: ['10:00','12:00','15:00'][subject_id - 1], room: ['B-204','Lab 3','A-102'][subject_id - 1]
}));
let nextSlot = slots.length + 1;
const revisions = [];
const sampleLeaves = [];
const sampleClass = id => subjects.find(s => s.id === id)?.cohort_id;
const sampleRoster = course => students.filter(s => s.cohort_id === sampleClass(course));
function samplePlan(body, group = 1) {
  if (!body) return {
    courses: subjects.filter(s => s.cohort_id === group).map(s => ({ ...s, teacher: faculty.find(t => t.id === s.teacher_id)?.username })),
    teachers: faculty,
    slots: slots.filter(s => sampleClass(s.subject_id) === group).sort((a,b) => a.weekday_no - b.weekday_no || a.starts.localeCompare(b.starts))
  };
  if (body.action === 'assign') {
    const other = slots.filter(s => s.subject_id !== body.subjectId &&
      subjects.find(c => c.id === s.subject_id).teacher_id === body.teacherId);
    if (body.teacherId && slots.some(s => s.subject_id === body.subjectId && other.some(t =>
      t.weekday_no === s.weekday_no && t.starts < s.ends && t.ends > s.starts))) {
      throw new Error('Teacher already has a class at this time.');
    }
    subjects.find(s => s.id === body.subjectId).teacher_id = body.teacherId;
    return;
  }
  const index = slots.findIndex(s => s.id === body.id);
  const { weekday_no, starts, ends, room, subjectId } = body;
  if (body.action === 'save') {
    if (starts >= ends) throw new Error('Choose an end time after the start.');
    const course = subjects.find(c => c.id === subjectId);
    const conflict = slots.some(s => {
      if (s.id === body.id || s.weekday_no !== weekday_no) return false;
      if (s.subject_id === subjectId) return true;
      if (s.starts >= ends || s.ends <= starts) return false;
      const other = subjects.find(c => c.id === s.subject_id);
      return course.cohort_id === other.cohort_id || (room && room.toLowerCase() === s.room.toLowerCase()) ||
        (course.teacher_id && course.teacher_id === other.teacher_id);
    });
    if (conflict) throw new Error('Check the class, teacher and room for overlapping times.');
    slots.push({ id: nextSlot++, subject_id: subjectId, weekday_no, starts, ends, room });
  }
  if (index >= 0) slots.splice(index, 1);
}
const historyRows = [];
const closedRosters = new Map();
const student = students[2];
student.username = 'ananya';
student.active = 1;
let asStudent = false;
const previewStorage = new Map();
previewStorage.getItem = previewStorage.get;
previewStorage.setItem = previewStorage.set;

const navigation = el('navigation').cloneNode(true);
el('switch').onclick = () => {
  if (!asStudent && !student.active) {
    notice('Sample account suspended', 'Resume access for ' + student.name + ' or reload the preview.');
    return;
  }
  asStudent = !asStudent;
  el('switch').textContent = asStudent ? 'View as staff' : 'View as student';
  el('navigation').replaceWith(navigation.cloneNode(true));
  el('subject').replaceChildren();
  start();
};

subjects.push({ id: 4, name: 'Digital Electronics', cohort_id: 2, teacher_id: null });
subjects.push({ id: 5, name: 'General', cohort_id: 3, teacher_id: null });
for (const [i, name] of ['Zoya Khan','Akhil Das','Harsh Jha','Ira Roy'].entries()) {
  students.push({ id: students.length + 1, cohort_id: 2, name, roll_no: 'EC-' + (101 + i), registered: true });
}
for (const course of subjects) {
  const dates = [1, 3, 7, 9, 11, 14, 16, 18, 21, 23, 28, 29, 30];
  for (const day of dates) {
    const date = '2026-12-' + String(day).padStart(2, '0');
    for (const person of sampleRoster(course.id)) {
      const score = (person.id * 5 + day * 3 + course.id) % 13;
      const present = date === sampleDate
        ? person.registered && (person.id + course.id) % 4 !== 0
        : score >= (person.id === student.id && course.id === 1 ? 8 : (person.id + course.id) % 5);
      const time = ['09', '11', '14', '12'][course.id - 1] + ':' + String(2 + score).padStart(2, '0');
      historyRows.push({ student: person.id, course: course.id, date, present, time: present ? time : null });
    }
  }
}

function getReport(course, month) {
  const rows = historyRows.filter(row => row.date.startsWith(month) &&
    (asStudent ? row.student === student.id : row.course === course) &&
    (row.date !== sampleDate || closedRosters.has(row.course)))
    .map(row => ({ ...row, id: asStudent ? row.course : row.student }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const prior = new Set(rows.map(row => row.id));
  const labels = asStudent ? subjects.filter(s => s.cohort_id === student.cohort_id || prior.has(s.id)).map(s =>
    s.cohort_id === student.cohort_id ? s : { ...s, name:s.name + ' · ' + className(sampleClasses[s.cohort_id - 1]) })
    : students.filter(s => s.cohort_id === sampleClass(course) || prior.has(s.id));
  return { labels, rows };
}

function getRegister(course) {
  const closed = closedRosters.has(course);
  const roster = closedRosters.get(course) || sampleRoster(course);
  const lessons = historyRows.filter(row => row.course === course);
  const dates = [...new Set(lessons.map(row => row.date))].filter(date => date < sampleDate);
  const recent = dates.slice(-5).map(date => ({
    date, marks: Object.fromEntries(lessons.filter(row => row.date === date).map(row => [row.student, row.present]))
  }));
  const rows = roster.map(person => {
    const mark = lessons.find(row => row.student === person.id && row.date === sampleDate);
    return { ...person, status: mark?.present ? 'present' : 'pending', time: mark?.time, revision: mark?.revision };
  });
  const slot = slots.find(s => s.subject_id === course && s.weekday_no === 3);
  const meeting = slot && { ...slot, teacher: samplePlan(null, sampleClass(course)).courses.find(s => s.id === course).teacher };
  return { date: sampleDate, rows, recent, closed, meeting };
}

async function request(path, body) {
  const [endpoint, query] = path.split('?');
  const params = new URLSearchParams(query);
  const course = Number(body?.subjectId ?? params.get('subjectId'));
  switch (endpoint) {
    case '/admin/private/student-access': {
      const person = students.find(p => p.id === body.student.id);
      const user = body.username.toLowerCase();
      if (body.action === 'create') {
        if (!/^[a-z0-9_.-]{3,50}$/.test(user) || students.some(p => p.username === user)) throw new Error('Choose a unique username of 3–50 characters.');
        person.username = user;
      }
      person.active = body.action === 'suspend' ? 0 : 1;
      return { active:person.active };
    }
    case '/admin/students': {
      const ids = new Set(body.students.map(p => p.id));
      const people = students.filter(p => ids.has(p.id) && p.cohort_id === body.cohortId);
      if (people.length !== ids.size) throw new Error('Refresh the roster.');
      if (body.action === 'edit') {
        const name = body.name.trim().replace(/\s+/g, ' ');
        const roll = body.roll_no.trim().toUpperCase();
        if (!name || !/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(roll) ||
            students.some(p => p !== people[0] && p.roll_no === roll)) throw new Error('Check the name and unique roll number.');
        Object.assign(people[0], { name, roll_no:roll });
      } else {
        const open = historyRows.find(r => ids.has(r.student) && r.date === sampleDate && r.present &&
          sampleClass(r.course) === body.cohortId && !closedRosters.has(r.course));
        if (open) throw new Error('Close today’s ' + subjects.find(s => s.id === open.course).name + ' register first.');
        for (const person of people) person.cohort_id = body.destination;
      }
      return { changed:people.length };
    }
    case '/admin/overview': {
      const group = Number(params.get('cohortId'));
      const roster = students.filter(s => s.cohort_id === group);
      const plan = samplePlan(null, group);
      const closed = [];
      const courses = plan.courses.map(course => {
        const slot = plan.slots.find(s => s.subject_id === course.id && s.weekday_no === 3);
        const records = historyRows.filter(r => r.course === course.id && r.date >= '2026-12-24');
        for (const date of new Set(records.map(r => r.date))) {
          if (date === sampleDate && !closedRosters.has(course.id)) continue;
          const rows = records.filter(r => r.date === date);
          closed.push({ date, subjectId: course.id, total: rows.length, present: rows.filter(r => r.present).length });
        }
        return { ...slot, ...course,
          pending: sampleLeaves.filter(l => l.subject_id === course.id && l.status === 'pending').length,
          checkins: records.filter(r => r.date === sampleDate && r.present).length };
      });
      return { sample:true, date:sampleDate, time:'15:30:00', students:roster.length,
        missingFaces:roster.filter(s => !s.registered).length, courses, closed };
    }
    case '/session':
      return asStudent ? { ...student, role: 'student', date: sampleDate, cohorts: [sampleClasses[student.cohort_id-1]], subjects: subjects.filter(s => s.cohort_id === student.cohort_id) }
        : { sample:true, username: 'A. Mehta', role: 'admin', subjects: [...subjects], cohorts: sampleClasses, date: sampleDate };
    case '/timetable': return samplePlan(body, Number(params.get('cohortId') || 1));
    case '/cohorts': {
      const id = body.id || sampleClasses.length + 1;
      const group = { ...body, id, department: body.department.trim(), section: body.section.trim().toUpperCase() };
      if (!group.department || !group.section || sampleClasses.some(c => c.id !== id && className(c).toLowerCase() === className(group).toLowerCase())) {
        throw new Error('Enter unique class details.');
      }
      sampleClasses[id - 1] = group;
      if (!body.id) subjects.push({ id: subjects.length + 1, cohort_id: id, name: 'General', teacher_id: null });
      return { id };
    }
    case '/corrections': {
      if (!body) return revisions.filter(item => item.course === course &&
        item.student === Number(params.get('studentId')) && item.date === params.get('classId'));
      const mark = historyRows.find(r => r.course === course && r.date === body.date && r.student === body.studentId);
      revisions.unshift({ course, date: mark.date, student: mark.student, reason: body.reason, present: body.present,
        username: 'A. Mehta', changed_at: sampleDate + ' 15:30:00' });
      mark.present = body.present;
      mark.corrected = true;
      mark.revision = revisions.length;
      return;
    }
    case '/register': return getRegister(course);
    case '/report': {
      const month = params.get('month');
      const result = getReport(course, month);
      if (!asStudent && params.get('compare') === '1') {
        result.comparison = subjects.filter(s => s.cohort_id === sampleClass(course)).map(s => {
          const rows = getReport(s.id, month).rows;
          return { id: s.id, name: s.name, total: rows.length, present: rows.filter(r => r.present).length };
        }).filter(s => s.total);
      }
      return result;
    }
    case '/import-students': {
      const rolls = new Set(students.map(s => s.roll_no));
      const rows = body.rows.map(row => {
        const name = row.name?.trim();
        const roll_no = row.roll_no?.trim().toUpperCase();
        if (!name || name.length > 100 || !roll_no || !/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(roll_no) || rolls.has(roll_no)) {
          throw new Error('Check names and duplicate or invalid roll numbers.');
        }
        rolls.add(roll_no);
        return { name, roll_no };
      });
      if (body.preview) return { rows };
      for (const row of rows) students.push({ ...row, id: students.length + 1, cohort_id: Number(body.cohortId), registered: false });
      return { added: rows.length };
    }
    case '/leave': {
      if (!body) return sampleLeaves.filter(l => asStudent || l.subject_id === course);
      if (asStudent) {
        if (body.starts > body.ends || body.reason.trim().length < 3) throw new Error('Check leave dates and reason.');
        if (sampleLeaves.some(l => l.subject_id === course && l.status !== 'rejected' &&
            l.starts <= body.ends && l.ends >= body.starts)) throw new Error('Dates overlap an existing request.');
        sampleLeaves.unshift({ ...body, id: sampleLeaves.length + 1, name: student.name, roll_no: student.roll_no,
          subject_id: course, subject: subjects.find(s => s.id === course).name, status: 'pending' });
      } else {
        const item = sampleLeaves.find(l => l.id === body.id);
        Object.assign(item, { status: body.status, reviewer: 'A. Mehta', decided_at: sampleDate });
      }
      return;
    }
    case '/eligibility': {
      const data = getReport(course, '');
      data.rows = data.rows.filter(r => r.date >= params.get('start') && r.date <= params.get('end'))
        .map(r => ({ ...r, excused: r.student === student.id && sampleLeaves.some(l =>
          l.subject_id === r.course && l.status === 'approved' && l.starts <= r.date && l.ends >= r.date) }));
      return data;
    }
    case '/students': return students.filter(s => s.cohort_id === Number(params.get('cohortId'))).sort((a, b) => a.name.localeCompare(b.name));
    case '/attendance':
      return historyRows.filter(row => row.course === course &&
        (row.present || row.date !== sampleDate || closedRosters.has(course)))
        .map(row => ({ ...students[row.student - 1], ...row, status: row.present ? 'present' : 'absent',
          revision: row.revision || 0, classId: row.date === sampleDate && !closedRosters.has(course) ? null : row.date }))
        .sort((a, b) => b.date.localeCompare(a.date) || a.student - b.student);
    case '/class-status':
      if (body.closed) {
        closedRosters.set(course, sampleRoster(course));
        for (const person of sampleRoster(course)) {
          if (!historyRows.some(r => r.student === person.id && r.course === course && r.date === sampleDate)) {
            historyRows.push({ student: person.id, course, date: sampleDate, present: false, time: null });
          }
        }
      } else {
        if (closedRosters.get(course)?.some(p => p.cohort_id !== sampleClass(course))) throw new Error('Roster changed. Use History for corrections.');
        closedRosters.delete(course);
      }
      return;
    case '/subjects': {
      const name = body.name.trim();
      if (!name || subjects.some(s => s.cohort_id === Number(body.cohortId) && s.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('Enter a unique subject name.');
      }
      const result = { name, id: subjects.length + 1, cohort_id: Number(body.cohortId), teacher_id: null };
      subjects.push(result);
      return result;
    }
    default: throw new Error('This action needs the local app.');
  }
}

function setupCheckIn(refresh) {
  const dialog = document.querySelector('dialog');
  const form = el('details');
  el('close').onclick = () => dialog.close();
  function open(add) {
    form.hidden = !add;
    form.reset();
    el('feedback').textContent = '';
    el('dialog-title').textContent = add ? 'Add sample student' : 'Camera off in preview';
    el('hint').textContent = add ? 'Use fictional details only. Reload to reset the sample.'
      : 'QR passes and face verification require the local app. This preview never opens your camera.';
    dialog.showModal();
  }
  el('add').onclick = () => open(true);
  form.onsubmit = event => {
    event.preventDefault();
    const fields = new FormData(form);
    const name = fields.get('name').trim();
    const roll_no = fields.get('roll_no').trim().toUpperCase();
    if (!name || !roll_no || students.some(s => s.roll_no === roll_no)) {
      el('feedback').textContent = 'Enter a name and a unique roll number.';
      return;
    }
    students.push({ id: students.length + 1, cohort_id: Number(el('cohort').value), name, roll_no, registered: false });
    dialog.close();
    refresh();
  };
  const explain = () => open(false);
  el('scan').onclick = explain;
  return { pass: explain, enroll: explain };
}
