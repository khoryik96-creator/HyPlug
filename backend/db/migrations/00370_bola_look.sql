-- user_preference.bola_look: how Bola's ball and its trail look for one
-- person (lights, silk, liquid, pearl or classic), chosen in Settings › Bola.
-- NULL until they choose one. user_preference already has row-level security
-- (each person their own row), so no one's choice reaches anyone else.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
-- Its values are bounded by the API contract (BolaLook).
ALTER TABLE user_preference ADD COLUMN bola_look text
  CHECK (length(bola_look) BETWEEN 1 AND 20);

-- +goose Down
ALTER TABLE user_preference DROP COLUMN IF EXISTS bola_look;
