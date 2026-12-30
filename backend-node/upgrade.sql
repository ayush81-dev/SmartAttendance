-- Upgrade the previous daily register once. Back up first and check the old index name.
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

-- If the old unique key has another name, change one_per_day below before running.
ALTER TABLE attendance
  ADD COLUMN subject_id INT UNSIGNED NOT NULL DEFAULT 1,
  ADD COLUMN recorded_by INT UNSIGNED NULL,
  ADD UNIQUE KEY one_per_subject (student_id, subject_id, date),
  ADD KEY by_subject (subject_id, date, time),
  DROP INDEX one_per_day,
  ADD FOREIGN KEY (subject_id) REFERENCES subjects(id),
  ADD FOREIGN KEY (recorded_by) REFERENCES staff(id);
