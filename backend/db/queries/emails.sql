-- Queries owned by the emails module. Run inside a tenant-scoped transaction.

-- Email templates are the company's (owned_by is empty) or one person's own:
-- the database shows and changes only the company's and the asker's (its
-- own_or_company policy), so these need no other filter. Of two with one name
-- the asker's own comes first.
-- name: ListTemplates :many
SELECT * FROM email_template ORDER BY lower(name), owned_by NULLS LAST LIMIT 400;

-- name: GetTemplate :one
SELECT * FROM email_template WHERE id = @id;

-- name: InsertTemplate :one
INSERT INTO email_template (tenant_id, name, subject, body, body_html, created_by, owned_by)
VALUES (app_current_tenant(), @name, @subject, @body, sqlc.narg(body_html), app_current_user(),
        CASE WHEN @shared::boolean THEN NULL ELSE app_current_user() END)
RETURNING *;

-- name: DeleteTemplate :execrows
DELETE FROM email_template WHERE id = @id;

-- One row: the starters are still to be added (none before, by anyone, so
-- those an admin has deleted never come back for a colleague who sees none).
-- name: ClaimStarterTemplates :execrows
INSERT INTO email_template_starters (tenant_id) VALUES (app_current_tenant()) ON CONFLICT DO NOTHING;

-- The starter templates, the company's: added once, the first time anyone
-- opens the templates.
-- name: SeedTemplate :exec
INSERT INTO email_template (tenant_id, name, subject, body, created_by)
VALUES (app_current_tenant(), @name, @subject, @body, app_current_user())
ON CONFLICT DO NOTHING;

-- Optimistic concurrency: no row returned = stale version (or not found).
-- One made one's own (shared false) goes to who changes it.
-- name: UpdateTemplate :one
UPDATE email_template SET name = @name, subject = @subject, body = @body, body_html = sqlc.narg(body_html),
  owned_by = CASE WHEN @shared::boolean THEN NULL ELSE app_current_user() END,
  version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- name: InsertEmail :one
INSERT INTO email (tenant_id, candidate_id, application_id, contact_id, to_addresses, cc_addresses, bcc_addresses, subject, body,
                   body_html, salary, salary_restricted, fees_restricted, sent_by, sender_name, reply_to, to_candidate)
VALUES (app_current_tenant(), sqlc.narg(candidate_id), sqlc.narg(application_id), sqlc.narg(contact_id), @to_addresses::text[],
        @cc_addresses::text[], @bcc_addresses::text[], @subject, @body, sqlc.narg(body_html), @salary, @salary_restricted,
        @fees_restricted, coalesce(sqlc.narg(sent_by)::text, app_current_user()), @sender_name, @reply_to, @to_candidate)
RETURNING *;

-- name: SetEmailCalendar :exec
UPDATE email SET calendar = @calendar WHERE id = @id;

-- name: GetEmail :one
SELECT * FROM email WHERE id = @id;

-- Their own emails and the shortlists they were in.
-- name: ListCandidateEmails :many
SELECT e.* FROM email e
WHERE e.candidate_id = @candidate_id
   OR e.id IN (SELECT ec.email_id FROM email_candidate ec WHERE ec.candidate_id = @candidate_id::text)
ORDER BY e.id DESC LIMIT 200;

-- The candidates each of these emails is about (several: a shortlist).
-- name: EmailCandidateIDs :many
SELECT email_id, candidate_id FROM email_candidate WHERE email_id = ANY (@email_ids::text[]) ORDER BY email_id, position;

-- name: InsertEmailCandidate :exec
INSERT INTO email_candidate (tenant_id, email_id, candidate_id, application_id, position)
VALUES (app_current_tenant(), @email_id, @candidate_id, sqlc.narg(application_id), @position);

-- name: ListContactEmails :many
SELECT * FROM email WHERE contact_id = @contact_id ORDER BY id DESC LIMIT 200;

-- name: MarkEmail :exec
UPDATE email SET status = @status, error = sqlc.narg(error),
  sent_at = CASE WHEN @status = 'sent' THEN now() ELSE sent_at END
WHERE id = @id;

-- A queued reminder no longer due is not kept (it was never sent).
-- name: DeleteQueuedEmail :exec
DELETE FROM email WHERE id = @id AND status = 'queued';

-- name: UpdateQueuedReminderBody :exec
UPDATE email SET body = @body WHERE id = @id AND status='queued';

