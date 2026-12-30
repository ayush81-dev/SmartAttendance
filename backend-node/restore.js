const { createInterface } = require('node:readline/promises');
const { Writable } = require('node:stream');
const { statSync, readFileSync } = require('node:fs');
const { connect } = require('./config/db');
const { decode, restore } = require('./backup');

async function main() {
  require('dotenv').config({ quiet: true });
  const [file, target] = process.argv.slice(2);
  if (!file || !target || !process.stdin.isTTY) {
    throw new Error('Use a terminal: npm run restore -- backup.zip --verify or npm run restore -- backup.zip empty_database');
  }
  if (target !== '--verify' && (!/^[a-zA-Z0-9_]{1,64}$/.test(target) || target.toLowerCase() === process.env.DB_NAME?.toLowerCase())) {
    throw new Error('Choose a separate, empty restore database.');
  }
  if (statSync(file).size > 34 * 1024 * 1024) throw new Error('Archive too large.');
  const mute = new Writable({ write(chunk, encoding, done) { done(); } });
  const cli = createInterface({ input: process.stdin, output: mute, terminal: true });
  let secret;
  try {
    process.stdout.write('Backup passphrase (hidden) ');
    secret = await cli.question('');
  } finally {
    cli.close();
    process.stdout.write('\n');
  }
  const data = await decode(readFileSync(file), secret);
  console.log('Verified', data.created, data.tables.students.length, 'students and', data.tables.attendance.length, 'check-ins.');
  if (target === '--verify') return;
  const db = connect({ ...process.env, DB_NAME: target });
  try {
    await restore(db, data);
    console.log('Restored to', target, 'using the configured MySQL server. Review before switching the application.');
  } finally {
    await db.end();
  }
}

main().catch(error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});
