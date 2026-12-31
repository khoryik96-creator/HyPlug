-- name: OutlookSync :one
SELECT * FROM email_outlook_sync WHERE mailbox_id = @mailbox_id;

-- The time it is asked, not when the asking began: a run it waited for
-- (the mailbox's lock) ended before, so only a run after it counts as its
-- check (refreshRequestedAt).
-- No row: a check asked moments ago has not run yet (and has not failed), so
-- this ask is that check; or Microsoft asked HyPlug to wait (retry_at), and
-- the check it waits for is this ask's. One already answered never holds a
-- new ask back (Refresh soon after the Outlook icon asked once): it is a new
-- check.
-- name: RequestOutlookSync :one
INSERT INTO email_outlook_sync(mailbox_id,generation,requested_at) VALUES (@mailbox_id,@generation,clock_timestamp())
ON CONFLICT (mailbox_id) DO UPDATE SET generation=excluded.generation, requested_at=clock_timestamp(), sync_error=NULL, retry_at=NULL
WHERE NOT (email_outlook_sync.requested_at >= clock_timestamp()-interval '20 seconds' AND email_outlook_sync.sync_error IS NULL
    AND (email_outlook_sync.last_sync_at IS NULL OR email_outlook_sync.last_sync_at < email_outlook_sync.requested_at)
  OR email_outlook_sync.sync_error IS NOT NULL AND email_outlook_sync.retry_at IS NOT NULL AND email_outlook_sync.retry_at > clock_timestamp())
RETURNING *;

-- name: RemoveOutlookSync :exec
DELETE FROM email_outlook_sync WHERE user_id=app_current_user();

-- checked: by the database's clock, as requested_at is, so a check is never
-- taken for one before the refresh it answered (another server's clock).
-- name: MarkOutlookSync :exec
UPDATE email_outlook_sync SET generation= @generation,last_sync_at=CASE WHEN @checked::boolean THEN clock_timestamp() ELSE last_sync_at END,sync_error=sqlc.narg(sync_error),
  retry_at=sqlc.narg(retry_at), ran_at=clock_timestamp()
WHERE mailbox_id= @mailbox_id;

-- name: MarkOutlookFolders :exec
UPDATE email_outlook_sync SET folders_at=now() WHERE mailbox_id = @mailbox_id;

-- name: SaveOutlookFolder :exec
INSERT INTO email_outlook_folder(mailbox_id,remote_id,name,kind,parent_id)
VALUES (@mailbox_id,@remote_id,@name,@kind,sqlc.narg(parent_id))
ON CONFLICT(mailbox_id,remote_id) DO UPDATE SET name=excluded.name,kind=excluded.kind,parent_id=excluded.parent_id;

-- name: RemoveMissingOutlookFolders :exec
DELETE FROM email_outlook_folder WHERE mailbox_id= @mailbox_id AND NOT(remote_id=ANY(@remote_ids::text[]));

-- name: OutlookFolders :many
SELECT * FROM email_outlook_folder WHERE mailbox_id= @mailbox_id
ORDER BY CASE kind WHEN 'inbox' THEN 0 WHEN 'drafts' THEN 1 WHEN 'sentitems' THEN 2 WHEN 'deleteditems' THEN 3 WHEN 'archive' THEN 4 WHEN 'junkemail' THEN 5 ELSE 6 END,name,id;

-- Mail a search kept (older than the sync follows) is not counted.
-- name: OutlookUnreadCounts :many
SELECT folder_id, count(*)::int AS unread FROM email_outlook_message
WHERE mailbox_id= @mailbox_id AND NOT is_read AND NOT is_draft AND search_hit_at IS NULL GROUP BY folder_id;

-- The Inbox, where new mail comes, at every run (about every 20 seconds) and
-- ahead of every other folder; the others every two minutes once loaded.
-- name: OutlookDueFolders :many
SELECT * FROM email_outlook_folder WHERE mailbox_id= @mailbox_id
  AND (checked_at IS NULL OR checked_at < now() - CASE WHEN complete AND kind <> 'inbox' THEN interval '2 minutes' ELSE interval '15 seconds' END)
-- Then one a Refresh asked for (the newest ask first), then unchecked
-- folders; among them Outlook's own.
ORDER BY kind = 'inbox' DESC,asked_at DESC NULLS LAST,checked_at NULLS FIRST,CASE kind WHEN 'drafts' THEN 1 WHEN 'sentitems' THEN 2 WHEN 'archive' THEN 3 WHEN 'deleteditems' THEN 4 WHEN 'junkemail' THEN 5 ELSE 6 END,id LIMIT 4;

-- Of the mail Outlook lists across the mailbox (its recent mail, in any
-- folder), what HyPlug has, and in which folder.
-- name: KnownOutlookMessages :many
SELECT m.remote_id, f.remote_id AS folder_remote_id FROM email_outlook_message m
JOIN email_outlook_folder f ON f.id = m.folder_id
WHERE m.mailbox_id = @mailbox_id AND m.remote_id = ANY(@remote_ids::text[]);

-- Folders holding mail HyPlug does not have yet (one an Outlook rule moves new
-- mail into): checked in this run, whatever their turn. A folder Outlook would
-- not hand over still waits.
-- name: OutlookFoldersWithNews :many
SELECT * FROM email_outlook_folder WHERE mailbox_id = @mailbox_id AND remote_id = ANY(@remote_ids::text[])
  AND (checked_at IS NULL OR checked_at <= now())
ORDER BY kind = 'inbox' DESC, id LIMIT 8;

-- name: OutlookFolder :one
SELECT * FROM email_outlook_folder WHERE id= @id AND mailbox_id= @mailbox_id;

-- name: SaveOutlookCursor :exec
UPDATE email_outlook_folder SET cursor_url=sqlc.narg(cursor_url),complete= @complete,checked_at=sqlc.narg(checked_at),asked_at=NULL
WHERE id= @id;

-- A folder Outlook would not hand over waits ten minutes, so the others are
-- synced meanwhile (it no longer counts as still syncing); with restart, its
-- saved link (what Outlook may have rejected) is dropped: it starts afresh.
-- name: DelayOutlookFolder :exec
UPDATE email_outlook_folder SET complete=true, checked_at=now() + interval '10 minutes', asked_at=NULL,
  cursor_url = CASE WHEN @restart::boolean THEN NULL ELSE cursor_url END
WHERE id= @id;

-- name: ClearOutlookFolder :exec
DELETE FROM email_outlook_message WHERE folder_id= @folder_id;

-- name: SaveOutlookMessage :exec
INSERT INTO email_outlook_message(mailbox_id,folder_id,remote_id,conversation,subject,sender,participants,received_at,changed_at,is_read,is_draft,has_attachments,web_url,sender_name,flagged)
VALUES (@mailbox_id,@folder_id,@remote_id,@conversation,@subject,@sender,@participants,@received_at,@changed_at,@is_read,@is_draft,@has_attachments,sqlc.narg(web_url),@sender_name,@flagged)
ON CONFLICT(mailbox_id,remote_id) DO UPDATE SET folder_id=excluded.folder_id,conversation=excluded.conversation,subject=excluded.subject,sender=excluded.sender,
participants=excluded.participants,received_at=excluded.received_at,changed_at=excluded.changed_at,
is_read=excluded.is_read,is_draft=excluded.is_draft,has_attachments=excluded.has_attachments,web_url=excluded.web_url,
sender_name=excluded.sender_name,flagged=excluded.flagged,search_hit_at=NULL
WHERE email_outlook_message.changed_at<=excluded.changed_at;

-- Mail a search found that HyPlug's copy has only from searches (or not at
-- all), kept as a sync keeps it (SaveOutlookMessage) and marked as found
-- now. Mail the sync keeps is left to the sync (the caller leaves it out:
-- SyncedOutlookMessages), so a search never waits on a sync's rows.
-- name: KeepOutlookSearchHit :exec
INSERT INTO email_outlook_message(mailbox_id,folder_id,remote_id,conversation,subject,sender,participants,received_at,changed_at,is_read,is_draft,has_attachments,web_url,sender_name,flagged,search_hit_at)
VALUES (@mailbox_id,@folder_id,@remote_id,@conversation,@subject,@sender,@participants,@received_at,@changed_at,@is_read,@is_draft,@has_attachments,sqlc.narg(web_url),@sender_name,@flagged,now())
ON CONFLICT(mailbox_id,remote_id) DO UPDATE SET folder_id=excluded.folder_id,conversation=excluded.conversation,subject=excluded.subject,sender=excluded.sender,
participants=excluded.participants,received_at=excluded.received_at,changed_at=excluded.changed_at,
is_read=excluded.is_read,is_draft=excluded.is_draft,has_attachments=excluded.has_attachments,web_url=excluded.web_url,
sender_name=excluded.sender_name,flagged=excluded.flagged,search_hit_at=now()
WHERE email_outlook_message.search_hit_at IS NOT NULL AND email_outlook_message.changed_at<=excluded.changed_at;

-- Of the mail a search found, what the sync keeps (not marked as a search's).
-- name: SyncedOutlookMessages :many
SELECT remote_id FROM email_outlook_message
WHERE mailbox_id = @mailbox_id AND remote_id = ANY(@remote_ids::text[]) AND search_hit_at IS NULL;

-- Mail kept only from searches, a week after a search last found it.
-- name: ForgetOutlookSearchHits :exec
DELETE FROM email_outlook_message WHERE mailbox_id = @mailbox_id AND search_hit_at < now() - interval '7 days';

-- name: RemoveOutlookMessage :exec
DELETE FROM email_outlook_message WHERE folder_id= @folder_id AND remote_id= @remote_id;

-- name: OutlookMessage :one
SELECT * FROM email_outlook_message WHERE id= @id AND mailbox_id= @mailbox_id;

-- name: ListOutlookMessages :many
SELECT m.* FROM email_outlook_message m
LEFT JOIN email_outlook_link l ON l.mailbox_id=m.mailbox_id AND l.conversation=m.conversation
WHERE m.mailbox_id= @mailbox_id
 AND (@folder::text='' OR m.folder_id= @folder)
 AND (@thread::text='' OR m.conversation= @thread)
 AND (@candidate::text='' OR l.candidate_id= @candidate)
 AND (@contact::text='' OR l.contact_id= @contact)
 -- Mail kept only from searches shows in searches, threads and profiles,
 -- never in a folder's list.
 AND (m.search_hit_at IS NULL OR @search::text<>'' OR @thread::text<>'' OR @candidate::text<>'' OR @contact::text<>'')
 -- Within a thread or a profile's mail, a search looks for part of the
 -- subject, the sender's name or any address (kept in lower case).
 AND (@search::text='' OR strpos(lower(m.subject),lower(@search))>0
   OR strpos(lower(m.sender_name),lower(@search))>0 OR EXISTS(SELECT 1 FROM unnest(m.participants) AS a(address) WHERE strpos(a.address,lower(@search))>0))
ORDER BY m.received_at DESC,m.id DESC LIMIT 51 OFFSET @skip::integer;

-- A search's mail: what Outlook found (hits: its ids, asked of Microsoft), and
-- the newest of HyPlug's copy with every word typed (patterns, of lower case)
-- in the subject, the sender's name or an address, at most as many rows as most.
-- How well each answers the search, and so its place in the list, is settled
-- in mail_search.go.
-- name: SearchOutlookMessages :many
SELECT m.* FROM email_outlook_message m
WHERE m.mailbox_id= @mailbox_id
 AND (@folder::text='' OR m.folder_id= @folder)
 AND (m.remote_id=ANY(@hits::text[]) OR (cardinality(@patterns::text[])>0
   AND lower(m.subject||' '||m.sender_name||' '||array_to_string(m.participants,' ')) LIKE ALL(@patterns::text[])))
ORDER BY (m.remote_id=ANY(@hits::text[])) DESC,m.received_at DESC,m.id DESC LIMIT @most::integer;

-- name: SetOutlookRead :exec
UPDATE email_outlook_message SET is_read= @is_read,changed_at=GREATEST(changed_at,@changed_at) WHERE id= @id;

-- name: SetOutlookFlag :exec
UPDATE email_outlook_message SET flagged= @flagged,changed_at=GREATEST(changed_at,@changed_at) WHERE id= @id;

-- name: MoveOutlookMessage :exec
UPDATE email_outlook_message SET folder_id= @folder_id,changed_at=GREATEST(changed_at,@changed_at) WHERE id= @id;

-- name: SaveOutlookLink :exec
INSERT INTO email_outlook_link(mailbox_id,conversation,candidate_id,contact_id)
VALUES (@mailbox_id,@conversation,sqlc.narg(candidate_id),sqlc.narg(contact_id))
ON CONFLICT(mailbox_id,conversation) DO UPDATE SET candidate_id=excluded.candidate_id,contact_id=excluded.contact_id;

-- name: RemoveOutlookLink :exec
DELETE FROM email_outlook_link WHERE mailbox_id= @mailbox_id AND conversation= @conversation;

-- name: OutlookLink :one
SELECT * FROM email_outlook_link WHERE mailbox_id= @mailbox_id AND conversation= @conversation;

-- name: OutlookThreadHasAddress :one
SELECT EXISTS(SELECT 1 FROM email_outlook_message WHERE mailbox_id= @mailbox_id AND conversation= @conversation AND @address::text=ANY(participants));


-- A refresh: every folder is due, the one on screen (first) marked as asked
-- for (OutlookDueFolders: right after the Inbox). A folder Outlook would not
-- hand over keeps its wait (DelayOutlookFolder), so clicks do not ask for it
-- again and again; the Inbox does not (its failure is the mailbox's:
-- refreshes are then 20 seconds apart).
-- name: NudgeOutlookFolders :exec
UPDATE email_outlook_folder SET checked_at = CASE WHEN checked_at > now() AND kind <> 'inbox' THEN checked_at END,
  asked_at = CASE WHEN id = sqlc.narg(first)::text THEN clock_timestamp() ELSE asked_at END
WHERE mailbox_id = @mailbox_id;

-- name: OutlookDraftFolder :one
SELECT * FROM email_outlook_folder WHERE mailbox_id = @mailbox_id AND kind='drafts';

-- name: OutlookByRemoteID :one
SELECT * FROM email_outlook_message WHERE mailbox_id = @mailbox_id AND remote_id = @remote_id;

-- name: OutlookScheduled :one
SELECT * FROM email_outlook_send WHERE id = @id;

-- name: OutlookActiveSend :one
SELECT * FROM email_outlook_send WHERE mailbox_id = @mailbox_id AND remote_id = @remote_id
 AND status IN ('scheduled','confirming','uncertain','needs_review');

-- name: OutlookSendForDraftIndex :one
SELECT * FROM email_outlook_send WHERE mailbox_id = @mailbox_id AND message_id = @message_id
 AND status IN ('scheduled','needs_review');

-- name: OutlookRecentSends :many
SELECT * FROM email_outlook_send WHERE user_id=app_current_user()
ORDER BY CASE status WHEN 'scheduled' THEN 0 WHEN 'confirming' THEN 1 WHEN 'needs_review' THEN 2 WHEN 'uncertain' THEN 3 ELSE 4 END,
 CASE WHEN status='scheduled' THEN send_at END ASC, updated_at DESC,id LIMIT 51 OFFSET @skip::integer;

-- name: CreateOutlookScheduled :one
INSERT INTO email_outlook_send(mailbox_id,message_id,remote_id,draft_version,candidate_id,subject,send_at)
VALUES (@mailbox_id,@message_id,@remote_id,@draft_version,sqlc.narg(candidate_id),@subject,@send_at)
RETURNING *;

-- name: RescheduleOutlookSend :one
UPDATE email_outlook_send SET send_at= @send_at, version=version+1,status='scheduled',
 message_id= @message_id,draft_version= @draft_version,subject= @subject,
 candidate_id=sqlc.narg(candidate_id),updated_at=now(),error=NULL,attempted_at=NULL
WHERE id= @id AND status IN ('scheduled','needs_review') AND version= @version RETURNING *;

-- name: ReviewOutlookScheduled :exec
UPDATE email_outlook_send SET draft_version= @draft_version,subject= @subject,updated_at=now()
WHERE id= @id AND status='scheduled' AND draft_version= @previous_draft_version;

-- name: CancelOutlookSend :one
UPDATE email_outlook_send SET status='cancelled',version=version+1,updated_at=now(),error=NULL
WHERE id= @id AND status IN ('scheduled','needs_review') AND version= @version RETURNING *;

-- name: CancelOutlookSendsForMailbox :exec
UPDATE email_outlook_send SET status='cancelled',version=version+1,updated_at=now(),error='The Outlook mailbox was disconnected or replaced.'
WHERE user_id=app_current_user() AND status='scheduled';

-- name: ClaimOutlookSend :execrows
UPDATE email_outlook_send SET status='confirming',attempted_at=now(),updated_at=now(),error=NULL
WHERE id= @id AND status='scheduled' AND version= @version;

-- name: FinishOutlookSend :execrows
UPDATE email_outlook_send SET status= @status,error=sqlc.narg(error),updated_at=now()
WHERE id= @id AND version= @version AND status= @previous_status;

-- name: ResolveOutlookSend :one
UPDATE email_outlook_send SET status= @status,error=sqlc.narg(error),version=version+1,updated_at=now()
WHERE id= @id AND version= @version AND status='uncertain'
RETURNING *;

-- name: TryLockOutlookSendMailbox :one
SELECT pg_try_advisory_lock(hashtextextended(@tenant_id::text || ':' || @user_id::text,0)) AS acquired;

-- Addresses to suggest in To, Cc, Bcc and an invite's attendees, as Outlook
-- does: the person's own Outlook mail when it is connected (who they wrote
-- to: to, cc of their own mail; who wrote to them: the sender; never a
-- Reply-To someone else set, nor mail in Junk or Deleted; from the latest
-- 5000 messages of the past year, read by the folders' index) and the emails
-- they sent from HyPlug in the past year (to, cc and bcc), most used first.
-- An address one of those emails bounced from is left out, as is their own.
-- name: AddressSuggestions :many
WITH recent AS (
  SELECT m.sender, m.sender_name, m.participants, m.received_at
  FROM email_outlook_folder f
  JOIN email_outlook_message m ON m.mailbox_id = f.mailbox_id AND m.folder_id = f.id AND m.received_at > now() - interval '1 year'
  WHERE f.mailbox_id = sqlc.narg(mailbox_id)::text AND f.kind NOT IN ('junkemail', 'deleteditems')
  ORDER BY m.received_at DESC
  LIMIT 5000
), sent AS (
  SELECT e.to_addresses || e.cc_addresses || e.bcc_addresses AS addresses, e.bounced_to, e.created_at
  FROM email e
  WHERE e.sent_by = app_current_user() AND e.created_at > now() - interval '1 year' AND e.status <> 'failed'
  ORDER BY e.created_at DESC
  LIMIT 2000
), bounced AS (
  SELECT DISTINCT lower(b) AS address FROM sent s CROSS JOIN LATERAL unnest(s.bounced_to) AS b
), people AS (
  SELECT a.address, CASE WHEN lower(m.sender) = a.address AND m.sender_name <> '' THEN m.sender_name END AS name, m.received_at AS at
  FROM recent m
  CROSS JOIN LATERAL unnest(CASE WHEN lower(m.sender) = lower(@own::text) THEN m.participants ELSE ARRAY[lower(m.sender)] END) AS a(address)
  UNION ALL
  SELECT lower(btrim(a.address)), NULL, s.created_at
  FROM sent s CROSS JOIN LATERAL unnest(s.addresses) AS a(address)
)
SELECT p.address::text AS address,
  coalesce((array_agg(p.name ORDER BY p.at DESC) FILTER (WHERE p.name IS NOT NULL))[1], '')::text AS name
FROM people p
WHERE p.address <> '' AND p.address <> lower(@own::text) AND p.address NOT IN (SELECT address FROM bounced)
GROUP BY p.address
HAVING @typed::text = '' OR strpos(p.address, lower(@typed::text)) > 0
  OR bool_or(strpos(lower(coalesce(p.name, '')), lower(@typed::text)) > 0)
ORDER BY count(*) DESC, max(p.at) DESC, p.address
LIMIT 8;

-- name: OutlookPreview :one
-- The PDF made of one attachment of a person's email or draft, if asked for.
SELECT * FROM email_outlook_preview
WHERE user_id = app_current_user() AND message_id = @message_id AND attachment = @attachment;

-- name: AddOutlookPreview :one
-- A PDF asked for the first time; none when it was asked for at the same moment elsewhere.
INSERT INTO email_outlook_preview(message_id, attachment, file_name, source_key)
VALUES (@message_id, @attachment, @file_name, @source_key)
ON CONFLICT (tenant_id, user_id, message_id, attachment) DO NOTHING
RETURNING *;

-- name: ForgetStaleOutlookPreview :one
-- A PDF to make again: still not made long after it was asked for (its job lost: the caller
-- checks none waits), failed a while ago (perhaps for a passing reason), or ready but its
-- file gone. Ages on the database's clock.
DELETE FROM email_outlook_preview
WHERE user_id = app_current_user() AND id = @id AND (
  (status = 'queued' AND created_at < now() - interval '30 minutes')
  OR (status = 'failed' AND created_at < now() - interval '10 minutes')
  OR (status = 'ready' AND @file_missing::boolean))
RETURNING *;

-- name: OutlookPreviewPdfKey :one
-- A preview's live PDF (a late result keeps it).
SELECT pdf_key FROM email_outlook_preview WHERE id = @id;

-- name: SaveOutlookPreview :one
-- The AI worker's PDF (or why there is none), for one still waited for; returns the
-- attachment's copy it was made from, which is no longer needed.
WITH waited AS (
  SELECT w.id AS waited_id, w.source_key AS waited_key FROM email_outlook_preview w
  WHERE w.id = @id AND w.status = 'queued' FOR UPDATE
)
UPDATE email_outlook_preview p
SET status = @status, pdf_key = sqlc.narg(pdf_key), error = sqlc.narg(error), source_key = NULL
FROM waited WHERE p.id = waited.waited_id
RETURNING waited.waited_key;

-- name: ExpireOutlookPreviews :many
-- The company's PDFs kept a day (the expiry job, as the system; on the database's clock,
-- as the job's own time is): at most 500 at a time.
DELETE FROM email_outlook_preview
WHERE id IN (SELECT o.id FROM email_outlook_preview o WHERE o.created_at < now() - interval '24 hours' ORDER BY o.created_at LIMIT 500)
RETURNING *;

-- name: LockOutlookPreviewMessage :one
-- The email or draft a PDF is asked for, held until the PDF's row is added: dropping
-- the mailbox's index (Outlook sync turned off) waits for it, then forgets it too.
SELECT id FROM email_outlook_message WHERE id = @id AND user_id = app_current_user() FOR KEY SHARE;

-- name: ForgetOutlookPreviews :many
-- The mailbox's index dropped (Outlook sync turned off, another mailbox connected): all its PDFs go.
DELETE FROM email_outlook_preview WHERE user_id = app_current_user() RETURNING *;

-- The email's Message-ID on the copy in this mailbox, kept when it is read (1.182.1: reactions).
-- name: SetOutlookMessageKey :exec
UPDATE email_outlook_message SET message_key = @message_key WHERE id = @id AND message_key IS DISTINCT FROM @message_key;

-- Whether the caller got an email with this Message-ID (a copy they read in HyPlug).
-- name: HasOutlookMessageKey :one
SELECT EXISTS (SELECT 1 FROM email_outlook_message WHERE user_id = app_current_user() AND message_key = @message_key)::boolean AS has;
