-- A company can require two-step sign-in of its owners and admins only (the
-- people who can change who sees what), not only of everyone. Companies made
-- from now on by hp tenant require it of them from the start; those already
-- here keep what they chose until an owner changes it.
-- +goose Up
ALTER TABLE tenant ADD COLUMN two_step_required_admins boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE tenant DROP COLUMN two_step_required_admins;
