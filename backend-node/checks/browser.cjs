// CI uses a fresh schema and fake facial descriptors. No camera or real student records.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { chromium } = require('playwright-core');
const { createApp } = require('../app');
const { connect, checkSchema } = require('../config/db');
const { schoolClock } = require('../register');

async function run() {
  assert.equal(process.env.DB_NAME, 'register_test');
  const db = connect(process.env);
  let server, browser;
  try {
    await checkSchema(db);
    const face = {
      enroll: async () => JSON.stringify(Array(128).fill(0)),
      verify: async (image, stored) => {
        assert.equal(image, 'fixture');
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
    page.setDefaultTimeout(8000);
    await page.goto(url);
    await page.getByText(/Add your first student/).waitFor();
    await page.getByRole('button', { name: 'Add student' }).click();
    await page.getByLabel('Full name').fill('Test Student');
    await page.getByLabel('Roll number', { exact: true }).fill('T-01');
    await page.getByText('Save student').click();
    await page.getByRole('heading', { name: 'Register face' }).waitFor();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    const [[row]] = await db.query('SELECT id FROM students WHERE roll_no = ?', ['T-01']);
    const registration = await page.request.post(url + '/register-face', { data: { studentId: row.id } });
    assert.equal(registration.status(), 200);
    await page.reload();
    await page.getByRole('button', { name: /QR pass for Test Student/ }).click();
    const pass = page.getByAltText('Student QR pass');
    await pass.waitFor();
    const token = await pass.evaluate(async img => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = img.naturalWidth;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return window.jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data,
        canvas.width, canvas.height).data;
    });
    const marked = await page.request.post(url + '/mark-attendance', { data: { token, image: 'fixture' } });
    assert.equal(marked.status(), 200);
    await page.reload();
    await page.getByText('100%', { exact: true }).waitFor();
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 850 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.getByRole('link', { name: 'History' }).click();
    await page.getByRole('heading', { name: 'Attendance history' }).waitFor();
    await page.getByText('Test Student').first().waitFor();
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
