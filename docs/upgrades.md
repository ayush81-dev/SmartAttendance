# Upgrading an existing database

For a [new installation](setup.md), skip these migrations. For an existing installation, [verify a backup](administration.md#verify-a-download), stop the register and keep your environment settings. Run commands from the repository root. Inspect the tables first and follow the remaining steps in order.

- If `cohorts`, `leave_requests` and both `cohort_id` columns exist, go directly to [Enable student account management](#enable-student-account-management).
- If `timetable`, `corrections` and `subjects.teacher_id` already exist, go directly to [Enable separate classes and leave](#enable-separate-classes-and-leave).
- If you have `accounts`, `class_members` and `class_days`, go directly to [Enable timetables and corrections](#enable-timetables-and-corrections).
- If you already have `staff` and `subjects`, go directly to [Enable student access and reports](#enable-student-access-and-reports).
- For the original daily register, [check the keys](#enable-subjects) and run all five migrations in order.

## Enable subjects

```sql
SHOW CREATE TABLE students;
SHOW CREATE TABLE attendance;
SELECT roll_no, COUNT(*) FROM students GROUP BY roll_no HAVING COUNT(*) > 1;
SELECT student_id, date, COUNT(*) FROM attendance GROUP BY student_id, date HAVING COUNT(*) > 1;
```

Compare columns with [schema.sql](../backend-node/schema.sql). Existing JSON strings in a nullable TEXT or JSON face_encoding column are supported. Resolve any duplicate records manually before adding indexes. Run only the statements for missing unique keys.

```sql
ALTER TABLE students ADD UNIQUE KEY unique_roll (roll_no);
ALTER TABLE attendance ADD UNIQUE KEY one_per_day (student_id, date);
```

Run [upgrade.sql](../backend-node/upgrade.sql) **once** against the previous daily schema. If the existing unique key on student_id and date has a different name, substitute that name for one_per_day in the DROP INDEX clause first. Use the actual database name in the following command.

```sh
mysql -u root -p smart_attendance < backend-node/upgrade.sql
```

The migration assigns previous rows to **General** with an unknown staff member. It replaces the daily key with a unique key on student, subject and date. MySQL schema changes can commit separately. If any statement fails, inspect the tables before retrying. The app checks required indexes at startup and never migrates records automatically. Upgrade both services together and regenerate old QR passes.

## Enable student access and reports

Run [phase3.sql](../backend-node/phase3.sql) once against the subject-wise schema. It renames `staff` to `accounts`, preserves sign-ins and adds student links and class membership.

```sh
mysql -u root -p smart_attendance < backend-node/phase3.sql
```

Existing attendance remains in **History**. Earlier days have no confirmed roster or class closure, so reports exclude them. Start closing classes after upgrading.

## Enable timetables and corrections

Run [phase4.sql](../backend-node/phase4.sql) once on the student-report schema. For a manual installation, use the database setup account.

```sh
mysql -u root -p smart_attendance < backend-node/phase4.sql
```

For an existing Phase 3 Docker volume, keep the original `.classroom.env` and a verified database backup. With the register stopped, use the following commands instead of the manual MySQL command.

```sh
docker compose --env-file .classroom.env up -d --wait db
docker compose --env-file .classroom.env exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"' < backend-node/phase4.sql
# Continue with the Phase 5 Docker instructions below before starting the register.
```

Subjects start unassigned. Sign in as an admin and assign teachers from **Timetable** before they take attendance. For manual installs, grant the application user DELETE on the timetable table so it can replace and remove slots.

## Enable separate classes and leave

Run [phase5.sql](../backend-node/phase5.sql) once against a backed-up Phase 4 database. Confirm that the old unique index on `subjects.name` is called `name` using `SHOW INDEX FROM subjects`. If it differs, adjust the DROP INDEX clause before running. This replaces the global subject-name constraint with one per class.

```sh
mysql -u root -p smart_attendance < backend-node/phase5.sql
```

For a Phase 4 Docker volume, keep the existing `.classroom.env` and verified backup. Stop the register before applying the migration. Use these commands instead of the manual MySQL command.

```sh
docker compose --env-file .classroom.env up -d --wait db
docker compose --env-file .classroom.env exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"' < backend-node/phase5.sql
# Continue with the Phase 9 instructions before starting the register.
```

Existing students, subjects, assignments and history stay together in **General · Sem 1 · A**. Change this placeholder with **Edit**. No new student records are inferred from earlier attendance.

## Enable student account management

For an existing Phase 5–8 installation, use a verified backup and stop the register. Check `SHOW COLUMNS FROM accounts LIKE 'active'` in MySQL. If the column exists, skip this migration. Otherwise apply [phase9.sql](../backend-node/phase9.sql) **once**. Existing accounts start active. The new restore tool also accepts older SmartAttendance archives and treats those accounts as active. New exports preserve suspensions.

For a manual installation, use the database setup account and your database name.

```sh
mysql -u root -p smart_attendance < backend-node/phase9.sql
```

For Docker, use these commands from the project root instead. Keep the same volume and `.classroom.env`.

```sh
docker compose --env-file .classroom.env up -d --wait db
docker compose --env-file .classroom.env exec -T db sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"' < backend-node/phase9.sql
sh classroom.sh start
```

[Back to SmartAttendance](../README.md)
