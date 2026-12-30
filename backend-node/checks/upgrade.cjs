// Called only on the disposable CI database, before the fresh installation test.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { connect, checkSchema } = require('../config/db');

async function run() {
  assert.equal(process.env.DB_NAME, 'register_test');
  assert.equal(process.env.CI, 'true');
  const db = connect(process.env);
  try {
    await db.query('CREATE TABLE students (id INT PRIMARY KEY, roll_no VARCHAR(40) UNIQUE)');
    await db.query(`CREATE TABLE attendance (
      student_id INT NOT NULL, date DATE NOT NULL, time TIME NOT NULL,
      UNIQUE KEY one_per_day (student_id, date),
      FOREIGN KEY (student_id) REFERENCES students(id))`);
    await db.query("INSERT INTO students VALUES (1, 'sample')");
    await db.query("INSERT INTO attendance VALUES (1, '2026-01-01', '08:00:00')");
    const sql = readFileSync('upgrade.sql', 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.split(';')) {
      if (statement.trim()) await db.query(statement);
    }
    await checkSchema(db);
    const [[row]] = await db.query('SELECT subject_id, recorded_by, date FROM attendance');
    assert.equal(row.subject_id, 1);
    assert.equal(row.recorded_by, null);
    assert.equal(row.date, '2026-01-01');
    await db.query(`RENAME TABLE attendance TO upgraded_attendance, students TO upgraded_students,
      staff TO upgraded_staff, subjects TO upgraded_subjects`);
  } finally {
    await db.end();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
