const { randomBytes } = require('node:crypto');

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

// A single classroom server holds one active pass per student. Restarting invalidates all passes.
class Passes {
  #active = new Map();

  issue(id, now = Date.now()) {
    const expiresAt = now + 5 * 60_000;
    const token = randomBytes(24).toString('base64url');
    for (const [key, entry] of this.#active) {
      if (entry.id === id || entry.expiresAt <= now) this.#active.delete(key);
    }
    this.#active.set(token, { id, expiresAt });
    return { token, expiresAt };
  }

  resolve(token, now = Date.now()) {
    const pass = this.#active.get(token);
    if (!pass || now >= pass.expiresAt) {
      this.#active.delete(token);
      throw new RequestError(400, 'Pass expired or invalid. Generate a new QR code.');
    }
    return pass.id;
  }

  consume(token) {
    this.resolve(token);
    this.#active.delete(token);
  }
}

module.exports = { Passes, RequestError, studentId, studentDetails, schoolClock };
