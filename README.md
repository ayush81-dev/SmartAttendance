# SmartAttendance

A QR pass is easy to forward to a friend in class. I built SmartAttendance to make that kind of proxy attendance harder.
The teacher scans the pass, then the app checks the student's face before marking them present in the subject register.

## Screenshots

All names and marks are fictional. The scanner shows a sample QR code on a simulated camera feed.

| Sign in | Daily register |
| :---: | :---: |
| [![Empty sign-in form](docs/screenshots/login.jpg)](docs/screenshots/login.jpg) | [![Operating Systems register with 12 of 16 students present](docs/screenshots/daily-register.jpg)](docs/screenshots/daily-register.jpg) |
| **QR scan** | **Student report** |
| [![Scanning a sample QR pass for Operating Systems](docs/screenshots/qr-scan.jpg)](docs/screenshots/qr-scan.jpg) | [![Monthly attendance calendar and percentages by subject](docs/screenshots/student-report.jpg)](docs/screenshots/student-report.jpg) |

## Features

- Teachers can see who's present and who's still pending for each subject.
- Each QR pass works once, expires after five minutes and belongs to the staff session that issued it.
- Teachers can correct a mark later. The register keeps the original entry, the reason and who changed it.
- Students can check attendance by subject and see how many classes they need to reach 75%.
- Students can request leave. Teachers can review it without changing the original attendance record.
- Admins can import an Excel roster, assign teachers and move students between sections or semesters.
- Staff can export a register as CSV. Students can download their monthly report as a PDF.

## Architecture

```mermaid
flowchart LR
    browser["Browser<br/>HTML, CSS, JavaScript"] -->|HTTP| api["Node.js + Express"]
    api -->|Attendance records| db[(MySQL)]
    api -->|Face checks| face["Python face service<br/>Flask + face_recognition"]
```

I used plain HTML, CSS and JavaScript for the browser, Node.js with Express for the API, and MySQL for the register. A separate Flask service runs `face_recognition` without needing access to the database.

### How a check-in works

1. The teacher opens a subject and generates a QR pass for an enrolled student.
2. The student shows the pass to the classroom camera. Express checks the pass and returns the student's name.
3. The teacher captures a neutral pose, then two prompted movements within 45 seconds.
4. The face service checks the match in all three frames and the order of the movements.
5. If both checks pass, Express records the time and marks the student present. MySQL blocks a second entry for the same student, subject and day.

### What I learned

If a student moves from Section A to Section B on Friday, they still belong on Section A's register for Monday. I realised I couldn't build old reports from today's class list. So when a teacher closes a class, I save who was enrolled that day.

## Setup

### Docker

For a fresh install, start Docker Desktop with Compose v2 and run these commands from the repository root. If you already have a database, [check the upgrade steps](docs/upgrades.md) first.

```sh
sh classroom.sh start
sh classroom.sh account create registrar admin
```

Choose a password when prompted. Open [SmartAttendance](http://127.0.0.1:3000) on the same computer and sign in as `registrar`. Create the account only once. Use `sh classroom.sh stop` to shut down and `sh classroom.sh start` to resume. Keep the generated `.classroom.env` private and backed up.

[Manual setup](docs/setup.md#local-setup-without-docker) · [Offline demo with sample data](docs/setup.md#try-the-offline-preview) · [Classroom guide](docs/classroom.md) · [Account recovery and backups](docs/administration.md)

## Tests

Run the Node.js tests from the repository root with Node.js 22 or later.

```sh
(cd backend-node && npm ci && npm test)
```

[Python tests and browser checks](docs/testing.md) cover the face service and the classroom workflow.

## Limitations

- The app runs on **one supervised computer**. Students and staff use the same machine. Keep the server off the public internet.
- **The movement check can be fooled.** It offers limited protection against a still photo. It cannot reliably detect spoofing with prepared images or video. A teacher still needs to supervise the check.
- The register supports one class per subject per day. Only closed classes count towards monthly reports.
- The database stores face templates. Get consent before enrollment and offer another way to take attendance for anyone who opts out.
