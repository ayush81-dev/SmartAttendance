-- Run once on an existing Phase 5–8 installation, after making a backup.
ALTER TABLE accounts ADD active BOOLEAN NOT NULL DEFAULT TRUE;
