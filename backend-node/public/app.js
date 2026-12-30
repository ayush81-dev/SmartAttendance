import { manageStudent, moveStudents } from './students.js';
import { request } from './api.js';
import { filterRecords, csv } from './records.mjs';
import { setupCheckIn } from './check-in.js';
import { el, node, icon, formatDate, saveFile } from './ui.js';
import { setupNotifications } from './notifications.js';
import { showReport } from './reports.js';
import { showPlan, reviewMark, edit, field, input, pick } from './planning.js';
import { importRoster } from './roster-import.js';
import { showClassHeading, showDashboard } from './dashboard.js';
import { showLeaves, showEligibility } from './academics.js';

const views = {
  overview: { title: 'Overview', path: '/admin/overview' },
  leave: { title: 'Leave requests', path: '/leave' },
  eligibility: { title: 'Exam eligibility', path: '/eligibility' },
  timetable: { title: 'Timetable', path: '/timetable' },
  today: { title: 'Daily register', path: '/register' },
  students: { title: 'Students', path: '/students' },
  history: { title: 'Attendance history', path: '/attendance' },
  reports: { title: 'Monthly reports', path: '/report' }
};
const pageSize = 10;
const subject = el('subject');
const cohort = el('cohort');
const checkIn = setupCheckIn(load);
let nextFilter = '';
let view, profile, personal, admin, register, records = [], filtered = [], page = 0, sequence = 0, status = '';
const courseName = () => subject.selectedOptions[0]?.text || '';

function showSubjects() {
  const buttons = Array.from(subject.options, option => {
    const button = node('button', option.text);
    button.prepend(icon('course'));
    button.setAttribute('aria-pressed', String(option.selected));
    button.onclick = () => {
      subject.value = option.value;
      selectSubject();
    };
    return button;
  });
  el('course-list').replaceChildren(...buttons);
}

const moreMenu = el('more-menu');
moreMenu.querySelector('button').onclick = () => moreMenu.close();
el('more-links').onclick = event => {
  if (event.target.closest('a')) moreMenu.close();
};
const narrowScreen = matchMedia('(max-width: 760px)');
narrowScreen.addEventListener('change', () => moreMenu.close());

function setupNavigation() {
  const nav = el('navigation');
  nav.classList.toggle('personal', personal);
  if (personal) return;
  // Keep the first four destinations within thumb reach, in desktop order.
  const links = Array.from(nav.querySelectorAll('a:not([hidden])'));
  links.forEach((link, i) => link.classList.toggle('secondary', i >= 4));
  el('more').onclick = () => {
    el('more-links').replaceChildren(...links.slice(4).map(link => link.cloneNode(true)));
    moreMenu.showModal();
  };
}

function navigate() {
  moreMenu.close();
  window.scrollTo(0, 0);
  const route = location.hash.slice(1) || (admin ? 'overview' : 'today');
  const dashboard = admin && route === 'overview';
  const planning = route === 'timetable';
  const academic = route === 'leave' || route === 'eligibility';
  if (planning || academic || dashboard) view = route;
  else if (personal) view = 'reports';
  else view = route !== 'overview' && Object.hasOwn(views, route) ? route : 'today';
  const title = personal && view === 'reports' ? 'My attendance' : views[view].title;
  const reporting = view === 'reports';
  document.title = title + ' · SmartAttendance';
  el('section-name').textContent = title;
  const personalTitles = { leave: 'My requests', eligibility: 'Attendance calculator', reports: profile.name };
  const fixedTitles = { timetable: 'Weekly timetable', students: 'Class roster' };
  el('page-head').classList.toggle('class-banner', dashboard);
  el('class-counts').hidden = el('last-update').hidden = !dashboard;
  if (dashboard) showClassHeading(profile.cohorts.find(c => c.id === Number(cohort.value)));
  else el('title').textContent = fixedTitles[view] || (personal ? personalTitles[view] : courseName());
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  el('courses').classList.toggle('class-wide', dashboard || planning || view === 'students');
  el('dashboard').hidden = el('refresh-overview').hidden = el('open-register').hidden = !dashboard;
  el('analytics').hidden = !reporting;
  el('schedule').hidden = !planning;
  el('academic').hidden = !academic;
  el('exam-options').hidden = view !== 'eligibility';
  el('register').hidden = reporting || planning || academic || dashboard;
  el('day').hidden = view !== 'history';
  el('promote').hidden = el('import').hidden = !admin || view !== 'students';
  el('add').hidden = !admin || !['students', 'today'].includes(view);
  el('day').value = el('search').value = '';
  status = nextFilter;
  nextFilter = '';
  page = 0;
  load();
}

