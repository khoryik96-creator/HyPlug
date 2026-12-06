-- Remembered devices (00256): a browser remembered after the authenticator
-- code skips it at the person's next sign-ins until it ends (identity module,
-- remembered_devices.go).


-- Remembers a browser for days: never before the person's sessions were last
-- ended (a device remembered then would not count).
-- name: RememberDevice :one
WITH at AS (
  SELECT greatest(now(), (SELECT tokens_valid_after FROM app_user WHERE id = @user_id)) AS t
)
INSERT INTO remembered_device (tenant_id, user_id, token_hash, label, created_at, expires_at)
SELECT app_current_tenant(), @user_id, @token_hash, @label, at.t, at.t + make_interval(days => @days::int) FROM at
RETURNING id, expires_at;

-- Keeps the newest 20 of a person's devices, and none that has expired.
-- name: PruneRememberedDevices :exec
DELETE FROM remembered_device d WHERE d.user_id = @user_id AND (d.expires_at <= now()
  OR d.id NOT IN (SELECT k.id FROM remembered_device k WHERE k.user_id = d.user_id ORDER BY k.created_at DESC, k.id DESC LIMIT 20));

-- One of these tokens' hashes is a device remembered for the person that
-- still counts: not expired, within the company's limit since it was
-- remembered, and remembered after their sessions were last ended.
-- name: UseRememberedDevice :one
UPDATE remembered_device d SET last_used_at = now()
FROM tenant t, app_user u
WHERE t.id = d.tenant_id AND u.tenant_id = d.tenant_id AND u.id = d.user_id
  AND d.user_id = @user_id AND d.token_hash = ANY (@hashes::bytea[])
  AND d.expires_at > now()
  AND d.created_at + make_interval(days => t.two_step_remember_max_days) > now()
  AND d.created_at >= coalesce(u.tokens_valid_after, '-infinity'::timestamptz)
RETURNING d.id;

-- The person's devices that still count, newest first; expires_at is the
-- sooner of their own end and the company's limit.
-- name: RememberedDevices :many
SELECT d.id, d.label, d.created_at, d.last_used_at,
  least(d.expires_at, d.created_at + make_interval(days => t.two_step_remember_max_days))::timestamptz AS expires_at
FROM remembered_device d
JOIN tenant t ON t.id = d.tenant_id
JOIN app_user u ON u.tenant_id = d.tenant_id AND u.id = d.user_id
WHERE d.user_id = @user_id
  AND d.expires_at > now()
  AND d.created_at + make_interval(days => t.two_step_remember_max_days) > now()
  AND d.created_at >= coalesce(u.tokens_valid_after, '-infinity'::timestamptz)
ORDER BY d.created_at DESC, d.id DESC;

-- name: ForgetRememberedDevices :execrows
DELETE FROM remembered_device WHERE user_id = @user_id;

-- name: ForgetRememberedDevice :execrows
DELETE FROM remembered_device WHERE user_id = @user_id AND id = @id;

-- When the company stops letting devices be remembered.
-- name: ForgetCompanyRememberedDevices :exec
DELETE FROM remembered_device WHERE tenant_id = app_current_tenant();

-- name: TwoStepRememberMaxDays :one
SELECT two_step_remember_max_days FROM tenant WHERE id = app_current_tenant();

-- Rows changed: 0 when it was so already.
-- name: SetTwoStepRememberMaxDays :execrows
UPDATE tenant SET two_step_remember_max_days = @max_days WHERE id = app_current_tenant() AND two_step_remember_max_days <> @max_days;

-- A lower limit ends the company's devices for good: each ends at most that
-- many days after it was remembered, and a higher limit later does not bring
-- it back.
-- name: ShortenRememberedDevices :exec
UPDATE remembered_device SET expires_at = created_at + make_interval(days => @max_days::int)
WHERE tenant_id = app_current_tenant() AND expires_at > created_at + make_interval(days => @max_days::int);

-- The company's devices that have ended.
-- name: DropEndedRememberedDevices :exec
DELETE FROM remembered_device WHERE tenant_id = app_current_tenant() AND expires_at <= now();