-- name: InsertBanner :one
INSERT INTO email_banner (tenant_id, name, content_type, size_bytes, storage_key, personal, created_by)
VALUES (app_current_tenant(), @name, @content_type, @size_bytes, @storage_key, @personal, app_current_user())
RETURNING *;

-- The company's banners; a picture in a person's own signature is not one.
-- name: ListBanners :many
SELECT * FROM email_banner WHERE deleted_at IS NULL AND NOT personal ORDER BY created_at, id LIMIT 100;

-- Banners an email shows, deleted ones too (they were in it when it was sent).
-- name: GetBanners :many
SELECT * FROM email_banner WHERE id = ANY(@ids::text[]);

-- name: DeleteBanner :execrows
UPDATE email_banner SET deleted_at = now() WHERE id = @id AND deleted_at IS NULL AND NOT personal;

-- name: InsertAttachment :one
INSERT INTO email_attachment (tenant_id, email_id, file_name, content_type, size_bytes, storage_key, created_by)
VALUES (app_current_tenant(), sqlc.narg(email_id), @file_name, @content_type, @size_bytes, @storage_key, app_current_user())
RETURNING *;

-- Files the user uploaded and has not sent yet, among ids.
-- name: StagedAttachments :many
SELECT * FROM email_attachment WHERE id = ANY(@ids::text[]) AND email_id IS NULL AND created_by = app_current_user();

-- name: AttachToEmail :execrows
UPDATE email_attachment SET email_id = @email_id WHERE id = ANY(@ids::text[]) AND email_id IS NULL;

-- name: EmailAttachments :many
SELECT * FROM email_attachment WHERE email_id = ANY(@email_ids::text[]) ORDER BY created_at, id;

-- Uploads never sent, left for a day: removed (their files too).
-- name: DeleteStaleAttachments :many
DELETE FROM email_attachment WHERE email_id IS NULL AND created_at < now() - interval '1 day' RETURNING storage_key;

-- name: MailboxForUser :one
SELECT * FROM email_mailbox WHERE user_id = @user_id FOR UPDATE;
-- name: SaveMailbox :one
INSERT INTO email_mailbox(provider,address,host,port,tls,username,sealed_secret)
VALUES (@provider,@address,@host,@port,@tls,@username,@sealed_secret)
ON CONFLICT(tenant_id,user_id) DO UPDATE SET id=new_id('mbx'),provider=excluded.provider,address=excluded.address,
 host=excluded.host,port=excluded.port,tls=excluded.tls,username=excluded.username,sealed_secret=excluded.sealed_secret,version=email_mailbox.version+1,updated_at=now()
RETURNING *;
-- name: DeleteMailbox :exec
DELETE FROM email_mailbox WHERE user_id=app_current_user();
-- name: RefreshMailboxSecret :exec
UPDATE email_mailbox SET sealed_secret = @sealed_secret,updated_at=now() WHERE id = @id;
-- name: SaveMailboxState :exec
INSERT INTO email_mailbox_state(state_hash,provider,sealed_verifier,expires_at) VALUES (@state_hash,@provider,@sealed_verifier,@expires_at)
ON CONFLICT(tenant_id,user_id) DO UPDATE SET state_hash=excluded.state_hash,provider=excluded.provider,sealed_verifier=excluded.sealed_verifier,expires_at=excluded.expires_at,consumed=false,sealed_code=NULL,ticket_hash=NULL;
-- The provider's redirect: the sign-in code is parked (sealed) on the state,
-- once, with the hash of the ticket handed to that browser.
-- name: ParkMailboxCode :execrows
UPDATE email_mailbox_state SET consumed=true,sealed_code=sqlc.narg(sealed_code),ticket_hash=sqlc.narg(ticket_hash)
WHERE state_hash = @state_hash AND expires_at>now() AND NOT consumed;
-- The signed-in person's own parked sign-in for a ticket (row-level security
-- shows only their own: someone else's ticket finds nothing).
-- name: ParkedMailbox :one
SELECT * FROM email_mailbox_state WHERE ticket_hash = @ticket_hash AND consumed AND sealed_code IS NOT NULL AND expires_at>now();
-- name: ClearMailboxStates :exec
DELETE FROM email_mailbox_state WHERE user_id=app_current_user();
-- name: BindEmailDelivery :exec
UPDATE email SET mailbox_ref=sqlc.narg(mailbox_ref),delivery_mode = @delivery_mode WHERE id = @id;

