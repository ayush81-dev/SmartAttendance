# SmartAttendance

A subject-wise register for a supervised classroom computer. Each department, semester and section has its own roster, subjects and timetable. Each student can check in once per subject per school day.

## Try the offline preview

From a checkout with Node.js 22 or later, run the following once.

```sh
cd backend-node
npm ci
npm run preview
```

Open `SmartAttendance-Preview.html` in the repository root in a modern browser. The single file includes fictional records for December 2026. Switch between CSE and ECE to see different rosters. Choose **Timetable** to try scheduling or changing a teacher. From **Daily register**, close the class, open **History** and correct a mark. **View as student** shows Ananya Patel's report and read-only timetable. To try a leave decision, submit a request as a student, switch back to staff and select the same subject in CSE. The preview can import Excel and export CSV and PDF files. It uses no server, database or camera. Reloading resets the sample. Keep real student details out of this file.

The preview opens on **Overview**. Try selecting a class time to open its register, or choose **Face registration** to see students waiting for enrollment. The two administration tools explain how they work in the local app. The preview never asks for credentials or creates a database backup.

## Start locally with Docker

Install Docker Desktop with Compose v2 and start it. From the repository root, run the following. The first build downloads dependencies and compiles dlib, which can take several minutes.

```sh
sh classroom.sh start
sh classroom.sh account create registrar admin
sh classroom.sh account create instructor teacher
```

