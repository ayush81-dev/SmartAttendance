-- Run once after 002_student_access.sql. Assign teachers from Timetable after upgrading.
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