-- name: FinishMailboxState :execrows
DELETE FROM email_mailbox_state WHERE state_hash = @state_hash AND consumed;
-- name: LockMailboxUser :exec
SELECT pg_advisory_xact_lock(hashtextextended(app_current_tenant() || ':' || app_current_user(),0));
-- name: MailboxForDelivery :one
SELECT * FROM email_mailbox WHERE user_id = @user_id;

-- The agency's own app details for a mail provider (Settings > Email connection).
-- name: MailApps :many
SELECT * FROM email_mail_app ORDER BY provider;

-- name: MailApp :one
SELECT * FROM email_mail_app WHERE provider = @provider;

-- name: SaveMailApp :exec
INSERT INTO email_mail_app (tenant_id, provider, client_id, sealed_secret, secret_ending, updated_by)
VALUES (app_current_tenant(), @provider, @client_id, @sealed_secret, @secret_ending, app_current_user())
ON CONFLICT (tenant_id, provider) DO UPDATE SET client_id = EXCLUDED.client_id, sealed_secret = EXCLUDED.sealed_secret,
  secret_ending = EXCLUDED.secret_ending, updated_by = EXCLUDED.updated_by, updated_at = now();

-- name: DeleteMailApp :exec
DELETE FROM email_mail_app WHERE provider = @provider;

-- name: MarkBounced :exec
UPDATE email SET bounced_to = @bounced_to, bounced_at = coalesce(bounced_at, now()) WHERE id = @id;

-- Email signatures: each person's own (row-level security).

-- name: GetEmailSignature :one
SELECT * FROM email_signature WHERE user_id = app_current_user();

-- name: SaveEmailSignature :one
INSERT INTO email_signature (tenant_id, user_id, body_html) VALUES (app_current_tenant(), app_current_user(), @body_html)
ON CONFLICT (tenant_id, user_id) DO UPDATE SET body_html = excluded.body_html, version = email_signature.version + 1, updated_at = now()
  WHERE email_signature.version = @version
RETURNING *;

-- name: BeginEmailDelivery :execrows
UPDATE email SET delivery_attempted_at = now()
WHERE id = @id AND status = 'queued' AND delivery_attempted_at IS NULL;

-- name: ReleaseEmailDelivery :exec
UPDATE email SET delivery_attempted_at = NULL WHERE id = @id AND status = 'queued';

-- WhatsApp templates are each person's own: the database shows and changes
-- only the asker's (its own_template policy), so these need no other filter.
-- name: ListWhatsAppTemplates :many
SELECT * FROM whatsapp_template ORDER BY lower(name) LIMIT 200;

-- name: GetWhatsAppTemplate :one
SELECT * FROM whatsapp_template WHERE id = @id;

-- name: InsertWhatsAppTemplate :one
INSERT INTO whatsapp_template (tenant_id, name, body, created_by)
VALUES (app_current_tenant(), @name, @body, app_current_user())
RETURNING *;

-- The starter WhatsApp templates, added when a person with none opens their
-- list. Two of their requests at once: the second waits, then adds nothing.
-- name: SeedWhatsAppTemplate :exec
INSERT INTO whatsapp_template (tenant_id, name, body, created_by)
VALUES (app_current_tenant(), @name, @body, app_current_user())
ON CONFLICT DO NOTHING;

-- Optimistic concurrency: no row returned = stale version (or not found).
-- name: UpdateWhatsAppTemplate :one
UPDATE whatsapp_template SET name = @name, body = @body, version = version + 1, updated_at = now()
WHERE id = @id AND version = @expected_version
RETURNING *;

-- name: DeleteWhatsAppTemplate :execrows
DELETE FROM whatsapp_template WHERE id = @id;

-- Merging duplicate contacts: emails to the duplicate, and everyone's Outlook
-- threads linked to them, go to the contact kept (app_move_contact_emails, 00164).
-- name: MoveContactEmails :exec
SELECT app_move_contact_emails(@from_id::text, @to_id::text);

-- Whose CVs the email carries to someone other than that candidate.
-- name: SetEmailCVCandidates :exec
UPDATE email SET cv_candidate_ids = @candidate_ids::text[] WHERE id = @id;

