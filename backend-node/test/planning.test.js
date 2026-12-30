const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSlot, checkAssignment, changePlan } = require('../timetable');
const { correctionDetails, withClass } = require('../classes');

test('weekly slots have valid school days, clock times and room labels', () => {
  const slot = { weekday_no: 7, starts: '08:00', ends: '08:45', room: ' Lab 2 ' };
  assert.deepEqual(parseSlot(slot), [7, '08:00', '08:45', 'Lab 2']);
  for (const changes of [{ weekday_no: 0 }, { weekday_no: 8 }, { weekday_no: '4' }, { starts: '08:45' },
    { ends: '07:00' }, { starts: '00:60' }, { ends: '24:00' }, { room: 'A'.repeat(51) }]) {
    assert.throws(() => parseSlot({ ...slot, ...changes }), { status: 400 });
  }
});

test('corrections require a valid date, reason, revision and explicit mark', () => {
  const mark = { studentId: 9, subjectId: 1, date: '2024-02-29', reason: ' Roster verified ', revision: 0, present: true };
  assert.deepEqual(correctionDetails(mark), { id: 9, course: 1, reason: 'Roster verified' });
  for (const changes of [{ date: '2025-02-29' }, { reason: '  ' }, { reason: 'x'.repeat(241) },
    { present: 'false' }, { revision: -1 }, { revision: null }, { studentId: 0 }]) {
    assert.throws(() => correctionDetails({ ...mark, ...changes }), { status: 400 });
  }
});

test('teacher access requires a current assignment, including after the subject lock', async () => {
  const teacher = { role: 'teacher', id: 4 };
  checkAssignment(teacher, { teacher_id: 4 });
  checkAssignment({ role: 'admin' }, { teacher_id: null });
  for (const teacher_id of [null, 2]) assert.throws(() => checkAssignment(teacher, { teacher_id }), { status: 403 });
  const conn = {
    beginTransaction() {}, rollback() {}, release() {},
    execute: async () => [[{ id: 1, teacher_id: 6 }]]
  };
  await assert.rejects(withClass({ getConnection: async () => conn }, 1, '2026-01-04',
    () => assert.fail('Assignment changed while waiting for lock'), teacher), { status: 403 });
});

test('a failed timetable replacement rolls back the deletion and releases the connection', async () => {
  const events = [];
  const conn = {
    beginTransaction() { events.push('begin'); },
    query: async () => [[{ id: 2, cohort_id: 1, teacher_id: 3 }]],
    async execute(sql) {
      if (sql.includes('SELECT subject_id')) return [[{ subject_id: 2 }]];
      if (sql.includes('SELECT t.id')) return [[]];
      if (sql.startsWith('DELETE')) return events.push('delete');
      assert.match(sql, /^INSERT INTO timetable/);
      throw new Error('Insert failed');
    },
    commit() { events.push('commit'); },
    rollback() { events.push('rollback'); },
    release() { events.push('release'); }
  };
  const body = { action: 'save', subjectId: 2, id: 4, weekday_no: 2, starts: '09:00', ends: '10:00', room: '' };
  await assert.rejects(changePlan({ getConnection: async () => conn }, body), /Insert failed/);
  assert.deepEqual(events, ['begin', 'delete', 'rollback', 'release']);
});