Choose your own passwords at the prompts. Open [SmartAttendance on this computer](http://127.0.0.1:3000) and sign in. As an admin, open **Timetable → Faculty assignments** and assign the teacher to a subject. Once an admin adds a student, create their account using the enrolled roll number. Replace the example values below.

```sh
sh classroom.sh account create learner01 student CS-203
sh classroom.sh status
sh classroom.sh stop
```

Run `sh classroom.sh start` again to resume. Accounts only need to be created once. For a password reset, use `sh classroom.sh account reset learner01`.

Compose publishes only the register on loopback. MySQL and the face service stay on a private Docker network. A separate named volume holds the records, independent of any MySQL installation on the host. The schema loads when the volume is empty. Keep the generated `.classroom.env` private and backed up alongside the database. Losing the file breaks the connection to the existing volume. The stop command keeps both. To use another port, set `REGISTER_PORT` when starting the stack.

## Install the local web app

1. Start the local register with Docker or the manual setup below. On the same computer, open [SmartAttendance](http://127.0.0.1:3000) using the configured port.
2. If **Install app** appears on the sign-in page or in the workspace, select it and confirm in the browser. Otherwise, check the browser's install menu or keep using the web page. The standalone window uses the same local server and account permissions.
3. Start the server before launching the installed app. If the **Register unavailable** screen appears, restart the server on the same port and choose **Try again**. A restart requires signing in again.

The service worker handles failed page navigations only. It stores no records in Cache Storage and never queues changes. If a request fails during attendance, refresh the register after reconnecting and check the student's status before retrying. Sign out when leaving a shared computer.

On narrow screens, students have direct links to attendance, timetable, leave and eligibility at the bottom. Staff can use **More** for additional destinations. On a desktop, all destinations appear in the sidebar.

The server accepts connections from this computer only. Installing the app does not enable access from another device. The standalone preview HTML runs offline with fictional records and has no installation prompt.

## Account access

| Task | Teacher | Admin |
| --- | --- | --- |
| View rosters | Assigned classes | All classes |
| Create and rename classes or import Excel rosters | No | Yes |
| Decide leave requests and estimate exam attendance | Assigned subjects | All subjects |
| View history, export CSV and correct closed classes | Assigned subjects | All subjects |
| Schedule classes or assign teachers | No | Yes |
| Generate a pass and supervise check-in | Assigned subjects | All subjects |
| Close and reopen today's class or download a monthly report | Assigned subjects | All subjects |
| Create subjects and students or enroll faces | No | Yes |
| Use Overview, issue recovery codes or back up the register | No | Yes |

Students can request leave, check their eligibility estimate and see their class timetable and their own **My attendance** report, including class dates, attendance by subject and a personal PDF. One student account links to one enrolled roll number. The API gets that link from the signed-in account.

The local operator creates staff accounts from the terminal. Admins can also create accounts for enrolled students from the roster. There is no public signup or default password. Sign out before handing over the workstation.

## Start the day as an administrator

**Overview** opens for admins. Choose a department, semester and section to see today's classes and open a register directly. **Review** means the scheduled time has ended and the register is still open. Choose **Refresh** to update the counts. **Last 7 days** divides total present marks by total roster places across closed classes. A dash means there were no places to count that day.

**To review** links to pending leave, missing face registrations and unassigned subjects. The overview follows the selected class. Account recovery and backups apply to the whole installation.

## Recover an account

1. Verify the student or teacher in person. In **Overview → Account recovery**, enter their username and your own administrator password. Choose **Issue one-time code**.
2. Give the code privately to the account holder. Close the dialog and sign out before handing over the computer. A code works once for ten minutes. A replacement code or server restart cancels it.
3. The account holder selects **Forgot password?** at sign-in, enters the code and confirms a new password of 12–128 characters. A successful reset invalidates earlier sessions.

Admin accounts require a local operator reset. Run `sh classroom.sh account reset registrar` from the project root with Docker, or `npm run staff -- reset registrar` from `backend-node` for a manual installation. Replace `registrar` with the account's username.

## Back up and restore the register

In **Overview → Database backup**, confirm your administrator password and choose a separate passphrase of 16–128 characters. Choose **Download encrypted ZIP**. Backups run on demand. Store the passphrase separately. Losing it makes the archive unusable.

The ZIP contains a snapshot of all ten application tables, including face descriptors, account password hashes, leave reasons and correction history. Keep it private and out of Git. Back up your environment settings separately. The ZIP excludes configuration, active sessions and unused recovery codes. The export limit is 32 MiB before compression. Use a MySQL backup tool for larger installations or a complete server backup.

### Verify a download

Replace the example path with the downloaded file. With the Docker setup, run this from the repository root.

```sh
sh classroom.sh verify /absolute/path/SmartAttendance-2026-12-30.zip
```

Alternatively, use Node.js 22 or later from the repository root.

```sh
cd backend-node
npm ci
npm run restore -- /absolute/path/SmartAttendance-2026-12-30.zip --verify
```

Enter the passphrase at the hidden prompt. Verification checks the encrypted contents and table structure and prints counts without connecting to MySQL. Test a full restore before relying on the backup.

### Restore to a separate database

Use the same application version and a trusted archive. For either type of installation, use the Node command from `backend-node` with a reachable local MySQL server. The Docker database stays private.

1. Create an empty database such as `register_restore` using utf8mb4. Leave it empty. The command creates the tables from the bundled schema.
2. Set `DB_HOST`, `DB_PORT`, `DB_USER` and `DB_PASSWORD` for a setup account with access to the new database in a separate terminal. Keep `DB_NAME` set to the original database. The command refuses that name and any target containing tables.
3. Run `npm run restore -- /absolute/path/SmartAttendance-2026-12-30.zip register_restore` and enter the passphrase when prompted.
4. Compare counts and inspect records before switching the app to the restored database. The command leaves the running app unchanged. If a restore fails, MySQL may retain empty tables. Retry with another empty database.

## Classes and Excel rosters

Choose a class from the selector below the school register logo. Admins can use **+** beside the selector to create a department, semester and section combination. Each new class begins with a General subject. **Edit** changes the label of the entire class, including its prior records. Each student belongs to one class. The app does not automatically promote students to another semester.

1. Select the destination class, then open **Students → Import Excel → Download template**.
2. Fill columns A and B in the first sheet, with **Name** and **Roll number** as headers. Use plain values. Format roll numbers as text before entering them to preserve leading zeros. Use an unencrypted `.xlsx` workbook up to 2 MB with 1–500 students. Legacy `.xls` files and formulas are unsupported.
3. Review the names, roll numbers and class before choosing **Import students**. The browser reads the workbook locally. Only the two roster fields and class ID go to the local server. Roll numbers must be unique across the entire installation. A duplicate or invalid row stops the whole import.
4. Register faces with consent and provision student accounts separately. Importing a roster creates neither passwords nor face descriptors.

## Student profiles, transfers and promotion

Sign in as an administrator. Choose **Students** and select a name. Teachers retain read access to their assigned rosters.

- **Save profile** updates the name and unique roll number wherever they appear, including older reports. The student keeps the same internal ID, face registration, username, leave requests and marks. Save or discard your changes before transferring the student or managing access.
- **Create account** links a username to this student. Verify their identity and confirm your administrator password. Give them the activation code privately, then sign out. The student chooses **Forgot password?** and sets a password within ten minutes. Use account recovery if the code expires.
- **Suspend access** blocks sign-in and recovery. **Resume access** restores sign-in with the existing password. Both require your administrator password. Suspension leaves enrollment and attendance unchanged.
- **Transfer student** moves one student to another existing class. To advance a group, create the next semester in the same department using **+**, then return to the source roster. Choose **Promote**, select the destination and check 1–500 students. The selection list covers the entire roster across pages and ignores the search filter. Confirm the names and destination. If a selected record has changed, refresh the roster and try again.

Close today's registers with outstanding check-ins for the selected students before moving them. A move never copies attendance into the destination class. Closed registers retain their original members and reports include their previous subjects. If a student has moved out, use **History** for corrections instead of reopening that register. Editing, moving or changing account access invalidates existing student sessions and outstanding recovery codes.

In the offline preview, try **CSE · Sem 5 · A → Students → Promote** with Neha Joshi and select **CSE · Sem 6 · A**. Sample account actions never ask for a real password. Reloading resets all changes.

## Leave and exam attendance

- Students use **Leave → Request leave** to choose one subject and inclusive dates. Keep reasons brief. The subject teacher and administrators can read them. Overlapping pending or approved requests for the same subject are blocked.
- In **Leave**, the assigned teacher or an administrator reviews each request and confirms **Approve** or **Reject**. The decision, reviewer and time are recorded. Students can check the result in the app. Decisions are final in this version. A rejected request can be resubmitted.
- **Eligibility** estimates attendance for a date range. The default covers all closed classes through today at a 75% target. Set a semester start date, end date and target from 1 to 100, then choose **Calculate**. The app compares the actual counts before rounding and shows how many consecutive classes would reach the target.
- Approval never changes the register or monthly reports. Select **Exclude absences covered by approved leave** only if the institution allows it. This removes covered absences from the estimate's denominator. A class attended during leave still counts. For example, three attendances in five classes give 60%. Excluding one approved absence gives 3/4 or 75%. A period with no counted classes has no result. The institution makes the final eligibility decision.

## Timetable and faculty

1. Create the teacher account from the local terminal. In **Timetable → Faculty assignments**, choose **Assign** or **Change**. A subject has at most one teacher. One teacher can cover several subjects. Choose **Unassigned** to return a subject to admin-only control.
2. Teachers can access current and past records for their assigned subjects. Changing faculty also changes access to those records. Reload after reassignment to refresh the subject list. A teacher without an assignment cannot read a roster.
3. Choose **Add class time**, then set the weekday, start, end and optional room. Overlapping slots are blocked for the same class, teacher or named room. Separate classes with different teachers and rooms can meet at the same time. Back-to-back classes are allowed. The register supports one class per subject per school day.
4. **Daily register** links to the timetable when a class is scheduled today. Times follow the school clock. The timetable is a weekly plan. It does not create attendance records, enforce check-in hours or automatically close classes. Removing a time keeps attendance history intact.

## Taking attendance

1. Sign in and select a subject. An admin can choose **New subject**. Subjects within the selected class share its student list.
2. An admin chooses **Add student** and enters a name and roll number. With consent, capture one face, or finish later under **Students → Register face**.
3. Click **QR pass** on the student's row and display the downloaded code on a second screen. It works for five minutes in the issuing staff session and selected subject. Reissuing it there replaces the previous pass.
4. Choose **Scan QR → Start scanner**. Check the name, start the face camera and click **Begin camera check**. The operator captures a neutral pose, then two prompted expressions in the order shown. Finish within 45 seconds and before the pass expires. For a failed attempt, start a new check.
5. Review **Daily register** or **History** for the selected subject. Search by name or roll number. **Export CSV** includes all filtered rows across pages. The **Students** export contains the selected class roster.
6. Review pending students. Choose **Close class** and confirm the counts before the school day ends. A closed class stops new check-ins. Before any correction, choose **Reopen class** on the same day to resume check-ins, then review and close it again.

## Correcting a closed class

In **History**, find the student and date. Choose **Correct**, check the proposed change and enter a reason of 3–240 characters. Confirm with **Mark present** or **Mark absent**. Use **Review** for the change log and any subsequent corrections. Reasons are for staff, so avoid unnecessary personal information.

Only students on that closed roster are eligible. The original scan and check-in time stay intact. A manual mark creates no camera evidence. The new status appears in the daily register, history, reports and subsequent exports. Each change records the account, school time, reason and old and new status. If another staff member changed the mark, reload before deciding again. The first correction keeps the class closed. Further changes go through **Review**.

## Reading the register

- **Pending** means no successful check-in yet. A valid same-day check-in can complete a legacy incomplete entry. On close, the system saves the roster and counts students without a completed check-in as absent. Students added later stay out of that class unless it is reopened and closed again.
- The desktop register shows up to five earlier closed dates. A dash in those columns means the student was outside that class roster. **History** lists closed rosters, plus recorded check-ins for days without a closed roster. Open days, including days left open overnight, are excluded from reports.
- **Reports** shows attendance by date for the selected month, with one line per student. **My attendance** shows the student's subjects and class dates. The overall rate uses total attended classes divided by total eligible classes. Each subject counts separately, including on the same date.
- The in-app warning appears below 75% for the selected month. For example, a student at 2 of 4 needs four consecutive attendances to reach 6 of 8. The report flags a shortfall if even one class per remaining day would fall short. Actual scheduled classes may be fewer. Use Eligibility for a whole semester. No messages are sent. **Download PDF** creates a report on demand in the browser. Pages are rendered as images to preserve names in the browser's fonts.

## Explore attendance and alerts

- In **Reports** or **My attendance**, choose a month and select a coloured date. Students can see their marks by subject. Staff can expand the list of absent students for the selected subject. Unmarked dates have no closed register for that person or class.
- **Subject comparison** uses the student's own marks or, for staff, totals across each visible subject's closed rosters. Teachers see only assigned subjects in the selected class. A vertical marker shows 75%.
- Staff can choose **Below 75%** to list students with recorded classes below the monthly target, starting with the lowest rate. **Export list** saves just this list as CSV. The PDF continues to include all entries.
- **Eligibility** calculates how many consecutive classes a student must attend to reach a target or can miss while staying at it. For example, 9 of 10 allows two absences at 75%. At 9 of 12, the next class is required. At a target of 100%, a counted absence cannot be made up. Forecasts use exact fractions and assume no further exemptions.
- The **Notifications** bell checks the current school month when opened. Students see their subjects below 75%, pending leave count and five recent leave decisions. Staff see the selected subject's attendance warnings and pending requests. Leave updates are independent of the report month. Open the bell again to refresh. Notifications stay in the app.

## Local setup without Docker

Use Node.js 22 or later, MySQL 8+ and Python 3.13. Building dlib may require CMake and a C++ compiler. On macOS, install the Xcode Command Line Tools and CMake first.

### Database

For a **new** installation, create an empty database and import the schema from the repository root with a MySQL setup account.

```sh
mysql -u root -p -e 'CREATE DATABASE smart_attendance CHARACTER SET utf8mb4'
mysql -u root -p smart_attendance < backend-node/schema.sql
```

Create a local application account with SELECT, INSERT and UPDATE permissions on this database and DELETE on the timetable table only. Enter its credentials in `backend-node/.env` after copying the example below. Keep the file out of Git.

### Upgrading an existing database

Phases 6–8 use the Phase 5 schema without a migration. Skip this section for a new database. Stop the old services, back up the database and keep the original Node environment settings. Inspect the existing tables before changing them.

- If `cohorts`, `leave_requests` and both `cohort_id` columns exist, go directly to **Enable student account management**.
- If `timetable`, `corrections` and `subjects.teacher_id` already exist, go directly to **Enable separate classes and leave**.
- If you have `accounts`, `class_members` and `class_days`, go directly to **Enable timetables and corrections**.
- If you already have `staff` and `subjects`, go directly to **Enable student access and reports**.
- For the original daily register, check the keys below and run all five migrations in order.

```sql
SHOW CREATE TABLE students;
SHOW CREATE TABLE attendance;
SELECT roll_no, COUNT(*) FROM students GROUP BY roll_no HAVING COUNT(*) > 1;
SELECT student_id, date, COUNT(*) FROM attendance GROUP BY student_id, date HAVING COUNT(*) > 1;
```

Compare columns with [schema.sql](backend-node/schema.sql). Existing JSON strings in a nullable TEXT or JSON face_encoding column are supported. Resolve any duplicate records manually before adding indexes. Run only the statements for missing unique keys.

```sql
ALTER TABLE students ADD UNIQUE KEY unique_roll (roll_no);
ALTER TABLE attendance ADD UNIQUE KEY one_per_day (student_id, date);
```

Run [upgrade.sql](backend-node/upgrade.sql) **once** against the previous daily schema. If the existing unique key on student_id and date has a different name, substitute that name for one_per_day in the DROP INDEX clause first. Use the actual database name in the following command.

```sh
mysql -u root -p smart_attendance < backend-node/upgrade.sql
```

The migration assigns previous rows to **General** with an unknown staff member. It replaces the daily key with a unique key on student, subject and date. MySQL schema changes can commit separately. If any statement fails, inspect the tables before retrying. The app checks required indexes at startup and never migrates records automatically. Upgrade both services together and regenerate old QR passes.

#### Enable student access and reports

Run [phase3.sql](backend-node/phase3.sql) once against the subject-wise schema. It renames `staff` to `accounts`, preserves sign-ins and adds student links and class membership.

```sh
mysql -u root -p smart_attendance < backend-node/phase3.sql
```

Existing attendance remains in **History**. Earlier days have no confirmed roster or class closure, so reports exclude them. Start closing classes after upgrading.

#### Enable timetables and corrections

Run [phase4.sql](backend-node/phase4.sql) once on the student-report schema. For a manual installation, use the database setup account.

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

#### Enable separate classes and leave

Run [phase5.sql](backend-node/phase5.sql) once against a backed-up Phase 4 database. Confirm that the old unique index on `subjects.name` is called `name` using `SHOW INDEX FROM subjects`. If it differs, adjust the DROP INDEX clause before running. This replaces the global subject-name constraint with one per class.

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

#### Enable student account management

For an existing Phase 5–8 installation, use a verified backup and stop the register. Check `SHOW COLUMNS FROM accounts LIKE 'active'` in MySQL. If the column exists, skip this migration. Otherwise apply [phase9.sql](backend-node/phase9.sql) **once**. Existing accounts start active. The new restore tool also accepts older SmartAttendance archives and treats those accounts as active. New exports preserve suspensions.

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

### Face service

In one terminal, from the repository root, run

```sh
cd face-service-python
python3.13 -m venv venv
source venv/bin/activate
python -m pip install -r requirements.txt
python app.py
```

The Python service listens on 127.0.0.1 port 5001. It receives frames from Node and does not need database credentials.

### Register

In a second terminal, from the repository root, run

```sh
cd backend-node
npm ci
test -f .env || cp .env.example .env
# Set DB_HOST, DB_USER, DB_PASSWORD and DB_NAME in .env before continuing.
# First setup only. Replace these example usernames and enter passwords at the prompts.
npm run staff -- create registrar admin
npm run staff -- create instructor teacher
npm start
```

After enrollment, link a student with `npm run staff -- create learner01 student CS-203` using the correct roll number. Use 12–128 characters for each password. To change a password from the backend-node directory, run `npm run staff -- reset instructor` with the correct username. This invalidates that account's previous sessions. Account passwords are stored as salted scrypt hashes. Sessions expire after eight hours or on server restart. Ten sign-in attempts within a minute temporarily throttle the workstation.

Open [the register](http://127.0.0.1:3000) and allow the camera when requested. The QR reader is served locally. Set ATTENDANCE_TZ to the school's IANA time zone if it differs from Asia/Kolkata. The server derives date and time from the same instant.

## What gets verified

- Express reads the student and subject from the server-side pass and records the signed-in staff member. The browser cannot set the verification outcome. A MySQL unique key prevents concurrent duplicate marks.
- Each camera challenge is single-use. Python checks that exactly one face matches the stored descriptor in each frame at tolerance 0.5. It compares eyelid and lip distances with the neutral pose for both prompts. Node and Python process frames in memory. The database stores the enrollment descriptor.
- Restarting Node clears active passes, challenges and sessions. A successful check consumes the pass.

## Limits and privacy

This is a loopback-only classroom project. The movement check is a heuristic against a single still photo. It cannot establish that the images came from a live camera or rule out prepared images, video or synthetic media. The thresholds need testing on actual devices with consenting participants. Provide a supervised alternative for students who cannot perform an action or decline biometrics. Review disputed results with a person.

Use synthetic data for demos. Protect the workstation, staff provisioning terminal, database, backups and CSV and PDF exports. Set retention and deletion procedures before using real records. The app uses local HTTP and an HttpOnly, SameSite=Strict session cookie. Do not expose these servers to a network.

## Tests

Chrome checks the web app manifest and installability. A separate disposable server stops and restarts so the test can verify the recovery page and return to sign-in. No app is installed on the test computer.

The browser checks cover the admin overview on desktop and mobile, one-time recovery, session invalidation and encrypted downloads. The MySQL check restores fictional records into a separate database and compares all ten tables with the original snapshot. The Docker check also verifies an encrypted archive inside the register container.

```sh
(cd backend-node && npm test)
(cd face-service-python && venv/bin/python -m unittest -v)
```

The Node tests use in-memory requests and database doubles. Python tests cover invalid frames, face counts, expression order and descriptor comparisons. GitHub Actions also runs a Chrome and MySQL smoke test with fictional records, two staff roles, a database upgrade, two subjects, a real QR round trip, simulated camera frames and a fake face service. Chrome also checks the offline preview, student access, closed register membership, subject permissions, timetable edits, correction history, Excel import, class isolation, leave decisions, eligibility estimates, PDF generation and responsive layouts. A separate Docker workflow starts the stack and checks its services. Camera permissions and face recognition with a consenting person still require a supervised device check.