function updateSummary() {
  const meeting = register.meeting;
  if (meeting) {
    const details = [meeting.starts + ' – ' + meeting.ends, meeting.room, meeting.teacher];
    el('today-slot').replaceChildren(icon('date'), details.filter(Boolean).join(' · '));
    el('today-slot').hidden = false;
  }
  const total = records.length;
  const present = records.filter(r => r.positive).length;
  const percent = total ? Math.round(100 * present / total) : 0;
  el('percent').textContent = total ? percent + '%' : '—';
  el('rate-label').textContent = register.closed ? 'final attendance' : 'checked in';
  el('totals').textContent = `${present} of ${total} students present`;
  const segments = Math.min(total, 80);
  el('strip').replaceChildren(...Array.from({ length: segments }, (_, i) =>
    node('i', '', i < Math.round(present * segments / total) ? 'filled' : '')));
  el('finish').hidden = !total || (register.closed && records.some(row => row.revision));
  el('finish').textContent = register.closed ? 'Reopen class' : 'Close class';
  el('scan').hidden = register.closed;
  el('summary').hidden = false;
}

function tableHead() {
  const columns = ['Student', 'Roll number'];
  if (view === 'today') {
    for (const lesson of register.recent) columns.push(lesson.date);
  }
  columns.push(view === 'students' ? 'Face registration' : view === 'today' ? 'Today' : 'Status');
  if (view !== 'students') columns.push('Check-in');
  if (view === 'history') columns.push('Date');
  columns.push('Action');
  el('columns').replaceChildren(...columns.map((label, index) => {
    if (label.match(/^\d{4}-/)) {
      const cell = node('th', formatDate(label).slice(0, -5), 'past');
      cell.title = formatDate(label);
      return cell;
    }
    return node('th', label, index === 1 ? 'roll' : label === 'Check-in' ? 'time' : label === 'Action' ? 'action' : '');
  }));
}

async function load() {
  const current = ++sequence;
  el('error').hidden = true;
  for (const id of ['finish', 'scan', 'summary', 'today-slot']) el(id).hidden = true;
  el('refresh').disabled = el('export').disabled = el('pdf').disabled = true;
  el('promote').disabled = true;
  el('rows').replaceChildren();
  el('filters').replaceChildren();
  el('columns').replaceChildren();
  el('empty').hidden = false;
  el('empty').textContent = el('report').textContent = 'Loading records…';
  records = [];
  el('dashboard').replaceChildren();
  el('last-update').textContent = '';
  el('class-counts').replaceChildren();
  el('schedule').replaceChildren();
  el('academic').replaceChildren();
  try {
    if (!personal && !subject.value) {
      el('title').textContent = 'No subjects assigned';
      for (const id of ['empty', 'report', 'academic', 'schedule']) {
        el(id).textContent = 'Ask an administrator to assign a subject in Timetable, then reload this page.';
      }
      el('count').textContent = '';
      el('prev').disabled = el('next').disabled = true;
      return;
    }
    if (view === 'overview') {
      const data = await request('/admin/overview?cohortId=' + cohort.value);
      if (current !== sequence) return;
      setDate(data.date);
      showDashboard(data, openView);
      return;
    }
    if (view === 'timetable') {
      const plan = await request('/timetable?cohortId=' + cohort.value);
      if (current === sequence) showPlan(plan, profile, load);
      return;
    }
    const params = new URLSearchParams();
    if (view === 'students') params.set('cohortId', cohort.value);
    if (!personal && view !== 'students') params.set('subjectId', subject.value);
    if (view === 'eligibility') {
      params.set('start', el('exam-from').value);
      params.set('end', el('exam-to').value);
    }
    if (view === 'reports') {
      params.set('month', el('month').value);
      if (!personal) params.set('compare', '1');
    }
    const data = await request(views[view].path + (params.size ? '?' + params : ''));
    if (current !== sequence) return;
    if (view === 'leave') return showLeaves(data, profile, load);
    if (view === 'eligibility') return showEligibility(data, personal);
    if (view === 'reports') {
      showReport(data, personal, personal ? profile.name + ' / ' + profile.roll_no : courseName() + ' / ' + cohort.selectedOptions[0].text, status === 'below');
      return;
    }
    register = view === 'today' ? data : null;
    const states = view === 'students' ? ['Registered', 'Not registered']
      : view === 'history' ? ['Present', 'Absent', 'Incomplete']
        : ['Present', register.closed ? 'Absent' : 'Pending'];
    if (!states.includes(status)) status = '';
    records = (register ? data.rows : data).map(row => {
      const positive = view === 'students' ? !!row.registered : row.status === 'present';
      const state = view === 'history' && row.status === 'incomplete' ? 'Incomplete' : states[positive ? 0 : 1];
      return { ...row, state, positive };
    });
    if (register) {
      setDate(data.date);
      updateSummary();
    }
    el('promote').disabled = !records.length;
    tableHead();
    for (const label of ['', ...states]) {
      const button = node('button', label || 'All');
      button.value = label;
      button.append(node('span', records.filter(row => !label || row.state === label).length));
      button.onclick = () => { status = label; page = 0; render(); };
      el('filters').append(button);
    }
    render();
  } catch (error) {
    if (current !== sequence) return;
    showError(error);
    el('report').textContent = '';
    el('empty').textContent = 'Refresh to try again.';
    el('count').textContent = '';
    el('prev').disabled = el('next').disabled = true;
  } finally {
    if (current === sequence) el('refresh').disabled = false;
  }
}

