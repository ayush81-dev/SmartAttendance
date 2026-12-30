import base64
import io
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image

from app import app, measurements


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

    def test_landmark_ratios(self):
        eye = [(0, 0), (5, 0), (15, 0), (20, 0), (15, 6), (5, 6)]
        top = [(0, 0)] * 12
        top[6] = (40, 0)
        bottom = [(0, 10)] * 12
        points = dict(left_eye=eye, right_eye=eye, top_lip=top, bottom_lip=bottom)
        self.assertEqual(measurements(points), (0.3, 0.3, 0.25))

    def verify(self, poses, actions, mismatch=-1):
        with patch("app.capture") as capture:
            capture.side_effect = [(np.full(128, float(i == mismatch)), pose) for i, pose in enumerate(poses)]
            return self.client.post("/verify-face", json={
                "encoding": [0] * 128, "actions": actions, "frames": ["a", "b", "c"]})

    def test_order_identity_and_static_frames(self):
        neutral = (0.3, 0.3, 0.02)
        eyes = (0.1, 0.12, 0.02)
        mouth = (0.28, 0.27, 0.33)
        actions = ["eyes", "mouth"]
        poses = [neutral, eyes, mouth]
        self.assertTrue(self.verify(poses, actions).json["live"])
        self.assertTrue(self.verify([neutral, mouth, eyes], actions[::-1]).json["live"])
        self.assertFalse(self.verify(poses, actions[::-1]).json["live"])
        self.assertFalse(self.verify([neutral] * 3, actions).json["live"])
        for i in range(3):
            self.assertEqual(self.verify(poses, actions, i).status_code, 400)

    def test_single_frame_cannot_pass(self):
        response = self.client.post("/verify-face", json={"encoding": [0] * 128, "image": self.image})
        self.assertEqual(response.status_code, 400)

    def test_invalid_descriptor(self):
        response = self.client.post("/verify-face", json={"encoding": [1]})
        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
