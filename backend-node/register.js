const { randomBytes, randomInt } = require('node:crypto');

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function studentId(id) {
  if (!['string', 'number'].includes(typeof id) || !/^[1-9]\d{0,9}$/.test(id) || Number(id) > 4294967295) {
    throw new RequestError(400, 'Invalid student ID.');
  }
  return Number(id);
}

function studentDetails({ name, roll_no }) {
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  roll_no = typeof roll_no === 'string' ? roll_no.trim().toUpperCase() : '';
  if (!name || name.length > 100 || /\p{Cc}/u.test(name)) {
    throw new RequestError(400, 'Enter a name of up to 100 characters.');
  }
  if (!/^[A-Z0-9][A-Z0-9._/-]{0,39}$/.test(roll_no)) {
    throw new RequestError(400, 'Use a roll number with letters, digits, dots, slashes, underscores or hyphens.');
  }
  return { name, roll_no };
}

function schoolClock(timeZone = 'Asia/Kolkata') {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  });
  return (instant = new Date()) => {
    const parts = Object.fromEntries(format.formatToParts(instant).map(p => [p.type, p.value]));
    const { year, month, day, hour, minute, second } = parts;
    return { date: `${year}-${month}-${day}`, time: `${hour}:${minute}:${second}` };
  };
}

function subjectId(value) {
  if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d{0,9}$/.test(value) || Number(value) > 4294967295) {
    throw new RequestError(400, 'Choose a subject.');
  }
  return Number(value);
}

// Every challenge belongs to a pass, its issuing session and one subject.
class Passes {
  #active = new Map();

  issue(id, subject, session, now = Date.now()) {
    const expiresAt = now + 5 * 60_000;
    const token = randomBytes(24).toString('base64url');
    for (const [key, entry] of this.#active) {
      if (entry.expiresAt <= now || (entry.id === id && entry.subject === subject && entry.session === session)) {
        this.#active.delete(key);
      }
    }
    this.#active.set(token, { id, subject, session, expiresAt });
    return { token, expiresAt };
  }

  resolve(token, subject, session, now = Date.now()) {
    const pass = this.#active.get(token);
    if (!pass || now >= pass.expiresAt || pass.subject !== subject || pass.session !== session) {
      throw new RequestError(400, 'Invalid pass. Check the subject or generate a new QR code.');
    }
    return pass;
  }

  challenge(pass, now = Date.now()) {
    const actions = randomInt(2) ? ['eyes', 'mouth'] : ['mouth', 'eyes'];
    pass.challenge = { id: randomBytes(18).toString('base64url'), actions,
      until: Math.min(pass.expiresAt, now + 45_000) };
    return pass.challenge;
  }

  take(pass, challengeId, now = Date.now()) {
    const challenge = pass.challenge;
    if (!challenge || challenge.id !== challengeId || challenge.until <= now) {
      throw new RequestError(400, 'Start a fresh camera check.');
    }
    delete pass.challenge;
    return challenge.actions;
  }

  consume(token, pass) {
    this.resolve(token, pass.subject, pass.session);
    this.#active.delete(token);
  }
}

module.exports = { Passes, RequestError, studentId, subjectId, studentDetails, schoolClock };
