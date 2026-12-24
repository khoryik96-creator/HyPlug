-- Queries owned by the offers module. Run inside a tenant-scoped transaction.

-- Which of these applications have an offer (merging candidates keeps them).
-- name: ApplicationsWithOffers :many
SELECT DISTINCT application_id FROM offer WHERE application_id = ANY(@ids::text[]);

-- name: InsertOffer :one
INSERT INTO offer (tenant_id, application_id, start_date, expires_on, terms, created_by)
VALUES (app_current_tenant(), sqlc.arg(application_id), sqlc.narg(start_date), sqlc.narg(expires_on), sqlc.narg(offer_terms), app_current_user())
RETURNING *;

-- name: GetOffer :one
SELECT * FROM offer WHERE id = @id;

-- name: ListOffers :many
SELECT * FROM offer
WHERE (sqlc.narg(application_id)::text IS NULL OR application_id = sqlc.narg(application_id))
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status))
  AND (sqlc.narg(answer_from)::date IS NULL
       OR (expires_on >= sqlc.narg(answer_from) AND status IN ('draft', 'pending_approval', 'approved', 'sent')))
ORDER BY id DESC
LIMIT 500;

-- Optimistic concurrency: no row returned = stale version (or not found).
-- name: UpdateOffer :one
UPDATE offer SET status = @status, start_date = sqlc.narg(start_date), expires_on = sqlc.narg(expires_on), terms = sqlc.narg(terms),
  requested_by = sqlc.narg(requested_by), decided_by = sqlc.narg(decided_by), decided_at = sqlc.narg(decided_at),
  decision_note = sqlc.narg(decision_note), sent_at = sqlc.narg(sent_at), answered_at = sqlc.narg(answered_at),
  version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- Visible only with offers.salary:read (row-level security).
-- name: OfferSalaries :many
SELECT * FROM offer_salary WHERE offer_id = ANY(@ids::text[]);

-- Writable only with offers.salary:update (row-level security).
-- name: PutOfferSalary :exec
INSERT INTO offer_salary (offer_id, tenant_id, amount, currency, period, updated_by)
VALUES (@offer_id, app_current_tenant(), sqlc.arg(amount)::text::numeric, @currency, @period, app_current_user())
ON CONFLICT (offer_id) DO UPDATE SET amount = EXCLUDED.amount, currency = EXCLUDED.currency, period = EXCLUDED.period,
  updated_by = EXCLUDED.updated_by, updated_at = now();

-- name: DeleteOfferSalary :exec
DELETE FROM offer_salary WHERE offer_id = @offer_id;

-- Offers waiting for approval that someone other than this user asked for
-- (no one approves their own; notifications).
-- name: AwaitingApproval :many
SELECT id, application_id, updated_at FROM offer
WHERE status = 'pending_approval' AND requested_by IS DISTINCT FROM @user_id::text
ORDER BY updated_at DESC, id DESC
LIMIT 50;

-- The salary offered on an application: an accepted offer's first, else the
-- latest offer still open. Visible only with offers.salary:read (row-level security).
-- name: OfferedSalary :one
SELECT s.amount::text AS amount, s.currency, s.period
  FROM offer o JOIN offer_salary s ON s.offer_id = o.id
 WHERE o.application_id = @application_id AND o.status NOT IN ('declined', 'withdrawn')
 ORDER BY (o.status = 'accepted') DESC, o.id DESC
 LIMIT 1;

-- The Today list (1.191.0): offers still open, sent or not (1.261.7), to be
-- answered between two days, the soonest first, with whose each is (1.196.4): who made it, asked for its
-- approval, or sent it as its approver (who sends a draft without asking
-- approves it by sending it: decided then, decided_at = sent_at). Who sent
-- an approved offer is not kept: it is who made it or asked for it.
-- name: LapsingOffers :many
SELECT id, application_id, expires_on::date AS expires_on, created_at, sent_at,
  array_remove(ARRAY[created_by, requested_by, CASE WHEN decided_at = sent_at THEN decided_by END], NULL)::text[] AS people
FROM offer
WHERE status IN ('draft', 'pending_approval', 'approved', 'sent') AND expires_on BETWEEN @from_day::date AND @to_day::date
ORDER BY expires_on, id
LIMIT 200;
