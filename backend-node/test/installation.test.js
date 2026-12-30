const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const asset = file => readFileSync(join(__dirname, '..', 'public', file));

test('installed app starts on the role-aware home screen with correctly sized PNG icons', () => {
  const manifest = JSON.parse(asset('manifest.webmanifest'));
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(i => i.sizes === size + 'x' + size && i.purpose === 'any');
    const bytes = asset(icon.src);
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), size);
    assert.equal(bytes.readUInt32BE(20), size);
  }
});

test('the service worker leaves all API calls and non-app destinations alone', async () => {
  const origin = 'http://localhost:3000';
  let handler;
  const self = { location: { origin }, addEventListener(name, handle) {
    if (name === 'fetch') handler = handle;
  } };
  const fetch = async () => { throw new Error('Local server stopped'); };
  vm.runInNewContext(asset('sw.js').toString(), { self, URL, Response, fetch });
  function request(path, method = 'GET', mode = 'navigate') {
    let result;
    handler({ request: { method, mode, url: new URL(path, origin).href }, respondWith(value) { result = value; } });
    return result;
  }
  for (const path of ['/session', '/students', '/admin/private/backup', '/report', 'https://example.org/']) {
    assert.equal(request(path), undefined);
  }
  assert.equal(request('/', 'POST'), undefined);
  assert.equal(request('/login.html', 'GET', 'cors'), undefined);
  const response = await request('/');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.match(await response.text(), /Try again/);
});
