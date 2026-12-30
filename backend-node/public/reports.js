import { calendarCells, remainingDates, standing, summarize } from './summary.mjs';
import { el, node, formatDate, saveFile } from './ui.js';
import { control } from './planning.js';
import { csv } from './records.mjs';

function attendanceMap(month, stats, personal) {
  const section = node('section', '', 'attendance-map');
  const grid = node('div', '', 'month-grid');
  const detail = node('div', '', 'day-detail');
  detail.setAttribute('role', 'status');
  section.append(node('h2', 'Attendance calendar'), grid);
  for (const day of ['Mon','Tue','Wed','Thu','Fri','Sat','Sun']) grid.append(node('small', day));
  let selected;
  function select(button, day) {
    selected?.setAttribute('aria-pressed', 'false');
    selected = button;
    button.setAttribute('aria-pressed', 'true');
    detail.replaceChildren(node('strong', formatDate(day.date)), ' · ' + day.present + ' of ' + day.total + ' present');
    if (personal) {
      for (const item of stats.entries) {
        const mark = item.marks.find(m => m.date === day.date);
        if (mark) detail.append(node('p', item.name + ' · ' + (mark.present ? 'Present' : 'Absent') +
          (mark.corrected ? ' · Corrected' : ''), mark.present ? 'approved' : 'low'));
      }
    } else {
      const absent = stats.entries.filter(item => item.marks.some(m => m.date === day.date && !m.present));
      if (absent.length) {
        const list = node('details');
        list.append(node('summary', 'Absent (' + absent.length + ')'));
        for (const person of absent) list.append(node('p', person.name + ' · ' + person.roll_no));
        detail.append(list);
      }
    }
  }
  for (const cell of calendarCells(month, stats.days)) {
    if (!cell || !cell.day) {
      const blank = node('span', cell ? String(cell.n) : '');
      if (cell) blank.title = formatDate(cell.date) + ' · No closed class';
      grid.append(blank);
      continue;
    }
    const { date, day, level } = cell;
    const button = control(String(cell.n), () => select(button, day), level);
    button.title = formatDate(date) + ' · ' + day.present + ' of ' + day.total + ' present';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', 'false');
    grid.append(button);
    if (day === stats.days.at(-1)) select(button, day);
  }
  const key = node('div', '', 'map-key');
  for (const [level, text] of [['full','All present'],['partial','75% to under 100%'],['short','Below 75%'],['none','All absent'],['empty','No class']]) {
    key.append(node('span', text, level));
  }
  section.append(key, detail);
  return section;
}

function compareSubjects(items, personal) {
  const section = node('section', '', 'comparison');
  section.append(node('h2', 'Subject comparison'), node('p', personal
    ? 'Your attendance in each subject' : 'Attendance across visible subjects in this class'));
  for (const item of items) {
    const score = standing(item.present, item.total);
    const line = node('div', '', 'subject-rate');
    line.append(node('strong', item.name), node('span', score.rateLabel, score.below ? 'low' : ''));
    if (score.total) {
      const bar = node('progress');
      bar.max = item.total;
      bar.value = item.present;
      bar.setAttribute('aria-label', item.name + ' attendance');
      const track = node('div', '', 'rate-track');
      track.append(bar);
      line.append(track, node('small', score.present + ' / ' + score.total));
    }
    section.append(line);
  }
  if (items.some(item => item.total)) section.append(node('small', 'The marker shows the 75% target.'));
  return section;
}

function note(item, personal, month) {
  if (!item.total) return 'No classes';
  const left = remainingDates(month, el('today').dateTime, item.marks);
  if (!left) return item.below ? 'Below 75%' : 'At or above 75%';
  if (!item.below) {
    if (!personal) return 'At or above 75%';
    const safe = Math.min(item.canMiss, left);
    return safe
      ? 'Can miss ' + safe + (safe === 1 ? ' class' : ' classes') + ' and stay on target.'
      : 'Attend the next class to stay on target.';
  }
  if (item.needed > left) return 'Below 75%. Needs ' + item.needed + ' straight classes, more than the days left this month.';
  return 'Below 75%. Attend ' + item.needed + ' more ' + (item.needed === 1 ? 'class' : 'classes') + ' in a row to reach 75%.';
}

