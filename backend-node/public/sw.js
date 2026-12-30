// Serve a static recovery screen only when the local app cannot be reached.
// Never cache pages or intercept API, camera, pass, download or sign-in requests.
const pages = new Set(['/', '/index.html', '/login.html']);

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !pages.has(url.pathname)) return;
  event.respondWith(fetch(request).catch(() => new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Register unavailable · SmartAttendance</title>
  <style>
    body { margin:0; padding:0 8%; min-height:100dvh; display:grid; place-items:center;
      background:#f4f7f6; color:#112d36; font:16px/1.55 system-ui,sans-serif }
    main { max-width:27rem }
    strong { color:#09685e }
    h1 { line-height:1.15; letter-spacing:-.04em }
    a { display:inline-block; margin-top:10px; padding:11px 22px; background:#09685e;
      color:white; border-radius:8px; text-decoration:none; font-weight:600 }
  </style>
</head>
<body><main>
  <strong>SmartAttendance</strong>
  <h1>Register unavailable</h1>
  <p>Start the local server on this computer, then try again. Records are available only while the server is running.</p>
  <a href="/">Try again</a>
</main></body></html>`, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    }
  })));
});
