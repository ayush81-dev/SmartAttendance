// Build a standalone demo using the same register, charts and PDF renderer as the local app.
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.resolve(__dirname, '../public', file), 'utf8');
const svg = file => 'data:image/svg+xml;base64,' + Buffer.from(read(file)).toString('base64');
const pdfLib = fs.readFileSync(require.resolve('pdf-lib/dist/pdf-lib.min.js'), 'utf8')
  .replace(/^\/\/# sourceMappingURL=.*$/gm, '');
const license = fs.readFileSync(require.resolve('pdf-lib/LICENSE.md'), 'utf8');
const zipDir = path.dirname(require.resolve('@zip.js/zip.js/package.json'));
const zipLib = fs.readFileSync(path.join(zipDir, 'dist/zip-native.min.js'), 'utf8');
const zipLicense = fs.readFileSync(path.join(zipDir, 'LICENSE'), 'utf8');
const style = read('styles.css').replace('campus.svg', svg('campus.svg')).replace('quad.svg', svg('quad.svg')) + '\n' +
  '.demo {display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 0;' +
  'color:var(--secondary);font-size:12px;border-bottom:1px solid var(--line)}' +
  '.demo button{height:32px;color:var(--accent);font-size:12px}';

// All shared modules use named exports. Validate the combined scope before writing.
const modules = ['ui.js', 'forms.js', 'summary.mjs', 'records.mjs', 'pdf.js', 'reports.js', 'planning.js', 'eligibility.mjs', 'academics.js', 'dashboard.js', 'notifications.js', 'students.js', 'roster-import.js', '../checks/sample.js', 'app.js'];
const source = modules.map(read).join('\n')
  .replace(/^import .*$/gm, '').replace(/^export /gm, '')
  .replace("const { makePdf } = await import('./pdf.js');", '')
  .replaceAll('icons.svg#', '#icon-')
  .replaceAll('sessionStorage.', 'previewStorage.')
  .replace("new BroadcastChannel('register-account')", '{}');
const script = "'use strict';\n(() => {\n" + source + '\n})();';
new (require('node:vm').Script)(script);
const tag = code => '<script>' + code.replace(/<\/script/gi, '<\\/script') + '\n</script>';
const html = read('index.html')
  .replace(/  <link rel="(manifest|apple-touch-icon)"[^>]*>\n/g, '')
  .replaceAll('mark.svg', svg('mark.svg')).replaceAll('icons.svg#', '#icon-')
  .replace('<link rel="stylesheet" href="styles.css">', () => '<style>' + style + '</style>')
  .replace(/<script .*?<\/script>/g, '')
  .replace('<body>', () => '<body><div hidden>' + read('icons.svg').replaceAll('id="', 'id="icon-') + '</div>')
  .replace('<button id="logout"', '<button hidden id="logout"')
  .replace('<main hidden>', '<main hidden><aside class="demo">Offline sample · Changes reset on reload' +
    '<button id="switch">View as student</button></aside>')
  .replace('</body>', () => '<!-- pdf-lib\n' + license + ' -->\n' + tag(pdfLib) + '<!-- zip.js\n' + zipLicense + ' -->\n' + tag(zipLib) + tag(script) + '</body>');
const ids = [...html.split('<script>')[0].matchAll(/ id="([^"]+)"/g)].map(match => match[1]);
if (new Set(ids).size !== ids.length) throw new Error('Duplicate preview element IDs');
const output = path.resolve(__dirname, '../../SmartAttendance-Preview.html');
fs.writeFileSync(output, html);
console.log('Offline preview saved to ' + output);
