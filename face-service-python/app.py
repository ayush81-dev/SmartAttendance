"""Loopback-only face processing. The Node service owns all student data."""
import base64
import binascii
import io
import os

import face_recognition
import numpy as np
from flask import Flask, jsonify, request
from PIL import Image

container = os.getenv("CONTAINER_MODE") == "1"
app = Flask(__name__)
app.config.update(MAX_CONTENT_LENGTH=4 * 1024 * 1024, TRUSTED_HOSTS=["127.0.0.1", "localhost"] + (["face"] if container else []))


class CaptureError(ValueError):
    pass


@app.before_request
def server_only():
    if "Origin" in request.headers:
        return jsonify(error="Use the attendance server."), 403


@app.errorhandler(CaptureError)
def invalid_capture(error):
    return jsonify(error=str(error)), 400


def capture(data, *, landmarks=False):
    value = data.get("image") if isinstance(data, dict) else None
    prefix = "data:image/jpeg;base64,"
    if not isinstance(value, str) or not value.startswith(prefix):
        raise CaptureError("Capture a JPEG image first.")
    try:
        raw = base64.b64decode(value[len(prefix):], validate=True)
        with Image.open(io.BytesIO(raw), formats=["JPEG"]) as photo:
            if photo.width * photo.height > 2_000_000:
                raise CaptureError("Image is too large.")
            pixels = np.array(photo.convert("RGB"))
    except (OSError, binascii.Error, Image.DecompressionBombError, UnicodeError) as exc:
        raise CaptureError("Invalid image. Retake the photo.") from exc

    locations = face_recognition.face_locations(pixels)
    if not locations:
        raise CaptureError("No face detected. Look at the camera and try again.")
    if len(locations) != 1:
        raise CaptureError("Keep only one person in the frame.")
    encoding = face_recognition.face_encodings(pixels, locations)[0]
    if not landmarks:
        return encoding
    points = face_recognition.face_landmarks(pixels, locations)[0]
    return encoding, measurements(points)


def measurements(points):
    def distance(a, b):
        return float(np.linalg.norm(np.subtract(a, b)))

    def eye_ratio(eye):
        width = distance(eye[0], eye[3])
        if width < 10:
            raise CaptureError("Move closer and face the camera.")
        return (distance(eye[1], eye[5]) + distance(eye[2], eye[4])) / (2 * width)

    top, bottom = points["top_lip"], points["bottom_lip"]
    width = distance(top[0], top[6])
    if width < 15:
        raise CaptureError("Move closer and face the camera.")
    gap = distance(top[9], bottom[9]) / width
    return eye_ratio(points["left_eye"]), eye_ratio(points["right_eye"]), gap


def movement_matches(baseline, eyes, mouth):
    # Relative changes from this person's neutral pose, plus minimum visible movement.
    left, right, gap = baseline
    return (min(left, right) >= 0.17 and gap <= 0.12
            and eyes[0] < left * 0.65 and eyes[1] < right * 0.65 and eyes[2] <= 0.15
            and mouth[2] >= gap + 0.16 and min(mouth[:2]) >= 0.16)


@app.get("/health")
def health():
    return jsonify(ready=True)


@app.post("/encode")
def encode():
    return jsonify(encoding=capture(request.get_json()).tolist())


@app.post("/verify-face")
def verify_face():
    data = request.get_json()
    try:
        known = np.asarray(data.get("encoding"), dtype=float)
    except (AttributeError, ValueError, TypeError, OverflowError) as exc:
        raise CaptureError("Invalid reference face.") from exc
    if known.shape != (128,) or not np.isfinite(known).all():
        raise CaptureError("Invalid reference face.")
    frames = data.get("frames")
    actions = data.get("actions")
    if (not isinstance(frames, list) or len(frames) != 3
            or actions not in (["eyes", "mouth"], ["mouth", "eyes"])):
        raise CaptureError("Complete all three camera steps.")
    poses = {}
    for action, frame in zip(["neutral", *actions], frames):
        candidate, poses[action] = capture({"image": frame}, landmarks=True)
        if not face_recognition.compare_faces([known], candidate, tolerance=0.5)[0]:
            raise CaptureError("Face did not match. Keep the same student in every frame.")
    live = movement_matches(poses["neutral"], poses["eyes"], poses["mouth"])
    return jsonify(match=True, live=bool(live))


if __name__ == "__main__":
    app.run(host="0.0.0.0" if container else "127.0.0.1", port=5001, debug=False, use_reloader=False)
