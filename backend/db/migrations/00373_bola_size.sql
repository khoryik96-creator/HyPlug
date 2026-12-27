-- user_preference.bola_size: how large Bola's ball is for one person (pixels
-- across), chosen in Settings › Bola. NULL until they choose one.
-- user_preference already has row-level security (each person their own row).
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- Its values are bounded by the API contract (Preferences.bolaSize).
ALTER TABLE user_preference ADD COLUMN bola_size integer CHECK (bola_size BETWEEN 1 AND 1000);

-- +goose Down
ALTER TABLE user_preference DROP COLUMN IF EXISTS bola_size;
