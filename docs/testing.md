# Testing the register

## Local tests

Use Node.js 22 or later. Run these commands from the project root. The Node tests use in-memory requests and database doubles.

```sh
(cd backend-node && npm ci && npm test)
```

For Python, follow the [face service setup](setup.md#face-service) through dependency installation. Then run the tests from the project root.

```sh
(cd face-service-python && venv/bin/python -m unittest -v)
```

Python tests cover invalid frames, face counts, expression order and descriptor comparisons.

## Integration checks

The [register workflow](../.github/workflows/checks.yml) creates disposable MySQL databases. Run these checks only on test databases. The [Docker workflow](../.github/workflows/containers.yml) checks the services together.

Chrome checks the web app manifest and installability. A separate disposable server stops and restarts so the test can verify the recovery page and return to sign-in. No app is installed on the test computer.

The browser checks cover the admin overview on desktop and mobile, one-time recovery, session invalidation and encrypted downloads. The MySQL check restores fictional records into a separate database and compares all ten tables with the original snapshot. The Docker check also verifies an encrypted archive inside the register container.

GitHub Actions runs a Chrome and MySQL smoke test with fictional records, two staff roles, a database upgrade, two subjects, a real QR round trip, simulated camera frames and a fake face service. Chrome also checks the offline preview, student access, closed register membership, subject permissions, timetable edits, correction history, Excel import, class isolation, leave decisions, eligibility estimates, PDF generation and responsive layouts. Camera permissions and face recognition with a consenting person still require a supervised device check.

[Back to SmartAttendance](../README.md)
