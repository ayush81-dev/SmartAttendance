import { request } from './api.js';
import { filterRecords, csv } from './records.mjs';
import { setupCheckIn } from './check-in.js';

const el = id => document.getElementById(id);
const views = {
  today: { title: 'Daily register', path: '/register', states: ['Present', 'Pending'],
    columns: ['Student', 'Roll number', 'Status', 'Check-in', 'Action'] },
  students: { title: 'Students', path: '/students', states: ['Registered', 'Not registered'],
    columns: ['Student', 'Roll number', 'Face registration', 'Action'] },
  history: { title: 'Attendance history', path: '/attendance', states: ['Present', 'Incomplete'],
    columns: ['Student', 'Roll number', 'Status', 'Check-in', 'Date'] }
};
const pageSize = 10;
let view, records = [], filtered = [], page = 0, sequence = 0;
const checkIn = setupCheckIn(load);
const subject = el('subject');
let admin = false;

function node(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function formatDate(date, weekday = false) {
  return new Date(date + 'T12:00:00').toLocaleDateString('en-GB', {
    weekday: weekday ? 'short' : undefined, day: 'numeric', month: 'short', year: 'numeric'
  });
}

function navigate() {
  const route = location.hash.slice(1);
  view = Object.hasOwn(views, route) ? route : 'today';
  const { title, columns, states } = views[view];
  document.title = title + ' · SmartAttendance';
  el('title').textContent = title;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === '#' + view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  el('summary').hidden = view !== 'today';
  el('day').hidden = view !== 'history';
  el('day').value = el('search').value = '';
  el('filter').replaceChildren(new Option('All statuses', ''), ...states.map(s => new Option(s, s)));
  el('columns').replaceChildren(...columns.map(label => node('th', label, label === 'Action' ? 'action' : '')));
  page = 0;
  load();
}

function updateSummary() {
  const total = records.length;
  const present = records.filter(r => r.state === 'Present').length;
  const percent = total ? Math.round(100 * present / total) : 0;
  el('percent').textContent = total ? percent + '%' : '—';
  el('progress').value = percent;
  el('present').textContent = present;
  el('pending').textContent = total - present;
  el('total').textContent = total;
}

async function load() {
  const current = ++sequence;
  el('error').hidden = true;
  el('refresh').disabled = true;
  el('export').disabled = true;
  el('rows').replaceChildren();
  el('empty').hidden = false;
  el('empty').textContent = 'Loading records…';
  records = [];
  try {
    const suffix = view === 'students' ? '' : '?subjectId=' + subject.value;
    const data = await request(views[view].path + suffix);
    if (current !== sequence) return;
    const list = view === 'today' ? data.rows : data;
    records = list.map(row => {
      const [yes, no] = views[view].states;
      const positive = view === 'students' ? !!row.registered : row.status === 'present';
      return { ...row, state: positive ? yes : no, positive };
    });
    if (view === 'today') {
      el('today').dateTime = data.date;
      el('today').textContent = formatDate(data.date, true);
      updateSummary();
    }
    render();
  } catch (error) {
    if (current !== sequence) return;
    el('error').hidden = false;
    el('error').textContent = error.message;
    el('empty').textContent = 'Use the refresh button to try again.';
    el('count').textContent = '';
    el('prev').disabled = el('next').disabled = true;
    el('summary').hidden = true;
  } finally {
    if (current === sequence) {
      el('refresh').disabled = false;
      el('summary').hidden = view !== 'today' || !el('error').hidden;
    }
  }
}

function person(row) {
  const cell = node('td', '');
  const person = node('div', '', 'person');
  const name = node('span', row.name);
  name.append(node('small', row.roll_no));
  const words = row.name.trim().split(/\s+/);
  const letters = words.length > 1 ? words[0][0] + words.at(-1)[0] : words[0].slice(0, 1);
  const avatar = node('span', letters.toUpperCase(), 'avatar tone' + (row.name.charCodeAt(0) % 4));
  avatar.setAttribute('aria-hidden', 'true');
  person.append(avatar, name);
  cell.append(person);
  return cell;
}

function action(row) {
  const cell = node('td', '', 'action');
  if ((!admin && !row.registered) || (view === 'today' && row.positive)) {
    cell.textContent = !row.registered ? 'Ask admin' : '—';
    return cell;
  }
  const button = node('button', row.registered ? 'QR pass' : 'Register face');
  button.setAttribute('aria-label', button.textContent + ' for ' + row.name);
  if (row.registered) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(icon.namespaceURI, 'use');
    use.setAttribute('href', 'icons.svg#qr');
    icon.append(use);
    button.prepend(icon);
  }
  button.onclick = () => row.registered ? checkIn.pass(row) : checkIn.enroll(row);
  cell.append(button);
  return cell;
}

