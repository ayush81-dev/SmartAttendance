export function filterRecords(rows, { search, status, date }) {
  const query = search.trim().toLowerCase();
  return rows.filter(row =>
    (!status || row.state === status) &&
    (!date || row.date === date) &&
    (row.name.toLowerCase().includes(query) || String(row.roll_no).toLowerCase().includes(query))
  );
}

export function csv(rows) {
  function quote(value) {
    const text = String(value ?? '');
    const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  return rows.map(row => row.map(quote).join(',')).join('\r\n');
}

export function csvFile(rows) {
  return new Blob(['\ufeff', csv(rows)], { type: 'text/csv;charset=utf-8' });
}
