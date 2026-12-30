const { RequestError } = require('./register');
const faceHost = process.env.CONTAINER_MODE === '1' ? 'face' : '127.0.0.1';

async function callFaceService(path, payload) {
  const images = path === 'encode' ? [payload.image] : payload.frames;
  if (!Array.isArray(images) || images.length !== (path === 'encode' ? 1 : 3) ||
      images.some(image => typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,'))) {
    throw new RequestError(400, 'Capture a camera frame first.');
  }
  let result, response;
  try {
    response = await fetch(`http://${faceHost}:5001/` + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000)
    });
    result = await response.json();
  } catch {
    throw new RequestError(503, 'Face service unavailable. Check the Python service and retry.');
  }
  if (response.status === 400 && typeof result?.error === 'string') {
    throw new RequestError(400, result.error);
  }
  if (!response.ok || !result) throw new RequestError(502, 'Face processing failed. Retry the capture.');
  return result;
}

async function enroll(image) {
  const { encoding } = await callFaceService('encode', { image });
  if (!Array.isArray(encoding) || encoding.length !== 128 || !encoding.every(Number.isFinite)) {
    throw new RequestError(502, 'Could not register this face.');
  }
  return JSON.stringify(encoding);
}

async function verify(frames, stored, actions) {
  const result = await callFaceService('verify-face', { frames, actions, encoding: JSON.parse(stored) });
  if (result.live !== true) throw new RequestError(422, 'Movement check failed. Repeat the camera check.');
  if (result.match !== true) throw new RequestError(422, 'Face did not match. Try again in good light.');
}

module.exports = { enroll, verify };