function renderRow(row) {
  const tr = document.createElement('tr');
  const status = node('td', '');
  const tone = row.positive ? 'good' : view === 'today' ? '' : 'warn';
  status.append(node('span', row.state, 'badge ' + tone));
  tr.append(person(row), node('td', row.roll_no), status);
  if (view !== 'students') tr.append(node('td', row.time?.slice(0, 5) || '—'));
  tr.append(view === 'history' ? node('td', formatDate(row.date)) : action(row));
  return tr;
}

function render() {
  if (!el('error').hidden) return;
  filtered = filterRecords(records, {
    search: el('search').value, status: el('filter').value, date: el('day').value
  });
  const size = filtered.length;
  page = Math.max(0, Math.min(page, Math.ceil(size / pageSize) - 1));
  const start = page * pageSize;
  const range = filtered.slice(start, start + pageSize);
  el('rows').replaceChildren(...range.map(renderRow));
  el('empty').hidden = !!size;
  el('empty').textContent = records.length ? 'No matches. Try another name or clear the filters.'
    : view === 'history' ? 'Check-ins will appear here once attendance is marked.'
    : admin ? 'Add your first student to start taking attendance.' : 'Ask an administrator to add students.';
  el('count').textContent = size ? `${start + 1}–${start + range.length} of ${size}` : '0 records';
  el('export').disabled = !size;
  el('prev').disabled = page === 0;
  el('next').disabled = start + pageSize >= size;
}

function download() {
  const course = subject.selectedOptions[0].text;
  const rows = filtered.map(row => view === 'students'
    ? [row.name, row.roll_no, row.state]
    : [course, row.name, row.roll_no, row.state, row.time, row.date || el('today').dateTime]);
  const headings = ['Student', 'Roll number', view === 'students' ? 'Face registration' : 'Status'];
  if (view !== 'students') {
    headings.unshift('Subject');
    headings.push('Check-in', 'Date');
  }
  const file = new Blob(['\ufeff', csv([headings, ...rows])], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = `${view}-${view === 'students' ? '' : 'subject-' + subject.value + '-'}${el('day').value || el('today').dateTime || 'register'}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

el('refresh').onclick = load;
el('export').onclick = download;
el('prev').onclick = () => { page--; render(); };
el('next').onclick = () => { page++; render(); };
for (const field of ['search', 'filter', 'day']) {
  el(field).oninput = () => { page = 0; render(); };
}
const accountEvents = new BroadcastChannel('register-account');
accountEvents.onmessage = () => location.reload();
el('logout').onclick = async () => {
  try {
    await request('/logout', {});
    accountEvents.postMessage('logout');
    location.replace('/login.html');
  } catch (error) {
    el('error').hidden = false;
    el('error').textContent = error.message;
  }
};

function selectSubject() {
  sessionStorage.setItem('subject', subject.value);
  navigate();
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
    const result = await request('/subjects', Object.fromEntries(new FormData(form)));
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

async function start() {
  try {
    const session = await request('/session');
    admin = session.role === 'admin';
    el('staff').textContent = session.username + ' · ' + (admin ? 'Admin' : 'Teacher');
    el('add').hidden = el('new-subject').hidden = !admin;
    subject.replaceChildren(...session.subjects.map(row => new Option(row.name, row.id)));
    const last = sessionStorage.getItem('subject');
    if (session.subjects.some(row => String(row.id) === last)) subject.value = last;
    el('today').dateTime = session.date;
    el('today').textContent = formatDate(session.date, true);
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
