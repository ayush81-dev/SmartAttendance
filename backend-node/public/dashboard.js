import { el, node, icon, formatDate, saveFile } from './ui.js';
import { edit, input, field, control } from './planning.js';
import { request } from './api.js';

export function notice(title, text, recovery) {
  const dialog = el('notice');
  const output = el('issued-code');
  el('notice-title').textContent = title;
  el('notice-note').textContent = text;
  output.hidden = !recovery;
  output.textContent = recovery?.code || '';
  const timeout = recovery && setTimeout(() => dialog.close(), recovery.expiresInMinutes * 60_000);
  dialog.addEventListener('close', () => {
    clearTimeout(timeout);
    output.textContent = '';
    output.hidden = true;
    el('notice-title').textContent = '';
  }, { once: true });
  dialog.showModal();
}

function secretField(autocomplete, minLength) {
  const box = input('password', '', 128);
  box.autocomplete = autocomplete;
  box.minLength = minLength;
  box.required = true;
  return box;
}

function adminTool(kind, sample) {
  const backup = kind === 'backup';
  const title = backup ? 'Back up all classes' : 'Account recovery';
  if (sample) {
    notice(title, backup
      ? 'The local app exports an encrypted ZIP of all classes. This offline sample has no database.'
      : 'In the local app, administrators can issue a ten-minute code to a student or teacher. The offline sample has no accounts.');
    return;
  }
  const password = secretField('current-password', 12);
  const target = input('text', '', 50);
  target.autocomplete = 'off';
  target.required = true;
  const phrase = secretField('new-password', 16);
  const repeat = secretField('new-password', 16);
  const fields = [field('Your administrator password', password)];
  if (backup) fields.push(field('Backup passphrase (16–128 characters)', phrase), field('Repeat passphrase', repeat));
  else fields.unshift(field('Student or teacher username', target));
  let response;
  edit({
    title, fields, submit: backup ? 'Download encrypted ZIP' : 'Issue one-time code',
    context: backup
      ? 'Includes every class, face registrations, leave reasons and password hashes. Use a separate passphrase and keep it safe.'
      : 'Verify the account holder in person first. Issuing a new code cancels their previous code.',
    save: async () => {
      if (backup && phrase.value !== repeat.value) throw new Error('Passphrases do not match.');
      const body = backup ? { passphrase: phrase.value } : { username: target.value.trim() };
      response = await request('/admin/private/' + kind, { ...body, adminPassword: password.value });
      if (backup) saveFile(response, 'SmartAttendance-' + el('today').dateTime + '.zip');
    },
    reload: () => {
      if (backup) notice('Backup download started', 'Store this archive privately. Verify it using the restore command before relying on it.');
      else notice('Code for ' + target.value.trim(), 'Share privately before closing this window. The account holder can select “Forgot password?” at sign-in and use this code once within ' +
        response.expiresInMinutes + ' minutes.', response);
      response = null;
    }
  });
  el('editor').addEventListener('close', () => {
    password.value = phrase.value = repeat.value = target.value = '';
    el('edit-form').onsubmit = null;
  }, { once: true });
}

function actionLink(label, detail, symbol, onclick) {
  const button = control('', onclick, 'desk-link');
  const info = node('span');
  info.append(node('strong', label), node('small', detail));
  button.append(icon(symbol), info, icon('right'));
  return button;
}

function weekChart(data) {
  const section = node('section', '', 'desk-week');
  const dates = node('div', '', 'week-dates');
  const present = data.closed.reduce((n, day) => n + day.present, 0);
  const total = data.closed.reduce((n, day) => n + day.total, 0);
  const head = node('div', '', 'desk-title');
  head.append(node('h2', 'Last 7 days'), node('strong', total ? Math.round(present * 1000 / total) / 10 + '%' : '—'));
  section.append(head);
  for (let i = 6; i >= 0; i--) {
    const stamp = new Date(data.date + 'T12:00:00Z');
    stamp.setUTCDate(stamp.getUTCDate() - i);
    const date = stamp.toISOString().slice(0, 10);
    const lessons = data.closed.filter(day => day.date === date);
    const marks = lessons.reduce((n, day) => n + day.present, 0);
    const seats = lessons.reduce((n, day) => n + day.total, 0);
    const amount = seats ? Math.round(marks * 100 / seats) : 0;
    const col = node('div', '', seats ? 'has-classes' : '');
    const meter = node('meter');
    meter.min = 0;
    meter.max = 100;
    meter.value = amount;
    col.title = formatDate(date) + ' · ' + (seats ? marks + ' of ' + seats + ' present' : 'No closed classes');
    meter.setAttribute('aria-label', col.title);
    col.append(node('small', seats ? amount + '%' : '—'), meter, node('span', String(stamp.getUTCDate())));
    dates.append(col);
  }
  section.append(dates, node('p', total ? 'Attendance across closed classes only.' : 'Close the first class to see attendance here.'));
  return section;
}

