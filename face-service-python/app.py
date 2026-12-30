"""Loopback-only face processing. The Node service owns all student data."""
import base64
import binascii
import io

import face_recognition
import numpy as np
from flask import Flask, jsonify, request
from PIL import Image

app = Flask(__name__)
app.config.update(MAX_CONTENT_LENGTH=2 * 1024 * 1024, TRUSTED_HOSTS=["127.0.0.1", "localhost"])


class CaptureError(ValueError):
    pass


@app.before_request
def server_only():
    if "Origin" in request.headers:
        return jsonify(error="Use the attendance server."), 403


@app.errorhandler(CaptureError)
def invalid_capture(error):
    return jsonify(error=str(error)), 400


def capture(data):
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
    return face_recognition.face_encodings(pixels, locations)[0]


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
    candidate = capture(data)
    match = face_recognition.compare_faces([known], candidate, tolerance=0.5)[0]
    return jsonify(match=bool(match))


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5001, debug=False, use_reloader=False)
