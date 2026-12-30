# SmartAttendance

A subject-wise register for a supervised classroom computer. One class shares a roster across all subjects. Each student can check in once per subject per school day.

## Staff access

| Task | Teacher | Admin |
| --- | --- | --- |
| View the roster and export attendance for any subject | Yes | Yes |
| Generate a pass and supervise check-in | Yes | Yes |
| Create subjects and students or enroll faces | No | Yes |

The local operator creates staff accounts from the terminal. There is no public signup or default password. Sign out before handing over the workstation.

## Taking attendance

1. Sign in and select a subject. An admin can choose **New subject**. All subjects use the same student list.
2. An admin chooses **Add student** and enters a name and roll number. With consent, capture one face, or finish later under **Students → Register face**.
3. Click **QR pass** on the student's row and display the downloaded code on a second screen. It works for five minutes in the issuing staff session and selected subject. Reissuing it there replaces the previous pass.
4. Choose **Scan QR → Start scanner**. Check the name, start the face camera and click **Begin camera check**. The operator captures a neutral pose, then two prompted expressions in the order shown. Finish within 45 seconds and before the pass expires. For a failed attempt, start a new check.
5. Review **Today** or **History** for the selected subject. Search by name or roll number. **Export CSV** includes all filtered rows across pages. The **Students** export is the shared roster.

Pending means no successful check-in for this subject today. It does not establish absence. A valid same-day check-in can complete a legacy incomplete entry.

## Local setup

Use Node.js 22 or later, MySQL 8+ and Python 3.13. Building dlib may require CMake and a C++ compiler. On macOS, install the Xcode Command Line Tools and CMake first.

### Database

For a **new** installation, create an empty database and import the schema from the repository root with a MySQL setup account.

```sh
mysql -u root -p -e 'CREATE DATABASE smart_attendance CHARACTER SET utf8mb4'
mysql -u root -p smart_attendance < backend-node/schema.sql
```

Create a local application account with SELECT, INSERT and UPDATE permissions on this database. Enter its credentials in `backend-node/.env` after copying the example below. Keep the file out of Git.

### Upgrading the previous daily register

Skip this section for a new database. Stop the old services, back up the database and keep the original Node environment settings. Inspect the existing tables before changing them.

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

Use 12–128 characters for each password. To change a password from the backend-node directory, run `npm run staff -- reset instructor` with the correct username. This invalidates that account's previous sessions. Staff passwords are stored as salted scrypt hashes. Sessions expire after eight hours or on server restart. Ten sign-in attempts within a minute temporarily throttle the workstation.

Open [the register](http://127.0.0.1:3000) and allow the camera when requested. The QR reader is served locally. Set ATTENDANCE_TZ to the school's IANA time zone if it differs from Asia/Kolkata. The server derives date and time from the same instant.

## What gets verified

- Express reads the student and subject from the server-side pass and records the signed-in staff member. The browser cannot set the verification outcome. A MySQL unique key prevents concurrent duplicate marks.
- Each camera challenge is single-use. Python checks that exactly one face matches the stored descriptor in each frame at tolerance 0.5. It compares eyelid and lip distances with the neutral pose for both prompts. Node and Python process frames in memory. The database stores the enrollment descriptor.
- Restarting Node clears active passes, challenges and sessions. A successful check consumes the pass.

## Limits and privacy

This is a loopback-only classroom project. The movement check is a heuristic against a single still photo. It cannot establish that the images came from a live camera or rule out prepared images, video or synthetic media. The thresholds need testing on actual devices with consenting participants. Provide a supervised alternative for students who cannot perform an action or decline biometrics. Review disputed results with a person.

Use synthetic data for demos. Protect the workstation, staff provisioning terminal, database, backups and CSV exports. Set retention and deletion procedures before using real records. The app uses local HTTP and an HttpOnly, SameSite=Strict session cookie. Do not expose these servers to a network.

## Tests

```sh
(cd backend-node && npm test)
(cd face-service-python && venv/bin/python -m unittest -v)
```

The Node tests use in-memory requests and database doubles. Python tests cover invalid frames, face counts, expression order and descriptor comparisons. GitHub Actions also runs a Chrome and MySQL smoke test with fictional records, two staff roles, a database upgrade, two subjects, a real QR round trip, simulated camera frames and a fake face service. Camera permissions and face recognition with a consenting person still require a supervised device check.
