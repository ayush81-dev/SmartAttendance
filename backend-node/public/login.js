import { request } from './api.js';

const form = document.getElementById('login');
const message = document.getElementById('message');
const submit = form.querySelector('button');

form.onsubmit = async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = true;
  message.hidden = true;
  try {
    await request('/login', Object.fromEntries(new FormData(form)));
    location.replace('/');
  } catch (error) {
    message.textContent = error.message;
    message.hidden = false;
    form.elements.password.select();
  } finally {
    submit.disabled = false;
  }
};
