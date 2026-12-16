package emails

import (
	"context"
	"errors"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

func enqueueOutlook(ctx context.Context, tx pgx.Tx, payload api.OutlookMailSyncJob, tenant string, at time.Time) error {
	_, err := jobqueue.EnqueueAt(ctx, tx, tenant, api.JobKindEmailOutlookSync, payload, at)
	return err
}

// outlookSyncDied queues a mailbox's next sync, a minute on, when a run ended
// without running (cancelled after a restore, or stopped for good): each
// run queues the next, so its sync would stop for good. The mailbox's
// generation did not move, so that run is the chain's; a sync turned off
// since finds no state and does nothing.
func outlookSyncDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.OutlookMailSyncJob
	if err := job.Decode(&payload); err != nil || payload.MailboxId == "" {
		return nil //nolint:nilerr // an unreadable job names no mailbox
	}
	_, err := jobqueue.ContinueChain(ctx, tx, job, "mailboxId", payload.MailboxId, time.Now().Add(time.Minute))
	return err
}

func (s *Service) syncOutlook(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.OutlookMailSyncJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	p, active, err := s.deps.Users.PrincipalFor(ctx, tx, payload.UserId)
	if err != nil || !active || !p.Can(api.PermissionEmailsSend) {
		return err
	}

	// Keep the mailbox checkpoint independent of queue acknowledgement. A
	// generation prevents a stale job from polling again after it has advanced.
	conn, err := pgx.ConnectConfig(ctx, s.pool.Config().ConnConfig.Copy())
	if err != nil {
		return err
	}
	defer func() { _ = conn.Close(context.Background()) }()
	return database.InTx(ctx, conn, p, func(t pgx.Tx) error {
		q := store.New(t)
		if err := q.LockMailboxUser(ctx); err != nil {
			return err
		}
		box, err := q.MailboxForDelivery(ctx, p.UserID)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if box.Provider != ProviderMicrosoft || box.ID != payload.MailboxId {
			return nil
		}
		state, err := q.OutlookSync(ctx, box.ID)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if state.Generation != payload.Generation {
			return nil
		}
		work, cancel := context.WithTimeout(ctx, 45*time.Second)
		defer cancel()
		token, accessErr := s.mailboxAccess(work, box)
		changed := false
		var graph *outlookGraphError
		next := time.Now().Add(time.Minute)
		checked := false
		var failure *string
		var retryAt *time.Time // until when Microsoft asked HyPlug to wait
		if accessErr != nil {
			message := "Could not access this mailbox. Check the Microsoft connection."
			failure = &message
			next = time.Now().Add(5 * time.Minute)
		} else {
			changed, err = s.pullOutlook(work, q, state, token)
			if err == nil {
				// Checked, even with no folder due (none listed yet): a refresh asked is answered.
				checked = true
				if changed {
					next = time.Now().Add(20 * time.Second)
				}
			} else if errors.As(err, &graph) {
				logx.From(ctx).Warn("outlook mail: sync failed", "mailbox_id", box.ID, "status", graph.status, "reason", outlookReason(graph), "held_here", graph.paused)
				next = time.Now().Add(2 * time.Minute)
				if graph.retry.After(next) {
					next = graph.retry // never sooner than Microsoft asked
				}
				if time.Until(graph.retry) > 0 {
					retryAt = &graph.retry // nor a Refresh clicked meanwhile
				}
				message := outlookSyncFailure(graph, time.Until(next))
				failure = &message
			} else if err != nil {
				return err
			}
		}
		generation := randomMailboxToken()
		if err := q.MarkOutlookSync(ctx, store.MarkOutlookSyncParams{MailboxID: box.ID, Generation: generation, Checked: checked, SyncError: failure, RetryAt: retryAt}); err != nil {
			return err
		}
		payload.Generation = generation
		return enqueueOutlook(ctx, t, payload, p.TenantID, next)
	})
}

