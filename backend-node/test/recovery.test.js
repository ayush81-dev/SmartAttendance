const test = require('node:test');
const assert = require('node:assert/strict');
const { recoveryCodes, rateLimit } = require('../recovery');
const { archive, decode, restore } = require('../backup');

test('recovery codes are per account, replaceable, single-use and expire at ten minutes', () => {
  let now = 10;
  const codes = recoveryCodes(() => now);
  const first = { id: 8, revision: 3 };
  const old = codes.issue(first);
  const other = codes.issue({ id: 10, revision: 7 });
  const current = codes.issue(first);
  assert.equal(codes.take(old.code), null);
  assert.equal(codes.take(null), null);
  now += 599999;
  assert.equal(codes.take(current.code).revision, 3);
  assert.equal(codes.take(current.code), null);
  now++;
  assert.equal(codes.take(other.code), null);
});

test('recovery throttling expires independently of sign-in', () => {
  let now = 0;
  const attempt = rateLimit(() => now, 2);
  attempt();
  attempt();
  assert.throws(attempt, { status: 429 });
  now += 60000;
  attempt();
});

const example = { format: 'SmartAttendance/2', created: new Date().toISOString(), tables: {
  cohorts: [{ id: 1, department: 'Synthetic department', semester: 2, section: 'A' }],
  students: [], accounts: [], subjects: [], timetable: [], class_days: [], class_members: [],
  attendance: [], corrections: [], leave_requests: []
} };

test('restore rejects invalid timestamps and missing fields before connecting', async () => {
  for (const created of [null, '2026-02-31T12:00:00.000Z', 'invalid']) {
    await assert.rejects(restore(null, { ...example, created }), /Unsupported backup format/);
  }
  const tables = { ...example.tables, accounts: [{ id: 1 }] };
  await assert.rejects(restore(null, { ...example, tables }), /Invalid table/);
});

test('encrypted backup round-trips and rejects wrong passphrases and truncated archives', async () => {
  const password = 'local test passphrase';
  const bytes = await archive(example, password);
  assert.deepEqual(await decode(bytes, password), example);
  await assert.rejects(decode(bytes, 'different passphrase'), /verify/);
  await assert.rejects(decode(bytes.subarray(0, 50), password), /verify/);
});

test('restore refuses a populated database before executing any schema statements', async () => {
  const statements = [];
  const db = { getConnection: async () => ({
    query: async sql => { statements.push(sql); return [[{table:'accounts'}]]; }, rollback() {}, destroy() {}
  }) };
  await assert.rejects(restore(db, example), /empty database/);
  assert.deepEqual(statements, ['SHOW TABLES']);
});

test('an older backup restores existing accounts as active and new backups preserve suspension', async () => {
  const account = { id:1, username:'learner', role:'student', student_id:1, password_hash:'fictional', revision:1 };
  const data = { ...example, format:'SmartAttendance/1', tables:{...example.tables, accounts:[account]} };
  const pass = 'fictional archive password';
  const { ZipWriter, Uint8ArrayWriter, TextReader } = require('@zip.js/zip.js/index-native.js');
  const writer = new ZipWriter(new Uint8ArrayWriter(), {useWebWorkers:false});
  await writer.add('register.json', new TextReader(JSON.stringify(data)), {password:pass, encryptionStrength:3});
  const legacy = await decode(await writer.close(), pass);
  assert.equal(legacy.tables.accounts[0].active, 1);
  legacy.tables.accounts[0].active = 0;
  const current = await decode(await archive(legacy, pass), pass);
  assert.equal(current.tables.accounts[0].active, 0);
});