function showError(error) {
  el('error').hidden = false;
  el('error').textContent = error.message;
}

function action(row) {
  const cell = node('td', '', 'action');
  if (view === 'history') {
    if (!row.classId) cell.textContent = '—';
    else {
      const button = node('button', row.revision ? 'Review' : 'Correct');
      button.setAttribute('aria-label', button.textContent + ' ' + row.name + ' on ' + row.date);
      button.onclick = () => reviewMark(row, subject.value, courseName(), load);
      cell.append(button);
    }
  } else if (register && (row.positive || register.closed)) {
    cell.textContent = '—';
  } else if (!admin && !row.registered) {
    cell.textContent = 'Ask admin';
  } else {
    const button = node('button', row.registered ? 'QR pass' : 'Register face');
    button.setAttribute('aria-label', button.textContent + ' for ' + row.name);
    button.prepend(icon(row.registered ? 'qr' : 'face'));
    button.onclick = () => row.registered ? checkIn.pass(row) : checkIn.enroll(row);
    cell.append(button);
  }
  return cell;
}

function renderRow(row) {
  const tr = node('tr');
  const person = node('td', row.name, 'person');
  if (admin && view === 'students') {
    const manage = node('button', row.name, 'profile-link');
    manage.setAttribute('aria-label', 'Manage ' + row.name + ' ' + row.roll_no);
    manage.append(icon('right'));
    manage.onclick = () => manageStudent(row, studentContext());
    person.replaceChildren(manage);
    if (row.username && !row.active) person.append(node('span', 'Access suspended', 'suspended'));
  }
  person.append(node('small', row.roll_no));
  tr.append(person, node('td', row.roll_no, 'roll'));
  for (const past of register?.recent || []) {
    const mark = past.marks[row.id];
    const cell = node('td', '', 'past');
    const label = mark === undefined ? 'Not enrolled' : mark ? 'Present' : 'Absent';
    cell.title = formatDate(past.date) + ' · ' + label;
    cell.setAttribute('aria-label', label);
    if (mark === undefined) cell.textContent = '—';
    else cell.append(icon(mark ? 'check' : 'close'));
    if (mark === false) cell.classList.add('missed');
    tr.append(cell);
  }
  const state = node('td');
  const label = node('span', row.state, row.positive ? 'good' : row.state === 'Absent' ? 'low' : 'waiting');
  label.prepend(icon(row.positive ? 'check' : row.state === 'Absent' ? 'close' : 'clock'));
  state.append(label);
  if (row.revision) state.append(node('small', 'Corrected', 'adjusted'));
  if (row.time) state.append(node('small', row.time.slice(0, 5), 'mobile-time'));
  tr.append(state);
  if (view !== 'students') tr.append(node('td', row.time?.slice(0, 5) || '—', 'time'));
  if (view === 'history') tr.append(node('td', formatDate(row.date), 'history-date'));
  tr.append(action(row));
  return tr;
}

