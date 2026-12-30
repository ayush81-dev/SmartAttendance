import { request } from './api.js';
import { el, node, saveFile } from './ui.js';
import { control, field } from './planning.js';

const sheetNS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNS = 'http://schemas.openxmlformats.org/package/2006/relationships';

async function template() {
  const zip = window.zip;
  const file = new zip.ZipWriter(new zip.BlobWriter('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), { useWebWorkers: false });
  const parts = {
    '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    </Types>`,
    '_rels/.rels': `<Relationships xmlns="${packageNS}"><Relationship Id="rId1" Type="${relNS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${sheetNS}" xmlns:r="${relNS}"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${packageNS}"><Relationship Id="rId1" Type="${relNS}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${sheetNS}"><cols><col min="1" max="2" width="28" customWidth="1"/></cols><sheetData>
      <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Roll number</t></is></c></row>
    </sheetData></worksheet>`
  };
  for (const [name, xml] of Object.entries(parts)) await file.add(name, new zip.TextReader(xml), { level: 0 });
  saveFile(await file.close(), 'student-roster.xlsx');
}

const elements = (parent, tag) => Array.from(parent.getElementsByTagNameNS('*', tag));

async function readSheet(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > 2 * 1024 * 1024) {
    throw new Error('Choose an .xlsx workbook up to 2 MB.');
  }
  const zip = window.zip;
  const reader = new zip.ZipReader(new zip.BlobReader(file), { useWebWorkers: false });
  try {
    const entries = new Map();
    for await (const part of reader.getEntriesGenerator()) {
      if (entries.size >= 256 || part.encrypted || entries.has(part.filename)) throw new Error('Use a simple, unencrypted workbook.');
      entries.set(part.filename, part);
    }
    async function xml(name) {
      const part = entries.get(name);
      const limit = 4 * 1024 * 1024;
      if (!part || part.uncompressedSize > limit) throw new Error('Invalid or oversized worksheet. Use the template.');
      let size = 0;
      const chunks = [];
      await part.getData(new WritableStream({ write(chunk) {
        size += chunk.byteLength;
        if (size > limit) throw new Error('Worksheet too large.');
        chunks.push(chunk);
      } }), { checkSignature: true });
      const source = await new Blob(chunks).text();
      if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Unsupported worksheet XML.');
      const doc = new DOMParser().parseFromString(source, 'application/xml');
      if (elements(doc, 'parsererror').length) throw new Error('Unable to read workbook XML.');
      return doc;
    }
    const first = elements(await xml('xl/workbook.xml'), 'sheet')[0];
    const link = first?.getAttributeNS(relNS, 'id') || first?.getAttribute('r:id');
    const rel = elements(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').find(r => r.getAttribute('Id') === link);
    const target = rel?.getAttribute('Target') || '';
    if (!/^([/]xl[/])?worksheets[/][^/]+\.xml$/.test(target)) throw new Error('Use a standard first worksheet.');
    const sheet = await xml(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
    const lookup = entries.has('xl/sharedStrings.xml') ? elements(await xml('xl/sharedStrings.xml'), 'si') : [];
    const text = item => item ? elements(item, 't').map(t => t.textContent).join('') : '';
    const rows = [];
    for (const row of elements(sheet, 'row')) {
      const values = {};
      for (const cell of elements(row, 'c')) {
        const column = cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
        const type = cell.getAttribute('t');
        const value = elements(cell, 'v')[0]?.textContent || '';
        if (elements(cell, 'f').length || type === 'e') throw new Error('Remove formulas and errors before importing.');
        const result = (type === 's' ? text(lookup[Number(value)]) : type === 'inlineStr' ? text(cell) : value).trim();
        if (!result) continue;
        if (!['A','B'].includes(column)) throw new Error('Use only columns A and B in the first worksheet.');
        if (column === 'B' && (!type || type === 'n') && !/^\d{1,15}$/.test(result)) {
          throw new Error('Format roll numbers as text in Excel.');
        }
        values[column] = result;
      }
      if (values.A || values.B) rows.push(values);
      if (rows.length > 501) throw new Error('Import up to 500 students at a time.');
    }
    const header = rows.shift();
    if (!/^name$/i.test(header?.A) || !/^roll[ _]?(number|no)$/i.test(header?.B)) {
      throw new Error('The first row must contain Name and Roll number, in that order.');
    }
    if (!rows.length) throw new Error('Add students below the header row first.');
    return rows.map(row => ({ name: row.A, roll_no: row.B }));
  } finally {
    await reader.close();
  }
}

export function importRoster(cohortId, title, reload) {
  const dialog = el('import-dialog');
  const file = node('input');
  file.type = 'file';
  file.accept = '.xlsx';
  const notice = node('p', '', 'import-note');
  notice.setAttribute('role', 'status');
  const preview = node('div', '', 'sheet-preview');
  const confirm = control('Import students', save, 'primary');
  const download = control('Download template', () => template().catch(() => {
    notice.textContent = 'Could not generate the template. Use Name and Roll number as the headers.';
  }));
  const close = control('Cancel', () => dialog.close());
  const actions = node('div', '', 'actions');
  actions.append(close, confirm);
  const head = node('h2', 'Import students');
  head.id = 'import-title';
  dialog.replaceChildren(head, node('p', title, 'caption'), node('p', 'Use the first sheet with Name and Roll number. Format IDs as text to preserve leading zeros. Up to 500 students, 2 MB.'),
    download, field('Excel workbook', file), notice, preview, actions);
  let rows;
  confirm.disabled = true;
  dialog.oncancel = event => { if (close.disabled) event.preventDefault(); };
  dialog.showModal();
  file.onchange = async () => {
    confirm.disabled = true;
    preview.replaceChildren();
    notice.textContent = '';
    if (!file.files.length) return;
    file.disabled = true;
    try {
      const data = await readSheet(file.files[0]);
      const result = await request('/import-students', { cohortId, rows: data, preview: true });
      rows = result.rows;
      const table = node('table');
      const heading = table.createTHead().insertRow();
      heading.append(node('th', 'Name'), node('th', 'Roll number'));
      const body = table.createTBody();
      for (const row of rows) body.insertRow().append(node('td', row.name), node('td', row.roll_no));
      preview.append(table);
      notice.textContent = rows.length + ' ready to import. Check the list before saving.';
      confirm.disabled = false;
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      file.disabled = false;
    }
  };
  async function save() {
    file.disabled = confirm.disabled = close.disabled = true;
    try {
      const { added } = await request('/import-students', { cohortId, rows, preview: false });
      dialog.close();
      await reload();
      el('toast').textContent = added + ' added to ' + title;
      el('toast').hidden = false;
      setTimeout(() => { el('toast').hidden = true; }, 4000);
    } catch (error) {
      notice.textContent = error.message;
    } finally {
      close.disabled = file.disabled = false;
    }
  }
}
