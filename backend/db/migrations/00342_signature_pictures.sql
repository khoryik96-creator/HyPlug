-- emails module: a picture a person adds to their own signature is kept as a
-- banner is (one way to show and send pictures), but it is theirs: not listed
-- with the company's banners, nor deleted from there.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE email_banner ADD COLUMN personal boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE email_banner DROP COLUMN IF EXISTS personal;
