-- Reactions to emails (1.182.0), by the email's Message-ID.

-- name: EmailReactions :many
SELECT reaction, user_id, user_name, created_at FROM email_reaction
WHERE message_key = @message_key
ORDER BY created_at, user_id;

-- name: AddEmailReaction :execrows
INSERT INTO email_reaction (tenant_id, message_key, user_id, user_name, reaction)
VALUES (app_current_tenant(), @message_key, app_current_user(), @user_name, @reaction)
ON CONFLICT DO NOTHING;

-- name: RemoveEmailReaction :execrows
DELETE FROM email_reaction WHERE message_key = @message_key AND user_id = app_current_user() AND reaction = @reaction;
