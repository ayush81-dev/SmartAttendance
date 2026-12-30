import { summarize } from './summary.mjs';
import { el, node, formatDate, saveFile } from './ui.js';

function chart(days) {
  const plot = node('figure');
  plot.append(node('figcaption', 'Attendance by class date'));
  if (!days.length) {
    plot.append(node('p', 'No closed classes this month.', 'no-days'));
    return plot;
  }
  const bars = node('div', '', 'plot');
  for (const day of days) {
    const column = node('div', '', 'bar');
    const value = node('meter');
    value.min = 0;
    value.max = 100;
    value.value = day.rate;
    const title = formatDate(day.date) + ' · ' + day.present + '/' + day.total + ' (' + day.rate + '%)';
    value.setAttribute('aria-label', title);
    column.title = title;
    column.append(value, node('span', day.date.slice(-2)));
    bars.append(column);
  }
  plot.append(bars);
  return plot;
}

function note(item, personal) {
  if (!item.total) return 'No classes';
  if (!item.below) return 'At or above 75%';
  if (!personal) return 'Below 75%';
  return 'Below 75%. Attend ' + item.needed + ' more ' + (item.needed === 1 ? 'class' : 'classes') + ' in a row to reach 75%.';
}

function tableFor(entries, personal) {
  const table = node('table', '', 'breakdown');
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
    row.append(title, node('td', item.present + ' / ' + item.total),
      node('td', item.total ? item.rate + '%' : '—'), node('td', note(item, personal), item.below ? 'low' : ''));
  }
  return table;
}

export function showReport(data, personal, title) {
  const stats = summarize(data);
  const month = el('month').value;
  const below = stats.entries.filter(item => item.below).length;
  const descriptor = personal ? 'subjects' : 'students';
  const report = el('report');
  report.replaceChildren();
  const overview = node('div', '', 'overview');
  const total = node('strong', stats.total ? stats.rate + '%' : '—');
  overview.append(total, node('span', personal ? 'Overall attendance' : 'Class attendance'));
  if (below) overview.append(node('span', below + ' ' + (below === 1 ? descriptor.slice(0, -1) : descriptor) + ' below 75%', 'low'));
  report.append(overview, chart(stats.days), tableFor(stats.entries, personal),
    node('p', 'Only closed classes in the selected month count towards the 75% target.', 'caption'));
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
