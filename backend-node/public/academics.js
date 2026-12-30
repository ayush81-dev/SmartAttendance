import { el, node, formatDate } from './ui.js';
import { edit, field, input, pick, control } from './planning.js';
import { request } from './api.js';
import { estimate } from './eligibility.mjs';
import { summarize } from './summary.mjs';

function applyLeave(profile, reload) {
  const choice = pick(profile.subjects.map(s => [s.id, s.name]));
  const start = input('date', profile.date);
  const end = input('date', profile.date);
  const reason = input('text', '', 240);
  reason.required = true;
  reason.minLength = 3;
  start.onchange = () => {
    end.min = start.value;
    if (end.value < start.value) end.value = start.value;
  };
  const dates = node('div', '', 'times');
  dates.append(field('First day', start), field('Last day', end));
  edit({
    title: 'Request leave', context: 'Your teacher and administrator can read this reason. Avoid private medical details.',
    fields: [field('Subject', choice), dates, field('Reason', reason)], submit: 'Submit request', reload,
    save: () => request('/leave', { subjectId: choice.value, starts: start.value, ends: end.value, reason: reason.value })
  });
}

function decideLeave(item, status, reload) {
  const label = status === 'approved' ? 'Approve' : 'Reject';
  edit({
    title: label + ' leave?', context: item.name + ' · ' + item.roll_no + ' · ' + item.subject,
    fields: [node('strong', leavePeriod(item)), node('p', item.reason, 'change'),
      node('p', 'The student will see this decision. Attendance marks stay unchanged.')],
    submit: label + ' request', reload,
    save: () => request('/leave', { subjectId: item.subject_id, id: item.id, status })
  });
}

function leavePeriod(item) {
  return formatDate(item.starts) + (item.ends === item.starts ? '' : ' – ' + formatDate(item.ends));
}

export function showLeaves(rows, profile, reload) {
  const own = profile.role === 'student';
  const area = el('academic');
  const tools = node('div', '', 'plan-tools');
  const count = rows.filter(item => item.status === 'pending').length;
  tools.append(node('p', count + ' pending · ' + (rows.length - count) + ' reviewed'));
  if (own) tools.append(control('Request leave', () => applyLeave(profile, reload), 'primary'));
  tools.append(control('Refresh requests', reload));
  area.append(tools);
  if (!rows.length) area.append(node('p', own ? 'You have no leave requests.' : 'No leave requests for this subject.', 'no-slots'));
  for (const item of rows) {
    const line = node('article', '', 'leave-line');
    const info = node('div');
    info.append(node('strong', own ? item.subject : item.name + ' · ' + item.roll_no),
      node('p', leavePeriod(item), 'leave-period'), node('p', item.reason));
    const status = node('div', '', 'decision');
    status.append(node('strong', item.status[0].toUpperCase() + item.status.slice(1), item.status));
    if (item.reviewer) status.append(node('small', item.reviewer + ' · ' + formatDate(item.decided_at.slice(0,10))));
    if (!own && item.status === 'pending') {
      const actions = node('div', '', 'times');
      actions.append(control('Reject', () => decideLeave(item, 'rejected', reload)),
        control('Approve', () => decideLeave(item, 'approved', reload), 'primary'));
      status.append(actions);
    }
    line.append(info, status);
    area.append(line);
  }
}

export function showEligibility(data, personal) {
  const { entries } = summarize(data);
  const results = el('academic');
  const threshold = Number(el('threshold').value);
  const exclude = el('exclude').checked;
  const table = node('table', '', 'breakdown exam-table');
  const head = table.createTHead().insertRow();
  for (const name of [personal ? 'Subject' : 'Student', 'Attended', 'Rate', 'Attendance target']) head.append(node('th', name));
  const body = table.createTBody();
  let met = 0, below = 0;
  for (const entry of entries) {
    const score = estimate(entry.marks, threshold, exclude);
    const row = body.insertRow();
    const who = node('td', entry.name);
    if (!personal) who.append(node('small', entry.roll_no));
    if (score.excused) who.append(node('small', score.excused + (exclude ? ' excluded' : ' on approved leave')));
    const result = node('td', 'No counted classes');
    if (score.met) {
      result.textContent = 'Meets ' + threshold + '%';
      result.append(node('small', score.canMiss
        ? 'Can miss ' + score.canMiss + (score.canMiss === 1 ? ' class' : ' classes') + ' and stay on target'
        : 'Attend the next class to stay on target'));
      result.className = 'approved';
      met++;
    } else if (score.met === false) {
      below++;
      result.className = 'low';
      result.textContent = score.needed == null ? '100% is out of reach' :
        'Attend ' + score.needed + ' more ' + (score.needed === 1 ? 'class' : 'classes') + ' in a row';
    }
    row.append(who, node('td', score.attended + ' / ' + score.total),
      node('td', score.rate === null ? '—' : score.rate + '%'), result);
  }
  results.replaceChildren(node('p', met + ' meet the target · ' + below + ' below · ' +
    (entries.length - met - below) + ' without counted classes', 'exam-summary'), table,
    node('p', 'Estimate based on closed classes in the selected period. Forecasts assume consecutive classes and no further exemptions. Your institution decides exam eligibility.', 'caption'));
}