function render() {
  if (!el('error').hidden) return;
  for (const button of el('filters').children) button.setAttribute('aria-pressed', String(status === button.value));
  filtered = filterRecords(records, { search: el('search').value, status, date: el('day').value });
  const size = filtered.length;
  page = Math.max(0, Math.min(page, Math.ceil(size / pageSize) - 1));
  const start = page * pageSize;
  const range = filtered.slice(start, start + pageSize);
  el('rows').replaceChildren(...range.map(renderRow));
  el('empty').hidden = !!size;
  el('empty').textContent = records.length ? 'No matches. Clear the filters or try another name.'
    : view === 'history' ? 'Your first check-in will appear here.'
    : admin ? 'Add your first student to start taking attendance.' : 'Ask an administrator to add students.';
  el('count').textContent = size ? `${start + 1}–${start + range.length} of ${size}` : '0 records';
  el('export').disabled = !size;
  el('prev').disabled = page === 0;
  el('next').disabled = start + pageSize >= size;
}

function download() {
  const rows = filtered.map(row => view === 'students'
    ? [row.name, row.roll_no, row.state]
    : [courseName(), row.name, row.roll_no, row.state, row.time, row.date || el('today').dateTime, row.revision ? 'Yes' : 'No']);
  const headings = view === 'students' ? ['Student', 'Roll number', 'Face registration']
    : ['Subject', 'Student', 'Roll number', 'Status', 'Check-in', 'Date', 'Corrected'];
  const file = new Blob(['\ufeff', csv([headings, ...rows])], { type: 'text/csv;charset=utf-8' });
  saveFile(file, `${view}-${subject.value}-${el('day').value || el('today').dateTime}.csv`);
}

el('exam-options').onsubmit = event => { event.preventDefault(); load(); };
el('exam-options').oninput = () => { el('academic').textContent = 'Select Calculate to update the estimate.'; sequence++; };
el('exclude').onchange = () => el('exam-options').requestSubmit();
function studentContext() {
  return { source:profile.cohorts.find(c => c.id === Number(cohort.value)), classes:profile.cohorts,
    caption:className, sample:profile.sample, reload:load };
}
el('promote').onclick = () => moveStudents(records, studentContext());
el('import').onclick = () => importRoster(cohort.value, cohort.selectedOptions[0].text, () => {
  el('search').value = status = '';
  page = 0;
  return load();
});
el('refresh').onclick = load;
el('export').onclick = download;
el('month').onchange = () => { status = ''; load(); };

const showNotifications = setupNotifications((route, month) => {
  if (route === 'reports') {
    el('month').max = month;
    el('month').value = month;
  }
  const hash = '#' + route;
  nextFilter = route === 'reports' && !personal ? 'below' : '';
  if (location.hash === hash) navigate();
  else location.hash = hash;
});
el('bell').onclick = () => showNotifications(personal, subject.value, courseName());

el('prev').onclick = () => { page--; render(); };
el('next').onclick = () => { page++; render(); };
for (const field of ['search', 'day']) el(field).oninput = () => { page = 0; render(); };

const classDialog = el('class-dialog');
el('cancel-class').onclick = () => classDialog.close();
el('finish').onclick = () => {
  const present = records.filter(row => row.positive).length;
  const total = records.length;
  const body = { subjectId: subject.value, date: register.date, total, present, closed: !register.closed };
  el('class-title').textContent = (body.closed ? 'Close ' : 'Reopen ') + courseName() + '?';
  el('class-note').textContent = body.closed
    ? `${present} present, ${total - present} absent. This class will count towards monthly attendance. You can reopen it today until the first correction.`
    : 'Check-ins will resume. Close this class again to include it in reports.';
  el('confirm-class').onclick = async () => {
    el('confirm-class').disabled = true;
    try {
      await request('/class-status', body);
      await load();
    } catch (error) {
      showError(error);
    } finally {
      classDialog.close();
      el('confirm-class').disabled = false;
    }
  };
  classDialog.showModal();
};

const accountEvents = new BroadcastChannel('register-account');
accountEvents.onmessage = () => location.reload();
el('logout').onclick = async () => {
  try {
    await request('/logout', {});
    accountEvents.postMessage('logout');
    location.replace('/login.html');
  } catch (error) {
    showError(error);
  }
};

function openView(route, id, filter = '') {
  nextFilter = filter;
  if (id) {
    subject.value = String(id);
    sessionStorage.setItem('subject', subject.value);
    showSubjects();
  }
  location.hash = route;
}
el('open-register').onclick = () => openView('today');
el('refresh-overview').onclick = load;

