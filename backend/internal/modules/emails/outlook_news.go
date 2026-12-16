package emails

// New mail outside the Inbox. Outlook's rules move mail into the owner's own
// folders as it arrives (JobStreet's emails into a folder under the Inbox).
// Those folders are checked in turn, every two minutes at best and a few a
// run, so their new mail came minutes after Outlook showed it. Each run now
// asks Outlook, in one request, for the mailbox's recent mail across every
// folder; a folder holding mail HyPlug does not have yet is checked in that
// same run.

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// outlookNewsWindow is how far back each run looks for mail in any folder.
const outlookNewsWindow = 10 * time.Minute

// outlookFoldersPerRun is how many folders one run checks at most, so it ends
// well inside its 45 seconds even when new mail is in many folders at once
// (a first connection); the others wait for the next run.
const outlookFoldersPerRun = 6

// outlookRecentMail is the mail that reached the mailbox since then, in any
// folder (the newest 50): message id → its folder.
func (s *Service) outlookRecentMail(ctx context.Context, token string, since time.Time) (map[string]string, error) {
	query := url.Values{
		"$select":  {"id,parentFolderId,receivedDateTime"},
		"$filter":  {"receivedDateTime ge " + since.UTC().Format(time.RFC3339)},
		"$orderby": {"receivedDateTime desc"},
		"$top":     {"50"},
	}
	var page outlookPage[outlookRemoteMessage]
	if err := s.outlookRequest(ctx, token, http.MethodGet, s.outlookRoot()+"/messages?"+query.Encode(), nil, &page); err != nil {
		return nil, err
	}
	if page.Value == nil {
		return nil, unreadable("it listed no messages")
	}
	out := map[string]string{}
	for _, item := range *page.Value {
		if item.ID != "" && len(item.ID) <= 1024 && item.ParentFolderID != "" && len(item.ParentFolderID) <= 1024 {
			out[item.ID] = item.ParentFolderID
		}
	}
	return out, nil
}

// outlookFoldersWithNews is the folders holding recent mail HyPlug does not
// have yet, or has in another folder. When Outlook will not list the recent
// mail, the folders keep their turns; when it refuses the mailbox (a refused
// sign-in, slowing HyPlug down, out of reach), the run stops there and waits
// as it asks.
func (s *Service) outlookFoldersWithNews(ctx context.Context, q *store.Queries, mailbox, token string) ([]store.EmailOutlookFolder, error) {
	recent, err := s.outlookRecentMail(ctx, token, time.Now().Add(-outlookNewsWindow))
	var graph *outlookGraphError
	if errors.As(err, &graph) && outlookFolderOnly(graph) {
		logx.From(ctx).Warn("outlook mail: recent mail could not be listed; folders keep their turns", "status", graph.status, "reason", outlookReason(graph))
		return nil, nil
	}
	if err != nil || len(recent) == 0 {
		return nil, err
	}
	ids := make([]string, 0, len(recent))
	for id := range recent {
		ids = append(ids, id)
	}
	known, err := q.KnownOutlookMessages(ctx, store.KnownOutlookMessagesParams{MailboxID: mailbox, RemoteIds: ids})
	if err != nil {
		return nil, err
	}
	have := make(map[string]string, len(known))
	for _, k := range known {
		have[k.RemoteID] = k.FolderRemoteID
	}
	var folders []string
	seen := map[string]bool{}
	for id, folder := range recent {
		if have[id] != folder && !seen[folder] {
			seen[folder] = true
			folders = append(folders, folder)
		}
	}
	if len(folders) == 0 {
		return nil, nil
	}
	return q.OutlookFoldersWithNews(ctx, store.OutlookFoldersWithNewsParams{MailboxID: mailbox, RemoteIds: folders})
}

// withNews is the folders a run checks: the Inbox first, then one a Refresh
// asked for (the folder on screen), then the folders with new mail, then the
// others whose turn it is, each once, and no more than outlookFoldersPerRun.
func withNews(due, news []store.EmailOutlookFolder) []store.EmailOutlookFolder {
	out := make([]store.EmailOutlookFolder, 0, outlookFoldersPerRun)
	seen := map[string]bool{}
	add := func(list []store.EmailOutlookFolder, take func(store.EmailOutlookFolder) bool) {
		for _, f := range list {
			if len(out) < outlookFoldersPerRun && take(f) && !seen[f.ID] {
				seen[f.ID] = true
				out = append(out, f)
			}
		}
	}
	inbox := func(f store.EmailOutlookFolder) bool { return f.Kind == "inbox" }
	asked := func(f store.EmailOutlookFolder) bool { return f.AskedAt != nil }
	other := func(f store.EmailOutlookFolder) bool { return f.Kind != "inbox" }
	add(due, inbox)
	add(news, inbox)
	add(due, asked)
	add(news, other)
	add(due, other)
	return out
}
