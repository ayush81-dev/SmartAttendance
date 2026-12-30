-- Run once on the subject-wise schema. Existing sign-ins keep their passwords.
RENAME TABLE staff TO accounts;
ALTER TABLE accounts
  MODIFY role ENUM('admin', 'teacher', 'student') NOT NULL,
  ADD student_id INT UNSIGNED NULL UNIQUE,
  ADD CONSTRAINT role_link CHECK ((role = 'student') = (student_id IS NOT NULL));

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
