ALTER TABLE matie_personal_transfers ADD COLUMN archive_version INTEGER NOT NULL DEFAULT 1 CHECK (archive_version IN (1, 2));
