// Fictional records for the offline preview only. Nothing leaves the page.
const sampleDate = '2026-12-30';
const students = [
  'Aarav Singh', 'Aditi Rao', 'Ananya Patel', 'Dev Kapoor', 'Isha Roy', 'Kabir Shah',
  'Neha Joshi', 'Pranav Iyer', 'Riya Sharma', 'Rohan Das', 'Sara Mehta', 'Vihaan Kumar',
  'Nitya Verma', 'Arjun Sen', 'Sahil Nair', 'Tara Dutta'
].map((name, i) => ({ id: i + 1, name, roll_no: 'CS-' + (201 + i), registered: i !== 6 }));
const subjects = ['Operating Systems', 'Computer Networks', 'Database Systems']
  .map((name, i) => ({ id: i + 1, name }));
const historyRows = [];
const closedRosters = new Map();
const student = students[2];
let asStudent = false;
const previewStorage = new Map();
previewStorage.getItem = previewStorage.get;
previewStorage.setItem = previewStorage.set;

const navigation = el('navigation').cloneNode(true);
el('switch').onclick = () => {
  asStudent = !asStudent;
  el('switch').textContent = asStudent ? 'View as staff' : 'View as student';
  el('navigation').replaceWith(navigation.cloneNode(true));
  el('subject').replaceChildren();
  start();
};

for (const course of subjects) {
  const dates = [1, 3, 7, 9, 11, 14, 16, 18, 21, 23, 28, 29, 30];
  for (const day of dates) {
    const date = '2026-12-' + String(day).padStart(2, '0');
    for (const person of students) {
      const score = (person.id * 5 + day * 3 + course.id) % 13;
      const present = date === sampleDate
        ? person.registered && (person.id + course.id) % 4 !== 0
        : score >= (person.id === student.id && course.id === 1 ? 8 : (person.id + course.id) % 5);
      const time = ['09', '11', '14'][course.id - 1] + ':' + String(2 + score).padStart(2, '0');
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
  return { labels: asStudent ? subjects : students, rows };
}

function getRegister(course) {
  const closed = closedRosters.has(course);
  const roster = closedRosters.get(course) || students;
  const lessons = historyRows.filter(row => row.course === course);
  const dates = [...new Set(lessons.map(row => row.date))].filter(date => date < sampleDate);
  const recent = dates.slice(-5).map(date => ({
    date, marks: Object.fromEntries(lessons.filter(row => row.date === date).map(row => [row.student, row.present]))
  }));
  const rows = roster.map(person => {
    const mark = lessons.find(row => row.student === person.id && row.date === sampleDate);
    return { ...person, status: mark?.present ? 'present' : 'pending', time: mark?.time };
  });
  return { date: sampleDate, rows, recent, closed };
}

async function request(path, body) {
  const [endpoint, query] = path.split('?');
  const params = new URLSearchParams(query);
  const course = Number(body?.subjectId ?? params.get('subjectId'));
  switch (endpoint) {
    case '/session':
      return asStudent ? { ...student, role: 'student', date: sampleDate }
        : { username: 'A. Mehta', role: 'admin', subjects, date: sampleDate };
    case '/register': return getRegister(course);
    case '/report': return getReport(course, params.get('month'));
    case '/students': return [...students].sort((a, b) => a.name.localeCompare(b.name));
    case '/attendance':
      return historyRows.filter(row => row.course === course && row.present)
        .map(row => ({ ...students[row.student - 1], ...row, status: 'present' }))
        .sort((a, b) => b.date.localeCompare(a.date) || b.time.localeCompare(a.time));
    case '/class-status':
      if (body.closed) {
        closedRosters.set(course, [...students]);
        for (const person of students) {
          if (!historyRows.some(r => r.student === person.id && r.course === course && r.date === sampleDate)) {
            historyRows.push({ student: person.id, course, date: sampleDate, present: false, time: null });
          }
        }
      } else closedRosters.delete(course);
      return;
    case '/subjects': {
      const name = body.name.trim();
      if (!name || subjects.some(s => s.name.toLowerCase() === name.toLowerCase())) {
        throw new Error('Enter a unique subject name.');
      }
      const result = { name, id: subjects.length + 1 };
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
    students.push({ id: students.length + 1, name, roll_no, registered: false });
    dialog.close();
    refresh();
  };
  const explain = () => open(false);
  el('scan').onclick = explain;
  return { pass: explain, enroll: explain };
}
