const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { schoolClock } = require('../register');

// Executed after the existing browser flows, against disposable CI records.
module.exports = async function checkStudents(page, browser, url, adminPassword, db) {
  const read = async path => (await page.request.get(url + path)).json();
  const post = (path, data) => page.request.post(url + path, {data});
  const roster = await read('/students?cohortId=1');
  const person = roster.find(s => s.roll_no === 'T-01');
  const other = roster.find(s => s.roll_no === 'T-02');
  const move = data => post('/admin/students', {cohortId:1, students:[person], ...data});
  const access = action => post('/admin/private/student-access', {action, student:other, cohortId:1,
    username:'new-learner',adminPassword});
  const learner = await browser.newPage();
  const password = randomBytes(18).toString('hex');
  try {
    const {code} = await (await access('create')).json();
    assert.equal(code.length, 24);
    const login = () => learner.request.post(url + '/login', {data:{username:'new-learner',password}});
    assert.equal((await learner.request.post(url + '/recover', {data:{code,password}})).status(), 200);
    assert.equal((await login()).status(), 200);
    assert.equal((await learner.request.post(url + '/admin/students', {data:{}})).status(), 403);
    assert.equal((await access('suspend')).status(), 200);
    assert.equal((await learner.request.get(url + '/session')).status(), 401);
    assert.equal((await login()).status(), 401);
    const saved = await require('../backup').snapshot(db);
    assert.equal(saved.tables.accounts.find(row => row.username === 'new-learner').active, 0);
    assert.equal((await access('resume')).status(), 200);
    assert.equal((await login()).status(), 200);
    const changes = { action:'edit', students:[other], name:'Changed student', roll_no:'T-01' };
    assert.equal((await move(changes)).status(), 409);
    changes.roll_no = 'T-200';
    assert.equal((await move(changes)).status(), 200);
    assert.equal((await move(changes)).status(), 409);
    assert.equal((await learner.request.get(url + '/session')).status(), 401);
    const transfer = {action:'transfer',destination:2};
    assert.equal((await move(transfer)).status(), 409, 'open check-ins must be closed before transferring');
    const register = await read('/register?subjectId=2');
    const { date } = schoolClock()();
    const present = register.rows.filter(row => row.status === 'present').length;
    assert.equal((await post('/class-status', {date,subjectId:2,closed:true,total:register.rows.length,present})).status(), 200);
    assert.equal((await move(transfer)).status(), 200);
    assert.ok((await read('/students?cohortId=2')).some(s => s.id === person.id && s.registered));
    const original = await read('/register?subjectId=1');
    assert.equal(original.closed, true);
    assert.equal(original.rows[0].id, person.id);
    const historical = await read('/report?month=' + date.slice(0,7) + '&subjectId=1');
    assert.ok(historical.labels.some(s => s.id === person.id));
    assert.ok(historical.rows.some(s => s.id === person.id && s.corrected));
    const cohort = (await read('/session')).cohorts.find(c => c.id === 1);
    const personal = await require('../classes').report(db, {role:'student', student_id:person.id}, {month:date.slice(0,7)});
    assert.ok(personal.labels.some(s => s.id === 1 && s.name.includes('Sem ' + cohort.semester)));
    assert.ok(personal.rows.some(row => row.id === 1 && row.corrected));
    const dest = await post('/cohorts', {...cohort, id:null, semester:cohort.semester + 1});
    const { id } = await dest.json();
    const batch = (await read('/students?cohortId=1')).slice(0,2);
    const promote = {action:'promote', students:batch, destination:id};
    assert.equal((await move(promote)).status(), 200);
    assert.equal((await move(promote)).status(), 409);
    assert.equal((await read('/students?cohortId=' + id)).length, 2);
  } finally {
    await learner.close();
  }
};
