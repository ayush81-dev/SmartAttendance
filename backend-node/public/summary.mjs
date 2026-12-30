import { forecast } from './eligibility.mjs';

export function standing(present, total) {
  const { met, rate, rateLabel, needed, canMiss } = forecast(present, total);
  return { total, present, rate, rateLabel, below: met === false, needed, canMiss };
}

// Keep blank weekdays, days with no class and confirmed zero attendance distinct.
export function calendarCells(month, days) {
  const [year, number] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, number, 0)).getUTCDate();
  const byDate = new Map(days.map(day => [day.date, day]));
  const cells = Array(offset).fill(null);
  for (let n = 1; n <= count; n++) {
    const date = month + '-' + String(n).padStart(2, '0');
    const day = byDate.get(date);
    const level = !day?.total ? 'empty' : !day.present ? 'none' : day.present === day.total ? 'full' : day.below ? 'short' : 'partial';
    cells.push({ date, n, level, day });
  }
  return cells;
}

export function summarize({ labels, rows }) {
  const groups = new Map(labels.map(label => [label.id, { ...label, marks: [] }]));
  const dates = new Map();
  for (const row of rows) {
    groups.get(row.id)?.marks.push(row);
    if (!dates.has(row.date)) dates.set(row.date, []);
    dates.get(row.date).push(row);
  }
  function count(marks) {
    return standing(marks.filter(m => m.present).length, marks.length);
  }
  return {
    ...count(rows),
    days: [...dates].map(([date, marks]) => ({ date, ...count(marks) })),
    entries: [...groups.values()].map(item => ({ ...item, ...count(item.marks) }))
  };
}

// One register per subject per school day. Actual scheduled classes may be fewer.
export function remainingDates(month, today, marks) {
  if (month < today.slice(0, 7)) return 0;
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  if (month > today.slice(0, 7)) return last;
  return last - Number(today.slice(-2)) + (marks.some(mark => mark.date === today) ? 0 : 1);
}
