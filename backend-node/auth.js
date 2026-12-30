const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { RequestError, studentId, subjectId } = require('./register');

const { recoveryCodes, rateLimit } = require('./recovery');
const derive = promisify(scrypt);
const lifetime = 8 * 60 * 60_000;
const cookie = { httpOnly: true, sameSite: 'strict', path: '/' };

function username(value) {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[a-z0-9_.-]{3,50}$/.test(name)) throw new RequestError(400, 'Use 3–50 letters, numbers, dots, hyphens or underscores.');
  return name;
}

async function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw new RequestError(400, 'Use a password of 12–128 characters.');
  }
  const key = await derive(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  return salt + ':' + key.toString('hex');
}

function adminOnly(req, res, next) {
  if (req.staff.role !== 'admin') throw new RequestError(403, 'Administrator access required.');
  next();
}

function sessionKey(req) {
  return /(?:^|;\s*)register_sid=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
}

function installSessions(app, db, now = Date.now) {
  const sessions = new Map();
  const loginAttempt = rateLimit(now, 10);
  const resetAttempt = rateLimit(now);
  const adminAttempt = rateLimit(now);
  const codes = recoveryCodes(now);
  const invalid = () => new RequestError(401, 'Incorrect username or password.');

  app.post('/login', async (req, res) => {
    const time = now();
    loginAttempt();
    const { password } = req.body || {};
    const name = username(req.body?.username);
    if (typeof password !== 'string' || password.length < 12 || password.length > 128) throw invalid();
    const [[account]] = await db.execute(
      'SELECT id, username, role, password_hash, revision FROM accounts WHERE username = ? AND active=1', [name]);
    const saved = account?.password_hash || '0'.repeat(32) + ':' + '0'.repeat(128);
    const supplied = await hashPassword(password, saved.split(':')[0]);
    if (supplied.length !== saved.length || !timingSafeEqual(Buffer.from(saved), Buffer.from(supplied)) || !account) {
      throw invalid();
    }
    for (const [key, session] of sessions) {
      if (session.until <= time || key === sessionKey(req)) sessions.delete(key);
    }
    const key = randomBytes(32).toString('base64url');
    sessions.set(key, { id: account.id, revision: account.revision, until: time + lifetime });
    res.cookie('register_sid', key, { ...cookie, maxAge: lifetime });
    res.json({ username: account.username, role: account.role });
  });

  app.post('/recover', async (req, res) => {
    resetAttempt();
    const { code, password } = req.body || {};
    if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
      throw new RequestError(400, 'Use a password of 12–128 characters.');
    }
    const invalidCode = new RequestError(400, 'Invalid or expired code. Ask your administrator for a new one.');
    const record = codes.take(code);
    if (!record) throw invalidCode;
    const hash = await hashPassword(password);
    const [result] = await db.execute(`UPDATE accounts SET password_hash=?, revision=revision+1
      WHERE id=? AND revision=? AND active=1 AND role IN ('teacher','student')`, [hash, record.id, record.revision]);
    if (!result.affectedRows) throw invalidCode;
    res.json({ changed: true });
  });

  app.post('/logout', (req, res) => {
    sessions.delete(sessionKey(req));
    res.clearCookie('register_sid', cookie);
    res.json({ signedOut: true });
  });

  app.use(async (req, res, next) => {
    const key = sessionKey(req);
    const session = sessions.get(key);
    if (session && session.until > now()) {
      const [[account]] = await db.execute(
        'SELECT id, username, role, student_id FROM accounts WHERE id = ? AND revision = ? AND active=1', [session.id, session.revision]);
      if (account) {
        req.staff = account;
        req.sessionRevision = session.revision;
        req.sessionKey = key;
        return next();
      }
    }
    sessions.delete(key);
    throw new RequestError(401, 'Sign in to access the register.');
  });

  // Recheck credentials for sensitive actions on the shared workstation.
  app.use('/admin/private', adminOnly, async (req, res, next) => {
    adminAttempt();
    const [[admin]] = await db.execute(`SELECT password_hash FROM accounts
      WHERE id=? AND revision=? AND role='admin'`, [req.staff.id, req.sessionRevision]);
    if (!admin) throw invalid();
    const supplied = await hashPassword(req.body?.adminPassword, admin.password_hash.split(':')[0]);
    if (!timingSafeEqual(Buffer.from(supplied), Buffer.from(admin.password_hash))) {
      throw new RequestError(403, 'Administrator password is incorrect.');
    }
    next();
  });

  app.post('/admin/private/student-access', async (req, res) => {
    const { action, student, cohortId } = req.body;
    const id = studentId(student?.id);
    const name = username(req.body.username);
    const identity = [id, subjectId(cohortId), student.roll_no];
    if (action === 'create') {
      // The generated secret is discarded. The student chooses a password with a one-time code.
      const hash = await hashPassword(randomBytes(32).toString('base64url'));
      try {
        const [result] = await db.execute(`INSERT INTO accounts (username,role,student_id,password_hash)
          SELECT ?, 'student', id, ? FROM students WHERE id=? AND cohort_id=? AND roll_no=?`, [name,hash,...identity]);
        if (!result.affectedRows) throw new RequestError(409, 'Student changed. Reload the roster.');
        return res.json(codes.issue({ id: result.insertId, revision: 1 }));
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new RequestError(409, 'Username or student already linked to an account.');
        throw error;
      }
    }
    if (!['suspend','resume'].includes(action)) throw new RequestError(400, 'Choose an account action.');
    const active = action === 'resume' ? 1 : 0;
    const [result] = await db.execute(`UPDATE accounts a JOIN students s ON s.id=a.student_id
      SET a.active=?, a.revision=a.revision+1
      WHERE s.id=? AND s.cohort_id=? AND s.roll_no=? AND a.username=? AND a.role='student' AND a.active<>?`,
    [active,...identity,name,active]);
    if (!result.affectedRows) throw new RequestError(409, 'Account changed. Reload the roster.');
    res.json({ active });
  });

  app.post('/admin/private/recovery', async (req, res) => {
    const target = username(req.body.username);
    const [[account]] = await db.execute(`SELECT id, revision FROM accounts
      WHERE username=? AND active=1 AND role IN ('teacher','student')`, [target]);
    if (!account) throw new RequestError(404, 'Choose an existing student or teacher username.');
    res.json(codes.issue(account));
  });
}

module.exports = { installSessions, hashPassword, username, adminOnly };
