# Local setup

Run the commands from the repository root. If you have an existing database, [check the upgrade steps](upgrades.md) before starting a newer version.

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

## Local setup without Docker

Use Node.js 22 or later, MySQL 8+ and Python 3.13. Building dlib may require CMake and a C++ compiler. On macOS, install the Xcode Command Line Tools and CMake first.

### Database

For a **new** installation, create an empty database and import the schema from the repository root with a MySQL setup account.

```sh
mysql -u root -p -e 'CREATE DATABASE smart_attendance CHARACTER SET utf8mb4'
mysql -u root -p smart_attendance < backend-node/schema.sql
```

Create a local application account with SELECT, INSERT and UPDATE permissions on this database and DELETE on the timetable table only. Enter its credentials in `backend-node/.env` after copying the example below. Keep the file out of Git.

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

## Install the local web app

1. Start the local register with Docker or the [manual setup](#local-setup-without-docker). On the same computer, open [SmartAttendance](http://127.0.0.1:3000) using the configured port.
2. If **Install app** appears on the sign-in page or in the workspace, select it and confirm in the browser. Otherwise, check the browser's install menu or keep using the web page. The standalone window uses the same local server and account permissions.
3. Start the server before launching the installed app. If the **Register unavailable** screen appears, restart the server on the same port and choose **Try again**. A restart requires signing in again.

The service worker handles failed page navigations only. It stores no records in Cache Storage and never queues changes. If a request fails during attendance, refresh the register after reconnecting and check the student's status before retrying. Sign out when leaving a shared computer.

On narrow screens, students have direct links to attendance, timetable, leave and eligibility at the bottom. Staff can use **More** for additional destinations. On a desktop, all destinations appear in the sidebar.

The server accepts connections from this computer only. Installing the app does not enable access from another device. The standalone preview HTML runs offline with fictional records and has no installation prompt.

## Try the offline preview

From a checkout with Node.js 22 or later, run the following once.

```sh
cd backend-node
npm ci
npm run preview
```

Open `SmartAttendance-Preview.html` in the repository root in a modern browser. The single file includes fictional records for December 2026. Switch between CSE and ECE to see different rosters. Choose **Timetable** to try scheduling or changing a teacher. From **Daily register**, close the class, open **History** and correct a mark. **View as student** shows Ananya Patel's report and read-only timetable. To try a leave decision, submit a request as a student, switch back to staff and select the same subject in CSE. The preview can import Excel and export CSV and PDF files. It uses no server, database or camera. Reloading resets the sample. Keep real student details out of this file.

The preview opens on **Overview**. Try selecting a class time to open its register, or choose **Face registration** to see students waiting for enrollment. The two administration tools explain how they work in the local app. The preview never asks for credentials or creates a database backup.

[Back to SmartAttendance](../README.md)
