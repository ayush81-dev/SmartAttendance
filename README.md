# SmartAttendance

A daily attendance register for a supervised classroom computer. The operator enrolls students, issues short-lived QR passes and checks each student in with a face match. Each student can have one attendance record per school day.

## Using the register

1. Choose **Add student**, enter a name and roll number, and save. With the student's consent, start the camera and capture one face. To finish later, use **Students → Register face**.
2. Choose **QR pass** on the student's row. Let the student display the downloaded pass on a second screen. A pass expires after five minutes. Generating another one for the same student cancels the older pass.
3. Choose **Scan QR → Start scanner**. Check the name, start the face camera and choose **Verify & check in**. A failed match leaves the register unchanged.
4. Use **Today** for the current roster or **History** for recorded check-ins. Search by name or roll number. CSV export includes all filtered results across pages.

Pending means the student has no successful check-in today. It does not establish absence. Older incomplete entries can be completed with a valid check-in on the same date.

## Local setup

Use Node.js 22 or later, MySQL 8+ and Python 3.13. Building dlib may require CMake and a C++ compiler. On macOS, install the Xcode Command Line Tools and CMake first.

### Database

For a **new** installation, create an empty database and import the schema from the repository root with a MySQL setup account.

```sh
mysql -u root -p -e 'CREATE DATABASE smart_attendance CHARACTER SET utf8mb4'
mysql -u root -p smart_attendance < backend-node/schema.sql
```

Create a local application account with SELECT, INSERT and UPDATE permissions on this database. Enter its credentials in `backend-node/.env` after copying the example below. Keep the file out of Git.

For an **existing** installation, back up the database and keep the original Node environment settings. Inspect the tables before changing them.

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

The server checks both indexes at startup. It never migrates or deletes data automatically. Replace both services together. Old QR codes are invalid after upgrading.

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
# Set DB_HOST, DB_USER, DB_PASSWORD and DB_NAME in .env before starting.
npm start
```

Open [the register](http://127.0.0.1:3000) and allow the camera when requested. The QR reader is served locally. Set ATTENDANCE_TZ to the school's IANA time zone if it differs from Asia/Kolkata. The server derives date and time from the same instant.

## What gets verified

- The browser sends the scanned pass and a JPEG frame. Express resolves the student from a random, single-use token and asks Python to compare against the stored descriptor. The browser cannot set the verification results.
- The Python service rejects missing and multiple faces. It uses a face distance tolerance of 0.5. The database stores the reference descriptor. This app does not save camera images.
- The Node process keeps active passes in memory. Restarting it clears them. A MySQL unique key prevents two check-ins for the same student and date, even during concurrent requests.

## Limits and privacy

This is a single-operator, loopback-only project. Anyone with access to the running app can enroll students, issue passes and export records. The face comparison has no liveness check. A photo may be accepted, and a genuine student may be rejected. Keep a supervised manual alternative available and review mismatches with a person.

Use synthetic data for demos. Before a real rollout, add staff sign-in and permissions, restrict access to templates and exports, define retention and deletion procedures, and provide a non-biometric option. Do not expose these development servers to a network.

## Tests

```sh
(cd backend-node && npm test)
(cd face-service-python && venv/bin/python -m unittest -v)
```

The Node tests use in-memory requests and database doubles. Python tests cover invalid frames, face counts and descriptor comparisons. GitHub Actions also runs a Chrome and MySQL smoke test with fictional records, a real QR round trip and a fake face service. Camera permissions and face recognition with a consenting person still require a supervised device check.
