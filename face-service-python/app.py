from flask import Flask, request, jsonify
from flask_cors import CORS
import face_recognition
import numpy as np
import base64
import io
import json
import os
from PIL import Image
import mysql.connector
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)
CORS(app)

# Database connection
def get_db_connection():
    return mysql.connector.connect(
        host=os.getenv('DB_HOST'),
        user=os.getenv('DB_USER'),
        password=os.getenv('DB_PASSWORD'),
        database=os.getenv('DB_NAME')
    )

def decode_image(base64_string):
    if ',' in base64_string:
        base64_string = base64_string.split(',')[1]
    image_bytes = base64.b64decode(base64_string)
    image = Image.open(io.BytesIO(image_bytes))
    return np.array(image)

@app.route('/')
def home():
    return jsonify({"message": "Face recognition service is running"})

# Route to register a student's face
# Saves the face encoding permanently in the MySQL students table
@app.route('/register-face', methods=['POST'])
def register_face():
    data = request.json
    student_id = data.get('studentId')
    image_data = data.get('image')

    if not student_id or not image_data:
        return jsonify({"error": "studentId and image are required"}), 400

    try:
        image = decode_image(image_data)
        face_encodings = face_recognition.face_encodings(image)

        if len(face_encodings) == 0:
            return jsonify({"error": "No face detected in the image"}), 400

        # Convert the encoding (a numpy array) into a JSON string for storage
        encoding_json = json.dumps(face_encodings[0].tolist())

        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute(
            "UPDATE students SET face_encoding = %s WHERE id = %s",
            (encoding_json, student_id)
        )
        conn.commit()
        rows_affected = cursor.rowcount
        cursor.close()
        conn.close()

        if rows_affected == 0:
            return jsonify({"error": "No student found with this ID"}), 404

        return jsonify({"message": f"Face registered successfully for student {student_id}"})

    except Exception as e:
        return jsonify({"error": str(e)}), 500

# Route to verify a face against the stored encoding in MySQL
@app.route('/verify-face', methods=['POST'])
def verify_face():
    data = request.json
    student_id = data.get('studentId')
    image_data = data.get('image')

    if not student_id or not image_data:
        return jsonify({"error": "studentId and image are required"}), 400

    try:
        conn = get_db_connection()
        cursor = conn.cursor()
        cursor.execute("SELECT face_encoding FROM students WHERE id = %s", (student_id,))
        row = cursor.fetchone()
        cursor.close()
        conn.close()

        if row is None or row[0] is None:
            return jsonify({"error": "No registered face found for this student"}), 404

        known_encoding = np.array(json.loads(row[0]))

        image = decode_image(image_data)
        face_encodings = face_recognition.face_encodings(image)

        if len(face_encodings) == 0:
            return jsonify({"error": "No face detected in the image"}), 400

        result = face_recognition.compare_faces([known_encoding], face_encodings[0], tolerance=0.5)
        distance = face_recognition.face_distance([known_encoding], face_encodings[0])[0]

        return jsonify({
            "match": bool(result[0]),
            "confidence": round(float(1 - distance) * 100, 2)
        })

    except Exception as e:
        return jsonify({"error": str(e)}), 500

if __name__ == '__main__':
    app.run(port=5001, debug=True, use_reloader=False)
