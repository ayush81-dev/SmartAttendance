const test = require('node:test');
const assert = require('node:assert/strict');
const { selection, checkDestination, manageStudents } = require('../students');

const row = { id: 1, name: 'Asha', roll_no: 'CS-001' };
const request = { cohortId: 1, students: [row], action: 'promote', destination: 2 };
const from = { id:1, semester:5, department:'CSE' };
const to = { id:2, semester:6, department:'cse' };

test('only a consecutive semester in the same department is a promotion', () => {
  checkDestination('promote', from, to);
  for (const wrong of [from, {...to,semester:7}, {...to,department:'ECE'}]) {
    assert.throws(() => checkDestination('promote', from, wrong), {status:400});
  }
  checkDestination('transfer', from, {...to,department:'ECE'});
  assert.throws(() => checkDestination('transfer', from, null), {status:409});
});

test('only promotions accept bulk selections and duplicate students are rejected', () => {
  for (const students of [[], [row,row], [null], Array(501).fill(row)]) {
    assert.throws(() => selection({...request,students}), {status:400});
  }
  assert.throws(() => selection({...request,action:'transfer',students:[row,{id:3}]}), {status:400});
  assert.throws(() => selection({...request,destination:1}), {status:400});
  const edit = selection({...request, action:'edit', name:' Asha   Rao ', roll_no:' cs-001 '});
  assert.deepEqual(edit.edit, { name:'Asha Rao', roll_no:'CS-001' });
});

test('one stale selection rolls back the entire move before changing any row', async () => {
  const events = [];
  const conn = {
    beginTransaction() {}, execute: async () => [[from,to]],
    query: async sql => { assert.match(sql,/^SELECT/); return [[row]]; },
    rollback() { events.push('rollback'); }, release() { events.push('release'); }
  };
  const db = { getConnection: async () => conn };
  await assert.rejects(manageStudents(db, {...request,students:[row,{id:2}]}), {status:409});
  assert.deepEqual(events,['rollback','release']);
});
