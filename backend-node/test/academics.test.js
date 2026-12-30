const test = require('node:test');
const assert = require('node:assert/strict');
const { cohortDetails, normalizeRoster, importStudents, leaveDetails, validDate } = require('../academics');

test('sections have distinct labels and a positive semester', () => {
  const input = { department: ' Computer  Science ', semester: 5, section: ' b ' };
  assert.deepEqual(cohortDetails(input), ['Computer Science', 5, 'B']);
  for (const change of [{ semester: 0 }, { semester: 2.3 }, { department: '' }, { section: '  ' }]) {
    assert.throws(() => cohortDetails({ ...input, ...change }), { status: 400 });
  }
});

test('roster cleanup preserves leading zeros and rejects repeated rolls before any write', async () => {
  const row = { name: ' Neha   Singh ', roll_no: '0012' };
  assert.deepEqual(normalizeRoster([row]), [{ name: 'Neha Singh', roll_no: '0012' }]);
  for (const rows of [[], [row, row], [{...row, roll_no: 'a'}, {...row, roll_no: ' A '}], [null], Array(501).fill(row)]) {
    assert.throws(() => normalizeRoster(rows), { status: 400 });
  }
  const calls = [];
  const db = { query: async (sql,args) => { calls.push([sql,args]); return [[]]; } };
  await importStudents(db, { cohortId: 3, preview: true, rows: [row] });
  assert.equal(calls.length, 1);
  assert.match(calls[0][0], /^SELECT/);
  await importStudents(db, { cohortId: 3, preview: false, rows: [row] });
  assert.deepEqual(calls[2][1], [[[3,'Neha Singh','0012']]]);
  await assert.rejects(importStudents({ query: async () => [[row]] }, { cohortId: 3, rows: [row], preview: false }), { status: 409 });
});

test('leave periods use real calendar dates and one line of explanation', () => {
  const request = { starts: '2028-02-29', ends: '2028-03-01', reason: ' Family event ' };
  assert.deepEqual(leaveDetails(request), ['2028-02-29','2028-03-01','Family event']);
  assert.equal(validDate('2026-02-29'), false);
  for (const change of [{ starts:'2028-03-04' }, { ends:'2028-13-10' }, { reason:' ' }, { reason:'a\nb' }]) {
    assert.throws(() => leaveDetails({ ...request, ...change }), { status: 400 });
  }
});

test('eligibility counts approved absences only if selected and never subtracts presence', async () => {
  const { estimate } = await import('../public/eligibility.mjs');
  const marks = [{ present: 1, excused: 1 }, {present: 1}, { present: 0, excused: 1 }, { present: 0 }];
  assert.equal(estimate(marks, 75, false).needed, 4);
  assert.equal(estimate(marks, 75, true).needed, 1);
  assert.equal(estimate(marks, 75, true).attended, 2);
  assert.equal(estimate(marks, 50, false).met, true);
  assert.equal(estimate(marks, 100, false).needed, null);
  assert.equal(estimate([], 75, false).met, null);
  assert.equal(estimate([{present: false,excused: true}], 75, true).rate, null);
  assert.throws(() => estimate([], 101, true), RangeError);
});
