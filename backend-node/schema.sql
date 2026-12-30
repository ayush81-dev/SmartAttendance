-- Run inside a new database. See README for existing installations.
CREATE TABLE students (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  roll_no VARCHAR(40) NOT NULL UNIQUE,
  face_encoding JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

CREATE TABLE accounts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL UNIQUE,
  role ENUM('admin', 'teacher', 'student') NOT NULL,
  student_id INT UNSIGNED NULL UNIQUE,
  CHECK ((role = 'student') = (student_id IS NOT NULL)),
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
  FOREIGN KEY (recorded_by) REFERENCES accounts(id),
  FOREIGN KEY (student_id) REFERENCES students(id)
);

CREATE TABLE class_days (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  subject_id INT UNSIGNED NOT NULL,
  date DATE NOT NULL,
  closed_by INT UNSIGNED NULL,
  UNIQUE KEY one_class (subject_id, date),
  FOREIGN KEY (subject_id) REFERENCES subjects(id),
  FOREIGN KEY (closed_by) REFERENCES accounts(id)
);

-- Membership is frozen on close, so new students never inherit earlier absences.
CREATE TABLE class_members (
  class_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (class_id, student_id),
  KEY by_student (student_id, class_id),
  FOREIGN KEY (class_id) REFERENCES class_days(id)
);

ALTER TABLE subjects
  ADD teacher_id INT UNSIGNED NULL,
  ADD FOREIGN KEY (teacher_id) REFERENCES accounts(id);

CREATE TABLE timetable (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  subject_id INT UNSIGNED NOT NULL,
  weekday_no TINYINT UNSIGNED NOT NULL,
  starts TIME NOT NULL,
  ends TIME NOT NULL,
  room VARCHAR(50) NOT NULL DEFAULT '',
  CHECK (weekday_no BETWEEN 1 AND 7 AND starts < ends),
  UNIQUE KEY one_slot (subject_id, weekday_no),
  FOREIGN KEY (subject_id) REFERENCES subjects(id)
);

CREATE TABLE corrections (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  class_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  actor_id INT UNSIGNED NOT NULL,
  was_present BOOLEAN NOT NULL,
  present BOOLEAN NOT NULL,
  reason VARCHAR(240) NOT NULL,
  changed_at DATETIME NOT NULL,
  CHECK (was_present <> present),
  KEY by_member (class_id, student_id, id),
  FOREIGN KEY (class_id, student_id) REFERENCES class_members(class_id, student_id),
  FOREIGN KEY (actor_id) REFERENCES accounts(id)
);