-- CVs emailed in a period, by whom (reports: each user's activity); failed
-- emails are left out.
-- name: CVsEmailedBetween :many
SELECT sent_by, created_at, cv_candidate_ids, application_id FROM email
WHERE cardinality(cv_candidate_ids) > 0 AND status <> 'failed' AND created_at >= @from_time AND created_at < @to_time
  AND (coalesce(cardinality(@sender_ids::text[]), 0) = 0 OR sent_by = ANY(@sender_ids::text[]))
ORDER BY created_at, id
LIMIT 100000;

-- CVs emailed from a candidate on a job (the email's own application, or a
-- shortlist's, whose CV it carries) between two instants (reports: a job's
-- first CV).
-- name: CVEmailsOnApplicationsBetween :many
SELECT e.application_id::text AS application_id, e.created_at FROM email e
WHERE e.application_id IS NOT NULL AND cardinality(e.cv_candidate_ids) > 0 AND e.status <> 'failed'
  AND e.candidate_id = ANY(e.cv_candidate_ids) AND e.created_at >= @from_time AND e.created_at < @to_time
UNION ALL
SELECT c.application_id::text, e.created_at FROM email e JOIN email_candidate c ON c.tenant_id = e.tenant_id AND c.email_id = e.id
WHERE c.application_id IS NOT NULL AND cardinality(e.cv_candidate_ids) > 0 AND e.status <> 'failed'
  AND c.candidate_id = ANY(e.cv_candidate_ids) AND e.created_at >= @from_time AND e.created_at < @to_time
LIMIT 100000;

-- Of some applications, those whose CV was emailed from them before an
-- instant (by email_cv_application_idx and email_candidate_application_idx).
-- name: ApplicationsCVEmailedBefore :many
SELECT e.application_id::text AS application_id FROM email e
WHERE e.application_id = ANY(@ids::text[]) AND cardinality(e.cv_candidate_ids) > 0 AND e.status <> 'failed'
  AND e.candidate_id = ANY(e.cv_candidate_ids) AND e.created_at < @before
UNION
SELECT c.application_id::text FROM email_candidate c JOIN email e ON e.tenant_id = c.tenant_id AND e.id = c.email_id
WHERE c.application_id = ANY(@ids::text[]) AND cardinality(e.cv_candidate_ids) > 0 AND e.status <> 'failed'
  AND c.candidate_id = ANY(e.cv_candidate_ids) AND e.created_at < @before;

-- An email whose sending job ended without trying (cancelled after a
-- restore, or stopped): not sent, saying why. One whose delivery was
-- attempted may have gone, and is left as it is.
-- name: FailUnsentEmail :one
UPDATE email SET status = 'failed', error = @error
WHERE id = @id AND status = 'queued' AND delivery_attempted_at IS NULL
RETURNING id, fees_restricted;

-- How some emails went (the Team page: invitations).
-- name: EmailStates :many
SELECT id, status, error, coalesce(sent_at, created_at)::timestamptz AS at FROM email WHERE id = ANY(@ids::text[]);

-- Applications taken off their job: their emails stay with the candidate
-- (seen by whoever sees the candidate, not hidden behind a missing application).
-- name: ForgetEmailApplications :exec
UPDATE email SET application_id = NULL WHERE application_id = ANY(@ids::text[]);

-- name: ForgetEmailCandidateApplications :exec
UPDATE email_candidate SET application_id = NULL WHERE application_id = ANY(@ids::text[]);

-- A candidate merge that can be undone for 30 days (1.192.0): the emails and
-- shortlist mentions it moved, by id, and only those back; a mention dropped
-- (a shortlist that named both) is kept whole and put back.
-- name: MoveEmailsToCandidateNoted :many
UPDATE email SET candidate_id = @to_id::text WHERE candidate_id = @from_id::text RETURNING id;

-- name: MoveEmailsBack :many
UPDATE email SET candidate_id = @to_id::text WHERE candidate_id = @from_id::text AND id = ANY(@ids::text[]) RETURNING id;

-- name: DropShortlistDuplicatesNoted :one
WITH gone AS (
  DELETE FROM email_candidate d WHERE d.candidate_id = @from_id
    AND EXISTS (SELECT 1 FROM email_candidate k WHERE k.email_id = d.email_id AND k.candidate_id = @to_id)
  RETURNING d.*)
SELECT coalesce(jsonb_agg(to_jsonb(gone)), '[]'::jsonb)::jsonb AS rows FROM gone;

-- name: MoveShortlistsToCandidateNoted :many
UPDATE email_candidate SET candidate_id = @to_id WHERE candidate_id = @from_id RETURNING email_id;

-- name: MoveShortlistsBack :many
UPDATE email_candidate SET candidate_id = @to_id WHERE candidate_id = @from_id AND email_id = ANY(@email_ids::text[]) RETURNING email_id;

-- An email deleted since is left out (the undo goes on without it): it is
-- there while it names someone, or while the user may see it.
-- name: RestoreShortlistMentions :execrows
INSERT INTO email_candidate SELECT (jsonb_populate_record(NULL::email_candidate, x)).* FROM jsonb_array_elements(@rows::jsonb) AS x
WHERE EXISTS (SELECT 1 FROM email_candidate k WHERE k.email_id = x->>'email_id') OR EXISTS (SELECT 1 FROM email e WHERE e.id = x->>'email_id')
ON CONFLICT DO NOTHING;

-- The attachments sent since a moment that may be one of some CVs: of the size
-- of one's file or its PDF copy (cvs_sent.go compares them byte for byte), or
-- by the name of one's PDF copy on an email with that candidate's CV: a PDF
-- copy is made again at times.
-- name: AttachmentsLikeCVs :many
SELECT a.storage_key, a.file_name, a.size_bytes, e.id, e.sent_by, e.contact_id, e.cv_candidate_ids, e.created_at,
  (e.to_addresses || e.cc_addresses || e.bcc_addresses)::text[] AS addresses, coalesce(e.sent_at, e.created_at)::timestamptz AS at
FROM email_attachment a JOIN email e ON e.id = a.email_id
WHERE e.status <> 'failed' AND e.created_at >= @since::timestamptz
  AND (a.size_bytes = ANY(@sizes::integer[]) OR (a.file_name = ANY(@pdf_names::text[]) AND e.cv_candidate_ids && @candidate_ids::text[]))
ORDER BY (a.file_name = ANY(@pdf_names::text[])) DESC, e.id DESC LIMIT 1000;

-- When each of these candidates was last sent an email at one of their own addresses, not returned from there (who is
-- worth a call again for a job, 1.278.0): as the candidate page's Last contact counts them. addresses are theirs, one a
-- row beside the candidate's id, lower case.
-- name: LastEmailedCandidates :many
WITH their AS (
  SELECT unnest(@candidate_ids::text[]) AS candidate_id, unnest(@addresses::text[]) AS address
), about AS (
  SELECT t.candidate_id, t.address, e.id FROM their t JOIN email e ON e.candidate_id = t.candidate_id
  UNION
  SELECT t.candidate_id, t.address, c.email_id FROM their t JOIN email_candidate c ON c.candidate_id = t.candidate_id
)
SELECT a.candidate_id::text AS candidate_id, max(coalesce(e.sent_at, e.created_at))::timestamptz AS at
FROM about a JOIN email e ON e.id = a.id
WHERE e.status = 'sent'
  AND EXISTS (SELECT 1 FROM unnest(e.to_addresses) AS x WHERE lower(btrim(x)) = a.address)
  AND NOT EXISTS (SELECT 1 FROM unnest(e.bounced_to) AS x WHERE lower(btrim(x)) = a.address)
GROUP BY a.candidate_id;

-- When each of these contacts was last sent an email that did not come back (the lists' Last contact, 1.287.0).
-- name: LastEmailedContacts :many
SELECT e.contact_id::text AS contact_id, max(coalesce(e.sent_at, e.created_at))::timestamptz AS at
FROM email e
WHERE e.contact_id = ANY(@contact_ids::text[]) AND e.status = 'sent'
  AND EXISTS (SELECT 1 FROM unnest(e.to_addresses) AS x
    WHERE NOT EXISTS (SELECT 1 FROM unnest(e.bounced_to) AS b WHERE lower(btrim(b)) = lower(btrim(x))))
GROUP BY e.contact_id;

-- The candidates emails sent since then are about, and the contacts they went to (the lists' "quiet for" filter,
-- 1.288.0); whether an email reached themselves, LastEmailedCandidates and LastEmailedContacts say.
-- name: CandidatesEmailedAbout :many
WITH sent AS (SELECT id, candidate_id FROM email WHERE status = 'sent' AND coalesce(sent_at, created_at) >= @since::timestamptz)
SELECT candidate_id::text AS candidate_id FROM sent WHERE candidate_id IS NOT NULL
UNION SELECT c.candidate_id FROM sent JOIN email_candidate c ON c.email_id = sent.id;

-- name: ContactsEmailed :many
SELECT DISTINCT contact_id::text AS contact_id FROM email
WHERE contact_id IS NOT NULL AND status = 'sent' AND coalesce(sent_at, created_at) >= @since::timestamptz;
