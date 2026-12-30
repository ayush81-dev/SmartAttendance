const { randomBytes, createHash } = require('node:crypto');
const { RequestError } = require('./register');

const digest = value => createHash('sha256').update(value).digest('hex');
const duration = 10 * 60_000;

// Store only a digest in memory. Restarting the local service cancels outstanding codes.
function recoveryCodes(now = Date.now) {
  const issued = new Map();

  function issue(account) {
    const time = now();
    for (const [key, entry] of issued) {
      if (entry.until <= time || entry.id === account.id) issued.delete(key);
    }
    const code = randomBytes(18).toString('base64url');
    issued.set(digest(code), { id: account.id, revision: account.revision, until: time + duration });
    return { code, expiresInMinutes: duration / 60000 };
  }

  function take(code) {
    if (typeof code !== 'string' || !/^[\w-]{24}$/.test(code)) return null;
    const key = digest(code);
    const record = issued.get(key);
    issued.delete(key);
    return record?.until > now() ? record : null;
  }
  return { issue, take };
}

function rateLimit(now, limit = 8) {
  const times = [];
  return () => {
    const time = now();
    while (times.length && times[0] <= time - 60_000) times.shift();
    if (times.length >= limit) throw new RequestError(429, 'Too many attempts. Try again in one minute.');
    times.push(time);
  };
}

module.exports = { recoveryCodes, rateLimit };
