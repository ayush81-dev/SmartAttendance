-- Run inside a new database. See README for existing installations.
CREATE TABLE students (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  roll_no VARCHAR(40) NOT NULL UNIQUE,
  face_encoding JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE attendance (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id INT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  time TIME NOT NULL,
  qr_verified BOOLEAN NOT NULL,
  face_verified BOOLEAN NOT NULL,
  status ENUM('present', 'incomplete') NOT NULL,
  UNIQUE KEY one_per_day (student_id, date),
  KEY by_day (date, time),
  FOREIGN KEY (student_id) REFERENCES students(id)
);
