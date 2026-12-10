-- folders module (1.167.0): folders of job leads, as CV Studio's Job Leads
-- had (create, rename, delete, share; leads added and taken out). Only the
-- kind's check changes: folder_item holds the leads' ids as it does others'.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE folder DROP CONSTRAINT folder_kind_check;
ALTER TABLE folder ADD CONSTRAINT folder_kind_check CHECK (kind IN ('candidate', 'contact', 'company', 'lead'));

-- +goose Down
DELETE FROM folder WHERE kind = 'lead';
ALTER TABLE folder DROP CONSTRAINT folder_kind_check;
ALTER TABLE folder ADD CONSTRAINT folder_kind_check CHECK (kind IN ('candidate', 'contact', 'company'));
