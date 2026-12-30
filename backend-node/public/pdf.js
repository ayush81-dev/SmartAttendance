import '/vendor/pdf-lib.js';

// Render names with the browser's fonts so scripts outside WinAnsi survive export.
export async function makePdf({ title, month, stats, personal }) {
  const pdf = await window.PDFLib.PDFDocument.create();
  pdf.setTitle('Attendance report | ' + month);
  const pageSize = 25;
  const pages = Math.ceil(stats.entries.length / pageSize);
  for (let i = 0; i < pages; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = 1588;
    canvas.height = 2246;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 794, 1123);
    function text(value, x, y, size = 14, width = 680, bold = false, color = '#17233d') {
      ctx.fillStyle = color;
      ctx.font = (bold ? '600 ' : '') + size + 'px system-ui, sans-serif';
      ctx.fillText(value, x, y, width);
    }
    function rule(y) {
      ctx.fillStyle = '#d7ddeb';
      ctx.fillRect(52, y, 690, 1);
    }
    text('SmartAttendance', 52, 60, 18, 260, true, '#304fc6');
    text(month, 663, 60);
    rule(78);
    text(title, 52, 121, 26, 690, true);
    text('Monthly attendance   ' + stats.rate + '%     /     ' + stats.days.length + ' class dates', 52, 154);
    const columns = [52, 335, 447, 545];
    const labels = [personal ? 'Subject' : 'Student / Roll number', 'Attended', 'Rate', 'Standing'];
    labels.forEach((label, j) => text(label, columns[j], 207, 13, 250, true));
    rule(218);
    const entries = stats.entries.slice(i * pageSize, (i + 1) * pageSize);
    entries.forEach((item, index) => {
      const y = 241 + index * 31;
      text(item.name + (personal ? '' : ' / ' + item.roll_no), 52, y, 13, 265);
      text(item.present + ' / ' + item.total, 335, y);
      text(item.total ? item.rate + '%' : '—', 447, y);
      text(!item.total ? 'No classes' : item.below ? 'Below 75%' : 'At or above 75%',
        545, y, 13, 195, false, item.below ? '#a23923' : '#263852');
      rule(y + 9);
    });
    text('Only closed classes in the selected month are included.', 52, 1071, 12);
    text((i + 1) + ' / ' + pages, 684, 1071, 12);
    const image = await pdf.embedPng(canvas.toDataURL('image/png'));
    pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' });
}
