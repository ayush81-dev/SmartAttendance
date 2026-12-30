// This test runs with a fresh database, generated QR passes and a simulated camera.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createApp } = require('../app');
const { connect, checkSchema } = require('../config/db');
const { schoolClock } = require('../register');
const { hashPassword } = require('../auth');
const { randomBytes } = require('node:crypto');

async function run() {
  assert.equal(process.env.DB_NAME, 'register_test');
  const db = connect(process.env);
  let server, browser;
  try {
    await checkSchema(db);
    const password = randomBytes(20).toString('hex');
    for (const role of ['admin', 'teacher']) {
      await db.execute('INSERT INTO accounts (username, role, password_hash) VALUES (?, ?, ?)',
        [role, role, await hashPassword(password)]);
    }
    const face = {
      enroll: async () => JSON.stringify(Array(128).fill(0)),
      verify: async (frames, stored, actions) => {
        assert.equal(frames.length, 3);
        assert.ok(frames.every(frame => frame.startsWith('data:image/jpeg;base64,')));
        assert.deepEqual([...actions].sort(), ['eyes', 'mouth']);
        assert.equal(JSON.parse(stored).length, 128);
      }
    };
    server = createApp({ db, face, clock: schoolClock() }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async ({ video }) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 320;
        const context = canvas.getContext('2d');
        let code;
        if (video.facingMode.ideal === 'environment') {
          code = new Image();
          code.src = window.testPass;
          await code.decode();
        }
        const stream = canvas.captureStream(10);
        const timer = setInterval(() => {
          if (!stream.active) return clearInterval(timer);
          if (code) context.drawImage(code, 0, 0);
          else context.fillRect(0, 0, 320, 320);
        }, 80);
        return stream;
      };
    });

    const button = name => page.getByRole('button', { name, exact: true });
    async function signIn(role) {
      await page.getByLabel('Username').fill(role);
      await page.getByLabel('Password').fill(password);
      await button('Sign in').click();
      await button('Sign out').waitFor();
    }
    async function checkIn() {
      await button('QR pass for Test Student').click();
      const pass = page.getByAltText('Student QR pass');
      await pass.waitFor();
      await pass.evaluate(img => { window.testPass = img.src; });
      await button('Close').click();
      await button('Scan QR').click();
      await button('Start scanner').click();
      await button('Start camera').click();
      await button('Begin camera check').click();
      for (let i = 1; i <= 3; i++) await button('Capture ' + i + ' of 3').click();
      await page.getByText('100%', { exact: true }).waitFor();
    }
    assert.equal((await page.request.get(url + '/students')).status(), 401);
    await page.goto(url);
    await signIn('admin');
    await page.getByText(/Add your first student/).waitFor();
    await button('New subject').click();
    await page.getByLabel('Subject name').fill('Operating Systems');
    await button('Create subject').click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    await button('Add student').click();
    await page.getByLabel('Full name').fill('Test Student');
    await page.getByLabel('Roll number', { exact: true }).fill('T-01');
    await button('Save student').click();
    await button('Start camera').click();
    await button('Capture & register').click();
    await checkIn();
    await button('Sign out').click();
    await signIn('teacher');
    assert.equal(await button('Add student').count(), 0);
    assert.equal((await page.request.post(url + '/subjects', { data: { name: 'Other' } })).status(), 403);
    await page.getByLabel('Subject', { exact: true }).selectOption({ label: 'General' });
    await page.getByText('0%', { exact: true }).waitFor();
    await checkIn();
    const [rows] = await db.query('SELECT subject_id, recorded_by FROM attendance ORDER BY subject_id');
    assert.equal(rows.length, 2);
    assert.notEqual(rows[0].subject_id, rows[1].subject_id);
    assert.notEqual(rows[0].recorded_by, rows[1].recorded_by);
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 850 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('heading', { name: 'Attendance history' }).waitFor();
    await page.getByText('Test Student').first().waitFor();
    assert.equal(await page.locator('tbody tr').count(), 1);
    await page.getByRole('searchbox').fill('unknown');
    await page.getByText(/No matches/).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server?.close();
    await db.end();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
