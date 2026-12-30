const test = require('node:test');
const assert = require('node:assert/strict');
const { monthRange, report, setClosed, withClass } = require('../classes');

test('monthly bounds include December and exclude the next year', () => {
  assert.deepEqual(monthRange('2026-12'), ['2026-12-01', '2027-01-01']);
  for (const value of ['2026-02-01', '2026-00', '2026-13', ['2026-04']]) assert.throws(() => monthRange(value));
});

test('student queries are scoped to the signed-in student, even with extra parameters', async () => {
  const db = {
    execute: async (sql, params) => {
      assert.match(sql, /m.student_id = \?/);
      assert.deepEqual(params, ['2026-01-01', '2026-02-01', 7]);
      return [[]];
    },
    query: async sql => { assert.match(sql, /FROM subjects/); return [[]]; }
  };
  await report(db, { role: 'student', student_id: 7 }, { month: '2026-01', studentId: 99, subjectId: 1 });
});

test('class write failures roll back and release the connection', async () => {
  const events = [];
  const conn = {
    beginTransaction() {}, execute: async () => [[{ id: 1 }]],
    rollback: () => events.push('rollback'), release: () => events.push('release')
  };
  await assert.rejects(withClass({ getConnection: async () => conn }, 1, '2026-01-02', () => {
    throw new Error('not saved');
  }), /not saved/);
  assert.deepEqual(events, ['rollback', 'release']);
});

test('a tab left open overnight cannot close the next day', async () => {
  await assert.rejects(setClosed({}, { id: 1, role: 'admin' }, '2026-01-02', { subjectId: 2, date: '2026-01-01', closed: true }), /Refresh/);
});

test('75% threshold is exact and a student with no classes is ungraded', async () => {
  const { standing, summarize } = await import('../public/summary.mjs');
  assert.equal(standing(3, 4).below, false);
  assert.equal(standing(2, 3).needed, 1);
  assert.equal(standing(2, 4).needed, 4);
  assert.equal(standing(0, 0).rate, null);
  assert.equal(standing(0, 0).below, false);
  const report = summarize({ labels: [{ id: 1 }, { id: 2 }], rows: [
    { id: 1, date: '2026-01-01', present: 1 }, { id: 1, date: '2026-01-02', present: 0 },
    { id: 2, date: '2026-01-02', present: 1 }
  ] });
  assert.equal(report.entries[1].rate, 100);
  assert.equal(report.days[1].rate, 50);
  assert.equal(report.rate, 66.7);
});

test('a stale attendance count cannot close the class', async () => {
  const conn = {
    beginTransaction() {}, rollback() {}, release() {},
    execute: async sql => {
      if (sql.includes('FROM subjects WHERE id = ? FOR UPDATE')) return [[{ id: 2 }]];
      if (sql.includes('FROM class_days')) return [[{ id: 8, closed_by: null }]];
      if (sql.includes('FROM students')) return [[{ id: 1, present: 1 }, { id: 2, present: 1 }]];
      assert.fail('Unexpected write before checking the register');
    }
  };
  const body = { subjectId: 2, date: '2026-01-02', closed: true, total: 2, present: 1 };
  await assert.rejects(setClosed({ getConnection: async () => conn }, { id: 7, role: 'admin' }, body.date, body), { status: 409 });
});

test('reclosing a class adds only the newly enrolled students to its roster', async () => {
  const events = [];
  const conn = {
    beginTransaction() {}, commit() { events.push('commit'); }, rollback() {}, release() {},
    execute: async (sql, args) => {
      if (sql.includes('FROM subjects WHERE id = ? FOR UPDATE')) return [[{ id: 2 }]];
      if (sql.includes('FROM class_days')) return [[{ id: 8, closed_by: null }]];
      if (sql.includes('FROM students')) return [[{ id: 12, present: 1 }, { id: 15, present: 0 }]];
      if (sql.includes('FROM class_members')) return [[{ student_id: 12 }]];
      assert.match(sql, /UPDATE class_days/);
      events.push(args);
    },
    query: async (sql, [rows]) => {
      assert.match(sql, /INSERT INTO class_members/);
      events.push(rows);
    }
  };
  const body = { subjectId: 2, date: '2026-01-02', closed: true, total: 2, present: 1 };
  await setClosed({ getConnection: async () => conn }, { id: 7, role: 'admin' }, body.date, body);
  assert.deepEqual(events, [[[8, 15]], [7, 8], 'commit']);
});
