# Account recovery and backups

Run terminal commands from the repository root unless a step names another directory.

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

## Limits and privacy

This is a loopback-only classroom project. The movement check is a heuristic against a single still photo. It cannot establish that the images came from a live camera or rule out prepared images, video or synthetic media. The thresholds need testing on actual devices with consenting participants. Provide a supervised alternative for students who cannot perform an action or decline biometrics. Review disputed results with a person.

Use synthetic data for demos. Protect the workstation, staff provisioning terminal, database, backups and CSV and PDF exports. Set retention and deletion procedures before using real records. The app uses local HTTP and an HttpOnly, SameSite=Strict session cookie. Do not expose these servers to a network.

[Back to SmartAttendance](../README.md)