func (s *Service) pullOutlook(ctx context.Context, q *store.Queries, state store.EmailOutlookSync, token string) (bool, error) {
	if state.FoldersAt == nil || time.Since(*state.FoldersAt) > 30*time.Minute {
		folders, kinds, err := s.outlookFolders(ctx, token)
		if err != nil {
			return false, err
		}
		remoteIDs := make([]string, 0, len(folders))
		for id, f := range folders {
			remoteIDs = append(remoteIDs, id)
			if err := q.SaveOutlookFolder(ctx, store.SaveOutlookFolderParams{MailboxID: state.MailboxID, RemoteID: id, Name: truncate(f.DisplayName, 200), Kind: kinds[id], ParentID: orNil(f.ParentFolderID)}); err != nil {
				return false, err
			}
		}
		if err := q.RemoveMissingOutlookFolders(ctx, store.RemoveMissingOutlookFoldersParams{MailboxID: state.MailboxID, RemoteIds: remoteIDs}); err != nil {
			return false, err
		}
		if err := q.MarkOutlookFolders(ctx, state.MailboxID); err != nil {
			return false, err
		}
	}
	// Mail kept only from searches, not found again for a week, is let go.
	if err := q.ForgetOutlookSearchHits(ctx, state.MailboxID); err != nil {
		return false, err
	}
	news, err := s.outlookFoldersWithNews(ctx, q, state.MailboxID, token)
	if err != nil {
		return false, err
	}
	due, err := q.OutlookDueFolders(ctx, state.MailboxID)
	if err != nil {
		return false, err
	}
	due = withNews(due, news)
	// Collect pages before making changes so one provider failure cannot mark
	// a partially handled page as seen. A folder Outlook will not hand over
	// (a special or shared folder) waits, and the others go on: it never
	// blocks the Inbox. The mailbox warns only when the Inbox itself fails.
	var inboxFailed error
	for _, folder := range due {
		err := s.pullOutlookFolder(ctx, q, token, folder)
		var graph *outlookGraphError
		if errors.As(err, &graph) && outlookFolderOnly(graph) {
			// What Outlook rejects as asked (not a passing fault on its side),
			// or a link not to follow, may be the folder's saved link: it
			// starts afresh next time. One message it cannot read does not.
			restart := graph.badLink || (graph.status >= 400 && graph.status < 500)
			logx.From(ctx).Warn("outlook mail: a folder could not sync; trying it again later",
				"folder_id", folder.ID, "folder_kind", folder.Kind, "status", graph.status, "reason", outlookReason(graph), "restart", restart)
			if err := q.DelayOutlookFolder(ctx, store.DelayOutlookFolderParams{ID: folder.ID, Restart: restart}); err != nil {
				return false, err
			}
			if folder.Kind == "inbox" {
				inboxFailed = graph
			}
			continue
		}
		if err != nil {
			return false, err
		}
	}
	if inboxFailed != nil {
		return false, inboxFailed
	}
	return len(due) > 0, nil
}

// outlookSyncFailure is why a sync run failed, in words for the mailbox;
// wait is the time until the next run. Outlook busy (it asked HyPlug to slow
// down, or was busy) passes by itself: said as what happens next.
func outlookSyncFailure(err *outlookGraphError, wait time.Duration) string {
	switch err.status {
	case http.StatusUnauthorized, http.StatusForbidden:
		return "Outlook denied mailbox access. Reconnect in Email connection."
	case http.StatusTooManyRequests:
		return "Outlook asked HyPlug to slow down; HyPlug will carry on in " + inMinutes(wait) + "."
	case http.StatusServiceUnavailable:
		return "Outlook is busy right now; HyPlug will carry on in " + inMinutes(wait) + "."
	}
	return "Outlook could not sync (" + outlookReason(err) + "). HyPlug will retry."
}

// inMinutes is a wait as people say it: "a minute", "2 minutes", "about 3 hours".
func inMinutes(wait time.Duration) string {
	minutes := max(1, int(math.Ceil(wait.Minutes())))
	switch {
	case minutes == 1:
		return "a minute"
	case minutes <= 90:
		return strconv.Itoa(minutes) + " minutes"
	}
	return "about " + strconv.Itoa(int(math.Round(float64(minutes)/60))) + " hours"
}

// outlookFolderOnly is whether a failure concerns that one folder, not the
// whole mailbox: not a refused sign-in, throttling or Microsoft out of reach.
func outlookFolderOnly(err *outlookGraphError) bool {
	switch err.status {
	case 0, http.StatusUnauthorized, http.StatusForbidden, http.StatusTooManyRequests:
		return false
	}
	return true
}

// outlookRowFields are the fields asked of Outlook for what HyPlug keeps of a
// message (outlookRow).
const outlookRowFields = "id,parentFolderId,conversationId,subject,from,sender,toRecipients,ccRecipients,replyTo,receivedDateTime,createdDateTime,lastModifiedDateTime,isRead,isDraft,hasAttachments,webLink,flag"

