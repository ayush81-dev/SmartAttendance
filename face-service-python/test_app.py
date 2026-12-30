import base64
import io
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from app import app


class FaceTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()
        stream = io.BytesIO()
        Image.new("RGB", (160, 160)).save(stream, format="JPEG")
        self.image = "data:image/jpeg;base64," + base64.b64encode(stream.getvalue()).decode()

    def test_blank_frame(self):
        response = self.client.post("/encode", json={"image": self.image})
        self.assertEqual(response.status_code, 400)
        self.assertIn("No face", response.json["error"])

    def test_invalid_or_missing_capture(self):
        for data in [{}, [], {"image": "data:image/jpeg;base64,!!!"}, {"image": 5}]:
            self.assertEqual(self.client.post("/encode", json=data).status_code, 400)

    def test_reject_browser_origin(self):
        response = self.client.post("/encode", headers={"Origin": "http://localhost"}, json={})
        self.assertEqual(response.status_code, 403)

    @patch("app.face_recognition.face_locations", return_value=[(0, 1, 2, 3)] * 2)
    def test_multiple_faces(self, locations):
        response = self.client.post("/encode", json={"image": self.image})
        self.assertEqual(response.status_code, 400)
        self.assertIn("one person", response.json["error"])

    @patch("app.capture", return_value=np.zeros(128))
    def test_matching_and_mismatching_descriptors(self, capture):
        encoding = self.client.post("/encode", json={}).json["encoding"]
        self.assertEqual(len(encoding), 128)
        for reference, match in [(encoding, True), ([1] * 128, False)]:
            response = self.client.post("/verify-face", json={"encoding": reference})
            self.assertEqual(response.json, {"match": match})

    def test_invalid_descriptor(self):
        response = self.client.post("/verify-face", json={"encoding": [1]})
        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
