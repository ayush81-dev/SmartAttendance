const test = require('node:test');
const assert = require('node:assert/strict');
const { report } = require('../classes');

test('attendance forecast gives the last safe absence and first recovery class', async () => {
  const { forecast } = await import('../public/eligibility.mjs');
  assert.equal(forecast(0, 0).canMiss, null);
  assert.equal(forecast(3, 4).canMiss, 0);
  assert.equal(forecast(9, 10).canMiss, 2);
  assert.equal(forecast(2, 4).needed, 4);
  assert.equal(forecast(4, 5, 100).needed, null);
  assert.equal(forecast(1499, 1999).rate, 75);
  assert.equal(forecast(1499, 1999).met, false);
  assert.equal(forecast(1499, 1999).rateLabel, '<75%');
  assert.equal(forecast(3, 4).rateLabel, '75%');
  assert.equal(forecast(9999, 10000, 100).rateLabel, '<100%');
  for (const target of [1, 60, 75, 90, 99, 100]) {
    for (let n = 1; n <= 40; n++) for (let a = 0; a <= n; a++) {
      const score = forecast(a, n, target);
      if (score.met) {
        assert.ok(100 * a >= target * (n + score.canMiss));
        assert.ok(100 * a < target * (n + score.canMiss + 1));
      } else if (target < 100) {
        const k = score.needed;
        assert.ok(100 * (a + k) >= target * (n + k));
        assert.ok(100 * (a + k - 1) < target * (n + k - 1));
      }
    }
  }
});

test('calendar aligns Monday first and distinguishes absences from days off', async () => {
  const { calendarCells } = await import('../public/summary.mjs');
  const cells = calendarCells('2024-02', [
    {date:'2024-02-01', present:0, total:2},
    {date:'2024-02-03', present:1, total:2, below:true},
    {date:'2024-02-29', present:2, total:2}
  ]);
  assert.deepEqual(cells.slice(0, 3), [null,null,null]);
  assert.deepEqual(cells.slice(3, 6).map(c => c.level), ['none','empty','short']);
  assert.equal(cells.at(-1).level, 'full');
  assert.equal(cells.at(-1).n, 29);
  assert.equal(calendarCells('2025-02', []).at(-1).n, 28);
});

test('subject comparison uses the selected cohort and authenticated teacher', async () => {
  const calls = [];
  const db = { query: async () => [[]], execute: async (sql,args) => {
    calls.push({sql,args});
    return [[]];
  } };
  const query = {month:'2026-12', subjectId:'7', compare:'1', teacherId:'1'};
  await report(db, {role:'teacher',id:42}, query);
  const last = calls.at(-1);
  assert.match(last.sql, /s.teacher_id = \?/);
  assert.match(last.sql, /s.cohort_id = \(SELECT cohort_id/);
  assert.match(last.sql, /closed_by IS NOT NULL/);
  assert.deepEqual(last.args,['2026-12-01','2027-01-01',7,42]);
  const own = await report(db, {role:'student',student_id:9}, query);
  assert.equal(own.comparison, undefined);
  assert.deepEqual(calls.at(-1).args,['2026-12-01','2027-01-01',9]);
});

test('monthly forecast excludes elapsed days and an already closed class today', async () => {
  const { remainingDates } = await import('../public/summary.mjs');
  const today = '2024-02-28';
  assert.equal(remainingDates('2024-01', today, []), 0);
  assert.equal(remainingDates('2024-02', today, []), 2);
  assert.equal(remainingDates('2024-02', today, [{date:today}]), 1);
  assert.equal(remainingDates('2024-02', '2024-02-29', [{date:'2024-02-29'}]), 0);
});