function selectSubject() {
  sessionStorage.setItem('subject', subject.value);
  showSubjects();
  if (['overview', 'students', 'timetable'].includes(view)) location.hash = 'today';
  else navigate();
}
subject.onchange = selectSubject;
const courseDialog = el('subject-dialog');
el('new-subject').onclick = () => {
  el('course-form').reset();
  el('course-error').hidden = true;
  courseDialog.showModal();
};
el('dismiss').onclick = () => courseDialog.close();
el('course-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    const result = await request('/subjects', { ...Object.fromEntries(new FormData(form)), cohortId: cohort.value });
    profile.subjects.push({ ...result, cohort_id: Number(cohort.value) });
    subject.add(new Option(result.name, result.id));
    subject.value = result.id;
    courseDialog.close();
    selectSubject();
  } catch (error) {
    el('course-error').textContent = error.message;
    el('course-error').hidden = false;
  } finally {
    submit.disabled = false;
  }
};

function setDate(date) {
  el('today').dateTime = date;
  el('today').textContent = formatDate(date, true);
}

function className(c) {
  return c.department + ' · Sem ' + c.semester + ' · ' + c.section;
}

function setCourses() {
  const choices = profile.subjects.filter(s => s.cohort_id === Number(cohort.value));
  subject.replaceChildren(...choices.map(row => new Option(row.name, row.id)));
  const last = sessionStorage.getItem('subject');
  if (choices.some(row => String(row.id) === last)) subject.value = last;
  showSubjects();
}

cohort.onchange = () => {
  sessionStorage.setItem('cohort', cohort.value);
  setCourses();
  navigate();
};

function editClass(current) {
  const department = input('text', current?.department || '', 60);
  const section = input('text', current?.section || '', 20);
  department.required = section.required = true;
  const semester = pick(Array.from({ length: 16 }, (_, i) => [i + 1, i + 1]), current?.semester);
  let saved;
  edit({
    title: current ? 'Edit class details' : 'New class',
    context: current ? 'Renaming this class keeps its roster and records.' : 'Start a separate roster with a General subject.',
    fields: [field('Department', department), field('Semester', semester), field('Section', section)],
    submit: current ? 'Save details' : 'Create class',
    save: async () => {
      saved = await request('/cohorts', { id: current?.id, department: department.value,
        semester: Number(semester.value), section: section.value });
    },
    reload: () => {
      sessionStorage.setItem('cohort', String(saved.id));
      return start();
    }
  });
}
el('new-class').onclick = () => editClass();
el('rename-class').onclick = () => editClass(profile.cohorts.find(c => c.id === Number(cohort.value)));

async function start() {
  try {
    profile = await request('/session');
    admin = profile.role === 'admin';
    personal = profile.role === 'student';
    const name = personal ? profile.name : profile.username;
    el('staff').textContent = name;
    el('initial').textContent = name.slice(0, 1).toUpperCase();
    el('role').textContent = personal ? profile.roll_no : admin ? 'Administrator' : 'Teacher';
    el('admin-link').hidden = !admin;
    document.querySelector('.brand').href = admin ? '#overview' : personal ? '#reports' : '#today';
    el('new-class').hidden = el('rename-class').hidden = el('new-subject').hidden = !admin;
    cohort.replaceChildren(...profile.cohorts.map(c => new Option(className(c), c.id)));
    const lastClass = sessionStorage.getItem('cohort');
    if (profile.cohorts.some(c => String(c.id) === lastClass)) cohort.value = lastClass;
    cohort.disabled = personal || profile.cohorts.length < 2;
    el('cohort-picker').hidden = !profile.cohorts.length;
    el('courses').hidden = personal;
    el('bell').hidden = !personal && !profile.subjects.length;
    if (personal) {
      const timetableLink = el('navigation').querySelector('a[href="#timetable"]');
      el('navigation').replaceChildren(node('a', 'My attendance'), timetableLink,
        ...el('navigation').querySelectorAll('a[href="#leave"],a[href="#eligibility"]'));
      el('navigation').firstChild.href = '#reports';
      el('navigation').firstChild.prepend(icon('chart'));
    } else {
      setCourses();
    }
    setupNavigation();
    el('exam-from').max = el('exam-to').max = el('exam-to').value = profile.date;
    setDate(profile.date);
    el('month').max = el('month').value = profile.date.slice(0, 7);
    el('startup').hidden = true;
    document.querySelector('header').hidden = document.querySelector('main').hidden = false;
    window.addEventListener('hashchange', navigate);
    navigate();
  } catch (error) {
    el('startup').textContent = error.message;
  }
}
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
start();
