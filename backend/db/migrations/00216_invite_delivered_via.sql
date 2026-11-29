-- identity: how an invitation went (user_link.delivered_via): from the
-- server's mail, the inviter's own mailbox, the server's test inbox, or not
-- at all (the link was shown to pass on). An invitation that went from
-- someone's own mailbox may have been read there (a copy, or a delegate), so
-- accepting it with Microsoft links only an account whose verified address is
-- the one invited. Invitations still unused that went from a mailbox before
-- this are marked so too (their email names the mailbox it went from); the
-- others were not recorded and stay null.
-- Committed migrations are never edited (CI enforces this): add a new file.

-- +goose Up
ALTER TABLE user_link ADD COLUMN delivered_via text CHECK (delivered_via IN ('server', 'mailbox', 'test_inbox', 'none'));
UPDATE user_link l SET delivered_via = 'mailbox'
FROM email e
WHERE l.kind = 'invite' AND l.used_at IS NULL AND e.tenant_id = l.tenant_id AND e.id = l.email_id AND e.mailbox_ref IS NOT NULL;

-- +goose Down
ALTER TABLE user_link DROP COLUMN IF EXISTS delivered_via;