function scheduleLine(course, data, openView) {
  const closed = data.closed.find(day => day.date === data.date && day.subjectId === course.id);
  const line = control('', () => openView('today', course.id), 'lesson-line');
  const time = node('span', course.starts || 'Extra');
  time.append(node('small', course.ends || ''));
  const info = node('span');
  info.append(node('strong', course.name),
    node('small', [course.teacher || 'Unassigned', course.room].filter(Boolean).join(' · ')));
  const present = closed ? closed.present : course.checkins;
  const seats = closed ? closed.total : data.students;
  const state = closed ? 'Closed' : course.ends && course.ends <= data.time.slice(0,5) ? 'Review' :
    course.starts && course.starts > data.time.slice(0,5) && !present ? 'Upcoming' : 'Open';
  const progress = node('span', '', 'lesson-count');
  const bar = node('progress');
  bar.max = seats || 1;
  bar.value = present;
  bar.setAttribute('aria-label', 'Present');
  progress.append(node('strong', present + ' / ' + seats), bar);
  line.append(time, info, progress, node('span', state, 'lesson-state ' + state.toLowerCase()), icon('right'));
  return line;
}

export function showClassHeading(group) {
  const title = el('title');
  if (!group) {
    title.textContent = 'No class selected';
    return;
  }
  const term = node('span', 'Semester ' + group.semester + ' · Section ' + group.section, 'term');
  title.replaceChildren(node('span', group.department, 'department'), ' ', term);
}

export function showDashboard(data, openView) {
  const root = el('dashboard');
  const label = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const counts = el('class-counts');
  counts.replaceChildren();
  for (const [symbol, value] of [['people', label(data.students, 'student')], ['course', label(data.courses.length, 'subject')]]) {
    const item = node('span', value);
    item.prepend(icon(symbol));
    counts.append(item);
  }
  el('last-update').textContent = 'Updated ' + data.time.slice(0,5);
  const layout = node('div', '', 'desk-layout');
  const main = node('div');
  const aside = node('aside');
  const agenda = node('section', '', 'desk-agenda');
  const heading = node('div', '', 'desk-title');
  heading.append(node('h2', 'Today’s classes'), control('Timetable', () => openView('timetable')));
  agenda.append(heading);
  const lessons = data.courses.filter(c => c.starts || c.checkins || data.closed.some(d => d.date === data.date && d.subjectId === c.id));
  if (!lessons.length) agenda.append(node('p', 'No classes scheduled today. You can still open a register from Subjects.', 'quiet'));
  for (const course of lessons) agenda.append(scheduleLine(course, data, openView));
  main.append(agenda, weekChart(data));
  const queue = node('section', '', 'desk-queue');
  queue.append(node('h2', 'To review'));
  if (!data.students) queue.append(actionLink('Set up the roster', 'Add students or import Excel', 'people', () => openView('students')));
  for (const c of data.courses.filter(c => c.pending)) {
    queue.append(actionLink(label(c.pending, 'leave request'), c.name, 'leave', () => openView('leave', c.id)));
  }
  if (data.missingFaces) queue.append(actionLink('Face registration', label(data.missingFaces, 'student') + ' pending', 'face', () => openView('students', null, 'Not registered')));
  const unassigned = data.courses.filter(c => !c.teacher);
  if (unassigned.length) queue.append(actionLink('Assign faculty', label(unassigned.length, 'subject') + ' unassigned', 'course', () => openView('timetable')));
  if (queue.children.length === 1) queue.append(node('p', 'No pending requests or setup tasks.', 'quiet'));
  const tools = node('section', '', 'desk-tools');
  tools.append(node('h2', 'Administration'),
    actionLink('Account recovery', 'Student or teacher', 'key', () => adminTool('recovery', data.sample)),
    actionLink('Database backup', 'All classes · Encrypted ZIP', 'database', () => adminTool('backup', data.sample)));
  aside.append(queue, tools);
  layout.append(main, aside);
  root.replaceChildren(layout);
}
