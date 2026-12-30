const { ZipReader, ZipWriter, Uint8ArrayReader, Uint8ArrayWriter, TextReader } = require('@zip.js/zip.js/index-native.js');
const { RequestError } = require('./register');
const { readFileSync } = require('node:fs');
const path = require('node:path');

// Dependency order also determines the order of inserts on restore.
const columns = {
  cohorts: 'id department semester section',
  students: 'id name roll_no face_encoding created_at cohort_id',
  accounts: 'id username role student_id password_hash revision active',
  subjects: 'id name teacher_id cohort_id',
  timetable: 'id subject_id weekday_no starts ends room',
  class_days: 'id subject_id date closed_by',
  class_members: 'class_id student_id',
  attendance: 'id student_id subject_id recorded_by date time qr_verified face_verified status',
  corrections: 'id class_id student_id actor_id was_present present reason changed_at',
  leave_requests: 'id student_id subject_id starts ends reason status requested_at decided_by decided_at'
};
const tables = Object.keys(columns);
const format = 'SmartAttendance/2';
const limit = 32 * 1024 * 1024;
const fileName = 'register.json';
const options = { useWebWorkers: false };

function validateBackup(data) {
  // Older backups predate access suspension. Every account was active.
  if (data?.format === 'SmartAttendance/1' && Array.isArray(data.tables?.accounts)) {
    data = { ...data, format, tables: { ...data.tables, accounts: data.tables.accounts.map(row => ({ ...row, active: 1 })) } };
  }
  if (data?.format !== format || typeof data.created !== 'string' || !Number.isFinite(Date.parse(data.created)) ||
      new Date(data.created).toISOString() !== data.created ||
      !data.tables || Object.keys(data.tables).length !== tables.length) {
    throw new Error('Unsupported backup format.');
  }
  for (const table of tables) {
    const fields = columns[table].split(' ');
    const rows = data.tables[table];
    if (!Array.isArray(rows) || rows.some(row => !row || Object.keys(row).length !== fields.length ||
        fields.some(k => !Object.hasOwn(row, k) || (row[k] !== null && !['number','string'].includes(typeof row[k]))))) {
      throw new Error('Invalid table in backup: ' + table);
    }
  }
  if (data.tables.accounts.some(row => ![0,1].includes(row.active))) throw new Error('Invalid account state.');
  return data;
}

async function snapshot(db) {
  const conn = await db.getConnection();
  const data = { format, created: new Date().toISOString(), tables: {} };
  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
    let bytes = 0;
    for (const table of tables) {
      const order = table === 'class_members' ? 'class_id, student_id' : 'id';
      const rows = data.tables[table] = [];
      for (;;) {
        const [part] = await conn.query('SELECT ' + columns[table].split(' ').join(', ') +
          ' FROM ' + table + ' ORDER BY ' + order + ' LIMIT 1000 OFFSET ' + rows.length);
        bytes += Buffer.byteLength(JSON.stringify(part));
        if (bytes > limit - 1024) throw new RequestError(413, 'Register exceeds the 32 MiB export limit. Use a database backup tool.');
        rows.push(...part);
        if (part.length < 1000) break;
      }
    }
    await conn.commit();
    return validateBackup(data);
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    // Avoid returning a changed session time zone to the application pool.
    conn.destroy();
  }
}

async function archive(data, password) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), options);
  await writer.add(fileName, new TextReader(JSON.stringify(validateBackup(data))), { password, encryptionStrength: 3 });
  return Buffer.from(await writer.close());
}

async function decode(bytes, password) {
  const reader = new ZipReader(new Uint8ArrayReader(bytes), options);
  try {
    const entries = await reader.getEntries();
    const [file] = entries;
    if (entries.length !== 1 || file.filename !== fileName || !file.encrypted || !file.extraFieldAES ||
        file.uncompressedSize > limit) throw new Error('Invalid archive.');
    const chunks = [];
    let size = 0;
    await file.getData(new WritableStream({ write(chunk) {
      size += chunk.length;
      if (size > limit) throw new Error('Archive too large.');
      chunks.push(chunk);
    } }), { password, checkAuthenticationCode: true });
    return validateBackup(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  } catch {
    throw new Error('Could not verify the backup. Check the passphrase and file.');
  } finally {
    await reader.close();
  }
}

async function restore(db, data) {
  data = validateBackup(data);
  const conn = await db.getConnection();
  try {
    const [existing] = await conn.query('SHOW TABLES');
    if (existing.length) throw new Error('Restore requires a separate, empty database.');
    await conn.query("SET time_zone = '+00:00'");
    // Only use schema statements bundled with the app. No SQL is read from the archive.
    const schema = readFileSync(path.join(__dirname, 'schema.sql'), 'utf8').replace(/^--.*$/gm, '');
    for (const sql of schema.split(';').map(s => s.trim()).filter(Boolean)) {
      if (/^INSERT INTO (subjects|cohorts) /i.test(sql)) continue;
      if (!/^(CREATE|ALTER) TABLE /i.test(sql)) throw new Error('Unexpected schema statement.');
      await conn.query(sql);
    }
    await conn.beginTransaction();
    for (const table of tables) {
      const fields = columns[table].split(' ');
      const rows = data.tables[table];
      for (let offset = 0; offset < rows.length; offset += 100) {
        const batch = rows.slice(offset, offset + 100);
        const placeholders = '(' + fields.map(() => '?').join(',') + ')';
        await conn.execute('INSERT INTO ' + table + ' (' + fields.join(',') + ') VALUES ' +
          batch.map(() => placeholders).join(','), batch.flatMap(row => fields.map(k => row[k])));
      }
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.destroy();
  }
}

function installBackup(app, db, adminOnly) {
  let active = false;
  app.post('/admin/private/backup', adminOnly, async (req, res) => {
    const { passphrase, adminPassword } = req.body || {};
    if (typeof passphrase !== 'string' || passphrase.trim().length < 16 || passphrase.length > 128 || passphrase === adminPassword) {
      throw new RequestError(400, 'Choose a separate backup passphrase of 16–128 characters.');
    }
    if (active) throw new RequestError(409, 'Another backup is running.');
    active = true;
    try {
      const content = await archive(await snapshot(db), passphrase);
      res.attachment('SmartAttendance.zip').type('application/zip').send(content);
    } finally {
      active = false;
    }
  });
}

module.exports = { snapshot, archive, decode, restore, installBackup };
