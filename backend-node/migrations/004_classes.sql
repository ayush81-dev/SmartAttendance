-- Run once after 003_timetable.sql. Existing subjects and students stay together.
CREATE TABLE cohorts (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  department VARCHAR(60) NOT NULL,
  semester TINYINT UNSIGNED NOT NULL,
  section VARCHAR(20) NOT NULL,
  CHECK (semester BETWEEN 1 AND 16),
  UNIQUE KEY class_name (department, semester, section)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

INSERT INTO cohorts (id, department, semester, section) VALUES (1, 'General', 1, 'A');

ALTER TABLE students
  ADD cohort_id INT UNSIGNED NOT NULL DEFAULT 1,
  ADD FOREIGN KEY (cohort_id) REFERENCES cohorts(id);

ALTER TABLE subjects
  ADD cohort_id INT UNSIGNED NOT NULL DEFAULT 1,
  ADD FOREIGN KEY (cohort_id) REFERENCES cohorts(id),
  DROP INDEX name,
  ADD UNIQUE KEY course_name (cohort_id, name);

CREATE TABLE leave_requests (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  student_id INT UNSIGNED NOT NULL,
  subject_id INT UNSIGNED NOT NULL,
  starts DATE NOT NULL,
  ends DATE NOT NULL,
  reason VARCHAR(240) NOT NULL,
  status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  requested_at DATETIME NOT NULL,
  decided_by INT UNSIGNED NULL,
  decided_at DATETIME NULL,
  CHECK (starts <= ends),
  KEY student_dates (student_id, subject_id, starts, ends),
  KEY subject_queue (subject_id, status, id),
  FOREIGN KEY (student_id) REFERENCES accounts(student_id),
  FOREIGN KEY (subject_id) REFERENCES subjects(id),
  FOREIGN KEY (decided_by) REFERENCES accounts(id)
);