func (s *Service) pullOutlookFolder(ctx context.Context, q *store.Queries, token string, folder store.EmailOutlookFolder) error {
	path := s.outlookRoot() + "/mailFolders/" + url.PathEscape(folder.RemoteID) + "/messages/delta"
	target := path
	if folder.CursorUrl != nil {
		target = *folder.CursorUrl
		if !outlookContinuation(path, target) {
			return &outlookGraphError{status: 502, badLink: true, why: "the saved link points elsewhere"}
		}
	} else {
		query := url.Values{"$select": {outlookRowFields}}
		if folder.Kind != "drafts" {
			query.Set("$filter", "receivedDateTime ge "+time.Now().UTC().AddDate(0, 0, -90).Format(time.RFC3339))
		}
		target += "?" + query.Encode()
	}
	var page outlookPage[outlookRemoteMessage]
	err := s.outlookRequest(ctx, token, http.MethodGet, target, nil, &page)
	var graph *outlookGraphError
	if errors.As(err, &graph) && graph.status == 410 && folder.CursorUrl != nil {
		if err := q.ClearOutlookFolder(ctx, folder.ID); err != nil {
			return err
		}
		return q.SaveOutlookCursor(ctx, store.SaveOutlookCursorParams{ID: folder.ID})
	}
	if err != nil {
		return err
	}
	cursor, complete := page.Next, false
	if cursor == "" {
		cursor, complete = page.Delta, true
	}
	switch {
	case page.Value == nil:
		return unreadable("it listed no messages")
	case len(cursor) > 16384, !outlookContinuation(path, cursor):
		return &outlookGraphError{status: 502, badLink: true, why: "its link to the next page points elsewhere"}
	case !complete && cursor == target:
		return &outlookGraphError{status: 502, badLink: true, why: "its next page was the same page"}
	}
	skipped := 0 // messages Outlook listed without what is needed to show them: left out, not the whole folder
	for _, item := range *page.Value {
		if item.ID == "" || len(item.ID) > 1024 {
			skipped++
			continue
		}
		if len(item.Removed) > 0 && string(item.Removed) != "null" {
			if err := q.RemoveOutlookMessage(ctx, store.RemoveOutlookMessageParams{FolderID: folder.ID, RemoteID: item.ID}); err != nil {
				return err
			}
			continue
		}
		if item.ParentFolderID != "" && item.ParentFolderID != folder.RemoteID {
			continue
		}
		row, ok := outlookRow(folder.MailboxID, folder.ID, item)
		if !ok {
			skipped++
			continue
		}
		if err := q.SaveOutlookMessage(ctx, row); err != nil {
			return err
		}
	}
	if skipped > 0 {
		logx.From(ctx).Warn("outlook mail: messages without an id or a date were left out", "folder_id", folder.ID, "skipped", skipped)
	}
	now := time.Now()
	return q.SaveOutlookCursor(ctx, store.SaveOutlookCursorParams{ID: folder.ID, CursorUrl: &cursor, Complete: complete, CheckedAt: &now})
}

// outlookRow is what HyPlug keeps of a message in its copy of the mailbox
// (never its text): false when Outlook gave no date to show it by. A sync
// and a search keep the same.
func outlookRow(mailbox, folder string, item outlookRemoteMessage) (store.SaveOutlookMessageParams, bool) {
	if item.ReceivedDateTime.IsZero() {
		item.ReceivedDateTime = item.CreatedDateTime
	}
	if item.LastModifiedDateTime.IsZero() {
		item.LastModifiedDateTime = item.ReceivedDateTime
	}
	if item.ReceivedDateTime.IsZero() {
		return store.SaveOutlookMessageParams{}, false
	}
	conversation := item.ConversationID
	if conversation == "" || len(conversation) > 1024 {
		conversation = item.ID
	}
	return store.SaveOutlookMessageParams{MailboxID: mailbox, FolderID: folder, RemoteID: item.ID, Conversation: conversation, Subject: truncate(item.Subject, 300), Sender: truncate(item.sender(), 254), Participants: outlookParticipants(item), ReceivedAt: item.ReceivedDateTime, ChangedAt: item.LastModifiedDateTime, IsRead: item.IsRead, IsDraft: item.IsDraft, HasAttachments: item.HasAttachments, WebUrl: outlookWebLink(item.WebLink),
		SenderName: truncate(strings.TrimSpace(item.senderName()), 300), Flagged: item.Flag.FlagStatus == "flagged"}, true
}

func outlookParticipants(item outlookRemoteMessage) []string {
	values := []string{}
	seen := map[string]bool{}
	add := func(address string) {
		address = strings.ToLower(strings.TrimSpace(address))
		if address != "" && len(address) <= 254 && !seen[address] {
			seen[address] = true
			values = append(values, address)
		}
	}
	add(item.sender())
	for _, list := range [][]outlookRecipient{item.ToRecipients, item.CcRecipients, item.ReplyTo} {
		for _, recipient := range list {
			add(recipient.EmailAddress.Address)
		}
	}
	return values
}

func outlookWebLink(raw string) *string {
	target, err := url.Parse(raw)
	if err != nil || target.Scheme != "https" || target.User != nil {
		return nil
	}
	switch strings.ToLower(target.Host) {
	case "outlook.office.com", "outlook.office365.com", "outlook.live.com", "outlook.cloud.microsoft":
		return &raw
	}
	return nil
}
