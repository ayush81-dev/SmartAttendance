import { el, node } from './ui.js';

export function field(label, input) {
  const wrapper = node('label', label);
  wrapper.append(input);
  return wrapper;
}

export function pick(options, value) {
  const select = node('select');
  for (const [id, label] of options) select.add(new Option(label, id));
  if (value != null) select.value = value;
  return select;
}

export function input(type, value, max) {
  const box = node('input');
  box.type = type;
  box.value = value;
  if (max) box.maxLength = max;
  else box.required = true;
  return box;
}

export function edit({ title, context, fields, submit, save, reload }) {
  const dialog = el('editor');
  const button = el('submit-edit');
  const error = el('edit-error');
  el('editor-title').textContent = title;
  el('context').textContent = context;
  const inputs = el('fields');
  inputs.replaceChildren(...fields);
  el('audit').replaceChildren();
  el('dismiss-editor').onclick = () => dialog.close();
  error.hidden = true;
  button.textContent = submit;
  button.disabled = false;
  dialog.oncancel = event => { if (el('dismiss-editor').disabled) event.preventDefault(); };
  el('edit-form').onsubmit = async event => {
    event.preventDefault();
    if (button.disabled) return;
    inputs.inert = button.disabled = el('dismiss-editor').disabled = true;
    error.hidden = true;
    try {
      await save();
      dialog.close();
      await reload();
    } catch (err) {
      error.textContent = err.message;
      error.hidden = false;
    } finally {
      inputs.inert = button.disabled = el('dismiss-editor').disabled = false;
    }
  };
  dialog.showModal();
}

export function secretField(autocomplete, minLength) {
  const box = input('password', '', 128);
  box.autocomplete = autocomplete;
  box.minLength = minLength;
  box.required = true;
  return box;
}
