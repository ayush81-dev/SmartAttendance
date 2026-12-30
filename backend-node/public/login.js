import { request } from './api.js';

const form = document.getElementById('login');
const message = document.getElementById('message');
const submit = form.querySelector('button');
const toggle = document.getElementById('forgot');
const title = form.querySelector('h1');
const hint = document.getElementById('signin-note');
let recovering = false;

function mode(reset) {
  recovering = reset;
  form.reset();
  message.hidden = true;
  for (const field of form.querySelectorAll('label')) {
    const hidden = field.hasAttribute('data-reset') !== reset;
    field.hidden = field.querySelector('input').disabled = hidden;
  }
  title.textContent = submit.textContent = reset ? 'Reset password' : 'Sign in';
  toggle.textContent = reset ? 'Back to sign in' : 'Forgot password?';
  hint.textContent = reset
    ? 'Ask your administrator for a one-time code. It expires in 10 minutes. Admins can use the local terminal.'
    : 'Use the account issued by your institution.';
  form.elements[reset ? 'code' : 'username'].focus();
}

toggle.onclick = () => mode(!recovering);
form.onsubmit = async event => {
  event.preventDefault();
  if (submit.disabled) return;
  submit.disabled = toggle.disabled = true;
  message.hidden = true;
  message.className = 'error';
  try {
    if (recovering) {
      const { code, nextPassword, repeat } = Object.fromEntries(new FormData(form));
      if (nextPassword !== repeat) throw new Error('Passwords do not match.');
      await request('/recover', { code: code.trim(), password: nextPassword });
      mode(false);
      message.textContent = 'Password updated. Sign in with your new password.';
      message.className = 'reset-success';
      message.hidden = false;
    } else {
      await request('/login', Object.fromEntries(new FormData(form)));
      location.replace('/');
    }
  } catch (error) {
    message.textContent = error.message;
    message.hidden = false;
    if (!recovering) form.elements.password.select();
  } finally {
    submit.disabled = toggle.disabled = false;
  }
};
