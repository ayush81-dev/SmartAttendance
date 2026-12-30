import { request } from './api.js';

const el = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const subject = el('subject');
const video = el('camera');
const action = el('action');
const form = el('details');
const save = form.querySelector('button');
const canvas = document.createElement('canvas');
const context = canvas.getContext('2d', { willReadFrequently: true });
let session = 0, timer, toastTimer;

function stopCamera() {
  clearTimeout(timer);
  video.srcObject?.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  video.hidden = true;
  canvas.width = 0;
}

function feedback(message, error = false) {
  el('feedback').classList.remove('prompt');
  el('feedback').textContent = message;
  el('feedback').classList.toggle('error', error);
}

function open(title, hint) {
  session++;
  stopCamera();
  el('dialog-title').textContent = title;
  el('hint').textContent = hint;
  el('pass').hidden = form.hidden = action.hidden = true;
  el('pass').removeAttribute('src');
  save.disabled = false;
  action.onclick = null;
  feedback('');
  if (!dialog.open) dialog.showModal();
  return session;
}

function button(label, handler) {
  const current = session;
  action.hidden = action.disabled = false;
  action.textContent = label;
  action.onclick = async () => {
    action.disabled = true;
    feedback('');
    try {
      await handler();
    } catch (error) {
      if (session === current) feedback(error.message, true);
    } finally {
      if (session === current) action.disabled = false;
    }
  };
}

async function startCamera(mode) {
  const current = session;
  stopCamera();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: mode }, width: { ideal: 800 } }
    });
    if (current !== session) {
      stream.getTracks().forEach(track => track.stop());
      return false;
    }
    video.hidden = false;
    video.srcObject = stream;
    await video.play();
    return current === session;
  } catch {
    if (current !== session) return false;
    stopCamera();
    throw new Error('Camera unavailable. Allow camera access and close other apps using it.');
  }
}

function frame() {
  if (video.readyState < 2 || !video.videoWidth || !video.srcObject?.active) {
    throw new Error('Camera paused. Close this dialog and try again.');
  }
  const scale = Math.min(1, 900 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function pass(row) {
  const current = open('QR pass', row.name + ' · ' + row.roll_no + ' · ' + subject.selectedOptions[0].text);
  feedback('Generating a five-minute pass…');
  try {
    const result = await request('/generate-qr/' + row.id, { subjectId: subject.value });
    if (session !== current) return;
    el('pass').src = result.qrCode;
    el('pass').hidden = false;
    feedback('Show this code to the scanner within five minutes. It works once.');
    button('Download QR pass', () => {
      const link = document.createElement('a');
      link.href = result.qrCode;
      link.download = 'attendance-pass.png';
      link.click();
    });
    timer = setTimeout(() => {
      el('pass').hidden = true;
      feedback('This pass has expired.');
      button('Generate another pass', () => pass(row));
    }, Math.max(0, result.expiresAt - Date.now()));
  } catch (error) {
    if (session === current) feedback(error.message, true);
  }
}

export function setupCheckIn(refresh) {
  function done(message) {
    dialog.close();
    clearTimeout(toastTimer);
    el('toast').textContent = message;
    el('toast').hidden = false;
    toastTimer = setTimeout(() => { el('toast').hidden = true; }, 4500);
    refresh();
  }

  function faceCamera(row, token) {
    const registering = !token;
    const current = open(registering ? 'Register face' : 'Verify attendance',
      row.name + ' · ' + row.roll_no + (registering
        ? '. Ask for consent before saving a face template. You can also do this later.'
        : '. Only this student should be in the frame.'));
    button('Start camera', async () => {
      if (!await startCamera('user')) return;
      if (!registering) {
        cameraCheck(current, token);
        return;
      }
      button('Capture & register', async () => {
        const image = frame().toDataURL('image/jpeg', 0.9);
        feedback('Checking capture…');
        await request('/register-face', { studentId: row.id, image });
        if (session !== current) return refresh();
        done(row.name + ' · Face registered');
      });
    });
  }

  function cameraCheck(current, token) {
    const prompts = {
      neutral: 'Face forward, eyes open and lips together.',
      eyes: 'Close both eyes. Keep your lips together.',
      mouth: 'Open your mouth and keep your eyes open.'
    };
    const pass = { token, subjectId: subject.value };
    feedback('The operator captures each pose. Complete all three within 45 seconds.');
    button('Begin camera check', async () => {
      const challenge = await request('/challenge', pass);
      if (session !== current) return;
      const frames = [];
      const steps = ['neutral', ...challenge.actions];

      function showStep() {
        const index = frames.length;
        feedback(prompts[steps[index]]);
        el('feedback').classList.add('prompt');
        button('Capture ' + (index + 1) + ' of 3', async () => {
          frames.push(frame().toDataURL('image/jpeg', 0.85));
          if (frames.length < steps.length) return showStep();
          clearTimeout(timer);
          feedback('Checking identity and movement…');
          try {
            const result = await request('/mark-attendance', { ...pass, challengeId: challenge.id, frames });
            if (session !== current) return refresh();
            done(result.name + ' checked in at ' + result.time.slice(0, 5));
          } catch (error) {
            if (session === current) cameraCheck(current, token);
            throw error;
          } finally {
            frames.length = 0;
          }
        });
      }

      timer = setTimeout(() => {
        frames.length = 0;
        if (session !== current) return;
        cameraCheck(current, token);
        feedback('Check expired. Begin again or scan a new pass.', true);
      }, Math.max(0, challenge.until - Date.now()));
      showStep();
    });
  }

  function scan() {
    const current = open('Scan QR pass', subject.selectedOptions[0].text + ' · Hold the QR pass in front of the camera.');
    button('Start scanner', async () => {
      if (!window.jsQR) throw new Error('QR reader unavailable. Check the Node installation.');
      if (current !== session || !await startCamera('environment')) return;
      action.hidden = true;
      async function read() {
        if (session !== current) return;
        try {
          const { width, height } = frame();
          const { data } = context.getImageData(0, 0, width, height);
          const code = window.jsQR(data, width, height);
          if (!code) {
            timer = setTimeout(read, 160);
            return;
          }
          stopCamera();
          feedback('Checking pass…');
          const row = await request('/resolve-qr', { token: code.data, subjectId: subject.value });
          if (session === current) faceCamera(row, code.data);
        } catch (error) {
          if (session !== current) return;
          stopCamera();
          feedback(error.message, true);
          button('Try again', scan);
        }
      }
      read();
    });
  }

  el('scan').onclick = scan;
  el('add').onclick = () => {
    open('Add student', 'Save the student’s details, then register their face.');
    form.reset();
    form.hidden = false;
    form.elements.namedItem('name').focus();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (save.disabled) return;
    const current = session;
    save.disabled = true;
    try {
      const result = await request('/add-student', { ...Object.fromEntries(new FormData(form)), cohortId: el('cohort').value });
      refresh();
      if (current === session) faceCamera({ ...result, id: result.studentId });
    } catch (error) {
      if (current === session) feedback(error.message, true);
    } finally {
      if (current === session) save.disabled = false;
    }
  };
  el('close').onclick = () => dialog.close();
  dialog.onclose = () => {
    session++;
    action.onclick = null;
    el('pass').removeAttribute('src');
    stopCamera();
  };
  window.addEventListener('pagehide', () => {
    dialog.close();
    stopCamera();
  });
  return { enroll: row => faceCamera(row), pass };
}
