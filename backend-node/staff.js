// Local provisioning keeps the first administrator and password resets out of the public API.
const readline = require('node:readline/promises');
const { Writable } = require('node:stream');
const { connect } = require('./config/db');
const { username, hashPassword } = require('./auth');

async function readPassword() {
  if (!process.stdin.isTTY) throw new Error('Run this command in a terminal.');
  const mute = new Writable({ write(chunk, encoding, done) { done(); } });
  const terminal = readline.createInterface({ input: process.stdin, output: mute, terminal: true });
  try {
    process.stdout.write('Password (12–128 characters, hidden) ');
    const first = await terminal.question('');
    process.stdout.write('\nConfirm password ');
    const second = await terminal.question('');
    if (first !== second) throw new Error('Passwords did not match.');
    return first;
  } finally {
    terminal.close();
    process.stdout.write('\n');
  }
}

async function main() {
  require('dotenv').config({ quiet: true });
  const [command, login, role] = process.argv.slice(2);
  if (!['create', 'reset'].includes(command) || (command === 'create' && !['admin', 'teacher'].includes(role))) {
    throw new Error('Use npm run staff -- create <username> <admin|teacher> or npm run staff -- reset <username>');
  }
  const name = username(login);
  const hash = await hashPassword(await readPassword());
  const db = connect(process.env);
  try {
    if (command === 'create') {
      await db.execute('INSERT INTO staff (username, role, password_hash) VALUES (?, ?, ?)', [name, role, hash]);
    } else {
      const [result] = await db.execute(
        'UPDATE staff SET password_hash = ?, revision = revision + 1 WHERE username = ?', [hash, name]);
      if (!result.affectedRows) throw new Error('Account not found.');
    }
    console.log('Account saved for ' + name);
  } finally {
    await db.end();
  }
}

main().catch(error => {
  console.error(error.code === 'ER_DUP_ENTRY' ? 'Username already exists.' : error.code || error.message);
  process.exitCode = 1;
});