function rosterBreakdown(entries, month, title, focusLow) {
  const section = node('section');
  const low = entries.filter(item => item.below).sort((a, b) => a.present * b.total - b.present * a.total);
  const tools = node('div', '', 'roster-tools');
  const content = node('div');
  const all = control('All students', () => display(false));
  const filter = control('Below 75% (' + low.length + ')', () => display(true));
  const download = control('Export list', () => {
    const rows = [['Subject and class', 'Month', 'Name', 'Roll number', 'Attended', 'Total', 'Rate', 'Consecutive classes needed']];
    for (const item of low) rows.push([title, month, item.name, item.roll_no, item.present, item.total, item.rateLabel, item.needed]);
    saveFile(new Blob(['\ufeff', csv(rows)], { type: 'text/csv;charset=utf-8' }), 'below-75-' + month + '.csv');
  });
  download.disabled = !low.length;
  function display(filtered) {
    all.setAttribute('aria-pressed', String(!filtered));
    filter.setAttribute('aria-pressed', String(filtered));
    download.hidden = !filtered;
    content.replaceChildren(filtered && !low.length
      ? node('p', 'No students below 75% this month.', 'quiet') : tableFor(filtered ? low : entries, false, month));
  }
  tools.append(all, filter, download);
  section.append(tools, content);
  display(focusLow);
  return section;
}

function tableFor(entries, personal, month) {
  const table = node('table', '', 'breakdown report-marks');
  if (personal) table.classList.add('personal-marks');
  const head = table.createTHead().insertRow();
  for (const label of [personal ? 'Subject' : 'Student', 'Attended', 'Rate', 'Standing']) head.append(node('th', label));
  const body = table.createTBody();
  for (const item of entries) {
    const row = body.insertRow();
    const title = node('td', item.name);
    if (!personal) title.append(node('small', item.roll_no));
    if (personal && item.marks.length) {
      const dates = node('details');
      dates.append(node('summary', 'Class dates'));
      for (const mark of item.marks) {
        dates.append(node('p', formatDate(mark.date) + ' · ' + (mark.present ? mark.time?.slice(0, 5) || 'Present' : 'Absent') + (mark.corrected ? ' · Corrected' : '')));
      }
      title.append(dates);
    }
    const advice = note(item, personal, month);
    const status = node('td', advice, item.below ? 'low' : '');
    if (personal && item.total && !item.below && advice !== 'At or above 75%') status.prepend(node('strong', 'At or above 75%'), node('br'));
    row.append(title, node('td', item.present + ' / ' + item.total),
      node('td', item.rateLabel), status);
  }
  return table;
}

export function showReport(data, personal, title, focusLow = false) {
  const stats = summarize(data);
  const month = el('month').value;
  const below = stats.entries.filter(item => item.below).length;
  const descriptor = personal ? 'subjects' : 'students';
  const report = el('report');
  report.replaceChildren();
  const overview = node('div', '', 'overview');
  const total = node('strong', stats.rateLabel);
  overview.append(total, node('span', personal ? 'Overall attendance' : 'Class attendance'));
  if (below) overview.append(node('span', below + ' ' + (below === 1 ? descriptor.slice(0, -1) : descriptor) + ' below 75%', 'low'));
  const charts = node('div', '', 'report-charts');
  charts.append(attendanceMap(month, stats, personal), compareSubjects(personal ? stats.entries : data.comparison, personal));
  report.append(overview, charts, personal ? tableFor(stats.entries, true, month) : rosterBreakdown(stats.entries, month, title, focusLow),
    node('p', 'Only closed classes in this month count. Forecasts assume consecutive classes. The PDF includes the full report.', 'caption'));
  const button = el('pdf');
  button.disabled = !stats.total;
  button.onclick = async () => {
    const handler = button.onclick;
    button.disabled = true;
    try {
      const { makePdf } = await import('./pdf.js');
      const file = await makePdf({ title, month, stats, personal });
      saveFile(file, 'attendance-' + month + '.pdf');
    } catch {
      el('error').hidden = false;
      el('error').textContent = 'PDF creation failed. Reload the page and retry.';
    } finally {
      if (button.onclick === handler) button.disabled = false;
    }
  };
}
