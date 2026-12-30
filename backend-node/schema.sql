-- Run inside a new database. See README for existing installations.
CREATE TABLE students (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  roll_no VARCHAR(40) NOT NULL UNIQUE,
  face_encoding JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE staff (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  role ENUM('admin', 'teacher') NOT NULL,
  password_hash CHAR(161) CHARACTER SET ascii NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1
);

CREATE TABLE subjects (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE
) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

INSERT INTO subjects (id, name) VALUES (1, 'General');

CREATE TABLE attendance (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL DEFAULT 1,
  recorded_by INT UNSIGNED NULL,
  date DATE NOT NULL,
  time TIME NOT NULL,
  qr_verified BOOLEAN NOT NULL,
  face_verified BOOLEAN NOT NULL,
  status ENUM('present', 'incomplete') NOT NULL,
  UNIQUE KEY one_per_subject (student_id, subject_id, date),
  KEY by_subject (subject_id, date, time),
  FOREIGN KEY (subject_id) REFERENCES subjects(id),
  FOREIGN KEY (recorded_by) REFERENCES staff(id),
  FOREIGN KEY (student_id) REFERENCES students(id)
);
