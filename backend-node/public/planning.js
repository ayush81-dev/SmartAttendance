import { request } from './api.js';
import { el, node, formatDate } from './ui.js';

const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function control(text, handler, style = '') {
  const button = node('button', text, style);
  button.type = 'button';
  button.onclick = handler;
  return button;
}

export function field(label, input) {
  const wrapper = node('label', label);
  wrapper.append(input);
  return wrapper;
}

export function pick(options, value) {
  const select = node('select');
  for (const [id, label] of options) select.add(new Option(label, id));
  if (value != null) select.value = value;
  return select;
}

export function input(type, value, max) {
  const box = node('input');
  box.type = type;
  box.value = value;
  if (max) box.maxLength = max;
  else box.required = true;
  return box;
}

export function edit({ title, context, fields, submit, save, reload }) {
  const dialog = el('editor');
  const button = el('submit-edit');
  const error = el('edit-error');
  el('editor-title').textContent = title;
  el('context').textContent = context;
  const inputs = el('fields');
  inputs.replaceChildren(...fields);
  el('audit').replaceChildren();
  el('dismiss-editor').onclick = () => dialog.close();
  error.hidden = true;
  button.textContent = submit;
  button.disabled = false;
  dialog.oncancel = event => { if (el('dismiss-editor').disabled) event.preventDefault(); };
  el('edit-form').onsubmit = async event => {
    event.preventDefault();
    if (button.disabled) return;
    inputs.inert = button.disabled = el('dismiss-editor').disabled = true;
    error.hidden = true;
    try {
      await save();
      dialog.close();
      await reload();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      inputs.inert = button.disabled = el('dismiss-editor').disabled = false;
    }
  };
  dialog.showModal();
}

export async function reviewMark(row, subjectId, name, reload) {
  const reason = input('text', '', 240);
  reason.required = true;
  reason.minLength = 3;
  const present = !row.positive;
  const target = present ? 'present' : 'absent';
  const key = { subjectId, classId: row.classId, studentId: row.id };
  edit({
    title: 'Correct attendance',
    context: name + ' · ' + formatDate(row.date),
    fields: [
      node('strong', row.name + ' · ' + row.roll_no),
      node('p', row.state + ' → ' + (present ? 'Present' : 'Absent'), 'change'),
      field('Reason for correction', reason),
      node('p', 'The original check-in stays on file. After a correction, use History for further changes to this class.')
    ],
    submit: 'Mark ' + target,
    save: () => request('/corrections', { ...key, date: row.date, revision: row.revision, present, reason: reason.value }),
    reload
  });
  reason.focus();
  if (!row.revision) return;
  const log = node('div', 'Loading corrections…');
  el('audit').append(log);
  try {
    const changes = await request('/corrections?' + new URLSearchParams(key));
    log.replaceChildren(node('strong', 'Correction history'));
    for (const item of changes) {
      const change = item.present ? 'Absent → Present' : 'Present → Absent';
      log.append(node('p', change + ' · ' + item.username), node('small', item.changed_at), node('div', item.reason));
    }
  } catch (err) {
    log.textContent = err.message;
  }
}

function assignTeacher(course, teachers, reload) {
  const select = pick([['', 'Unassigned'], ...teachers.map(t => [t.id, t.username])], course.teacher_id);
  edit({
    title: 'Assign faculty', context: course.name,
    fields: [field('Teacher account', select), node('p', teachers.length
      ? 'Changing the assignment also changes access to previous classes and reports.'
      : 'Create a teacher account from the local terminal before assigning faculty.')],
    submit: 'Save assignment', reload,
    save: () => request('/timetable', { action: 'assign', subjectId: course.id,
      teacherId: Number(select.value) || null, previous: course.teacher_id })
  });
}

function editSlot(courses, reload, today, slot) {
  const course = pick(courses.map(s => [s.id, s.name]), slot?.subject_id);
  course.disabled = !!slot;
  const day = pick(weekdays.map((label, i) => [i + 1, label]), slot?.weekday_no || today);
  const start = input('time', slot?.starts || '09:00');
  const end = input('time', slot?.ends || '10:00');
  const room = input('text', slot?.room || '', 50);
  const times = node('div', '', 'times');
  times.append(field('Starts', start), field('Ends', end));
  edit({
    title: slot ? 'Edit class time' : 'Add class time',
    context: 'Repeats weekly. Each subject can meet once a day.',
    fields: [field('Subject', course), field('Day of week', day), times, field('Room (optional)', room)],
    submit: 'Save class time', reload,
    save: () => request('/timetable', { action: 'save', id: slot?.id, subjectId: Number(course.value),
      weekday_no: Number(day.value), starts: start.value, ends: end.value, room: room.value })
  });
}

function removeSlot(course, slot, reload) {
  edit({
    title: 'Remove class time?', context: course.name + ' · ' + weekdays[slot.weekday_no - 1] + ' ' + slot.starts,
    fields: [node('p', 'This removes the weekly time. Attendance records stay on file.')],
    submit: 'Remove time', reload,
    save: () => request('/timetable', { action: 'remove', subjectId: course.id, id: slot.id })
  });
}

export function showPlan({ courses, slots, teachers }, profile, reload) {
  const schedule = el('schedule');
  const canEdit = profile.role === 'admin';
  const today = new Date(profile.date + 'T12:00:00').getDay() || 7;
  const heading = node('div', '', 'plan-tools');
  heading.append(node('p', 'Weekly class times follow the school clock. Attendance opens separately.'));
  if (canEdit) heading.append(control('Add class time', () => editSlot(courses, reload, today), 'primary'));
  schedule.append(heading);
  if (!slots.length) schedule.append(node('p', 'No classes scheduled yet.', 'no-slots'));
  for (const [i, label] of weekdays.entries()) {
    const meetings = slots.filter(slot => slot.weekday_no === i + 1);
    if (!meetings.length) continue;
    const group = node('section', '', 'weekday');
    const day = node('h3', label);
    if (i + 1 === today) day.append(node('small', 'Today'));
    group.append(day);
    const list = node('div');
    for (const slot of meetings) {
      const course = courses.find(s => s.id === slot.subject_id);
      const entry = node('div', '', 'meeting');
      const details = node('div');
      details.append(node('strong', course.name), node('small', [course.teacher || 'Unassigned', slot.room].filter(Boolean).join(' · ')));
      entry.append(node('span', slot.starts + ' – ' + slot.ends), details);
      if (canEdit) {
        const actions = node('div', '', 'slot-actions');
        actions.append(control('Edit', () => editSlot(courses, reload, today, slot)),
          control('Remove', () => removeSlot(course, slot, reload)));
        entry.append(actions);
      }
      list.append(entry);
    }
    group.append(list);
    schedule.append(group);
  }
  if (!canEdit) return;
  schedule.append(node('h2', 'Faculty assignments'));
  for (const course of courses) {
    const line = node('div', '', 'assignment');
    line.append(node('strong', course.name), node('span', course.teacher || 'Unassigned'),
      control(course.teacher ? 'Change' : 'Assign', () => assignTeacher(course, teachers, reload)));
    schedule.append(line);
  }
}
