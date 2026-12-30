const mysql = require('mysql2/promise');

function connect(env) {
  return mysql.createPool({
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    dateStrings: true,
    jsonStrings: true,
    connectionLimit: 8,
    queueLimit: 50
  });
}

async function withTransaction(db, work) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// The write path relies on these constraints even with concurrent requests.
async function checkSchema(db) {
  const [indexes] = await db.query(`
    SELECT TABLE_NAME AS tbl, GROUP_CONCAT(COLUMN_NAME ORDER BY COLUMN_NAME) AS cols
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND NON_UNIQUE = 0 AND SUB_PART IS NULL
    GROUP BY TABLE_NAME, INDEX_NAME`);
  if (indexes.some(row => row.tbl === 'attendance' && row.cols === 'date,student_id')) {
    throw new Error('The previous daily index still exists. See docs/upgrades.md.');
  }
  for (const [table, columns] of [['students', 'roll_no'], ['attendance', 'date,student_id,subject_id'],
    ['accounts', 'username'], ['class_days', 'date,subject_id'], ['class_members', 'class_id,student_id'], ['subjects', 'cohort_id,name'],
    ['cohorts', 'department,section,semester'], ['leave_requests', 'id'],
    ['timetable', 'subject_id,weekday_no'], ['corrections', 'id']]) {
    if (!indexes.some(row => row.tbl === table && row.cols === columns)) {
      throw new Error(`Missing unique index on ${table} (${columns}). See README setup.`);
    }
  }
  try {
    await db.query('SELECT active FROM accounts LIMIT 0');
  } catch (err) {
    if (err.code === 'ER_BAD_FIELD_ERROR') throw new Error('Student access controls require migrations/005_account_status.sql. See docs/upgrades.md.');
    throw err;
  }
}

module.exports = { connect, checkSchema, withTransaction };
