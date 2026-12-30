export const el = id => document.getElementById(id);

export function node(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}

export function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', 'icons.svg#' + id);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

export function formatDate(date, weekday = false) {
  return new Date(date + 'T12:00:00').toLocaleDateString('en-GB', {
    weekday: weekday ? 'short' : undefined, day: 'numeric', month: 'short', year: 'numeric'
  });
}

export function saveFile(file, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

export function control(text, handler, style = '') {
  const button = node('button', text, style);
  button.type = 'button';
  button.onclick = handler;
  return button;
}

export function notice(title, text, recovery) {
  const dialog = el('notice');
  const output = el('issued-code');
  el('notice-title').textContent = title;
  el('notice-note').textContent = text;
  output.hidden = !recovery;
  output.textContent = recovery?.code || '';
  const timeout = recovery && setTimeout(() => dialog.close(), recovery.expiresInMinutes * 60_000);
  dialog.addEventListener('close', () => {
    clearTimeout(timeout);
    output.textContent = '';
    output.hidden = true;
    el('notice-title').textContent = '';
  }, { once: true });
  dialog.showModal();
}
