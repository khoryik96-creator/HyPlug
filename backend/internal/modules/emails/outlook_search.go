package emails

// Searching the mail as Outlook does. HyPlug keeps no message's text and only
// the addresses of who it went to, so its own copy cannot find a word in an
// email, nor the name of someone written to. A search is asked of Microsoft
// itself ($search: the text, the subject, the names and addresses of who sent
// it and who it went to, attachments' names), in every folder or in the one
// chosen. What it finds that HyPlug does not have yet (older than its copy)
// is added to the copy as a sync adds it, without its text, so it opens like
// any other. When Microsoft does not answer, HyPlug's copy alone is searched
// and the page says so. The words searched are never logged nor audited.

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const (
	// outlookSearchMost is how many of Outlook's hits a search takes at most
	// (five of its pages): enough for five pages of the list.
	outlookSearchMost = 250
	// outlookSearchPage is how many hits Outlook gives a page.
	outlookSearchPage = 50
	// outlookSearchLength is the longest search asked of Outlook, in letters.
	outlookSearchLength = 254
	// outlookSearchWait is the longest the list waits for Outlook's answer.
	outlookSearchWait = 15 * time.Second
)

// outlookSearchFallback is the list's note when Outlook could not be asked.
const outlookSearchFallback = "Searched HyPlug's copy only: Outlook did not answer."

// outlookSearchQuery is a search as Microsoft's $search takes it: in double
// quotes, with quotes inside escaped and backslashes (which would escape the
// closing quote) and control characters left out.
func outlookSearchQuery(term string) string {
	var b strings.Builder
	n := 0
	for _, r := range strings.TrimSpace(term) {
		if n == outlookSearchLength {
			break
		}
		n++
		switch {
		case r == '\\' || unicode.IsControl(r):
			r = ' '
		case r == '"':
			b.WriteRune('\\')
		}
		b.WriteRune(r)
	}
	return `"` + strings.TrimSpace(b.String()) + `"`
}

// outlookSearchHits are the messages Outlook finds for term, in the folder
// whose Outlook id is folder (every folder when empty): at least need of them
// when it has as many, and never more than outlookSearchMost. A page after
// the first that cannot be had ends the search with what was found.
func (s *Service) outlookSearchHits(ctx context.Context, token, folder, term string, need int) ([]outlookRemoteMessage, error) {
	path := s.outlookRoot() + "/messages"
	if folder != "" {
		path = s.outlookRoot() + "/mailFolders/" + url.PathEscape(folder) + "/messages"
	}
	query := url.Values{"$search": {outlookSearchQuery(term)}, "$select": {outlookRowFields}, "$top": {strconv.Itoa(outlookSearchPage)}}
	next := path + "?" + strings.ReplaceAll(query.Encode(), "+", "%20") // a space as %20: a plus is a plus to Microsoft
	need = min(need, outlookSearchMost)
	var hits []outlookRemoteMessage
	seen := map[string]bool{}
	for pages := 0; next != "" && len(hits) < need && pages < outlookSearchMost/outlookSearchPage; pages++ {
		if len(next) > 16384 || !outlookContinuation(path, next) || seen[next] {
			break // a link to elsewhere, or the same page again: what was found so far
		}
		seen[next] = true
		var page outlookPage[outlookRemoteMessage]
		err := s.outlookRequest(ctx, token, http.MethodGet, next, nil, &page)
		if err == nil && page.Value == nil {
			err = unreadable("it listed no messages")
		}
		if err != nil {
			if pages == 0 {
				return nil, err
			}
			break
		}
		for _, item := range *page.Value {
			if item.ID != "" && len(item.ID) <= 1024 && len(hits) < outlookSearchMost {
				hits = append(hits, item)
			}
		}
		next = page.Next
	}
	return hits, nil
}

// searchOutlook asks Outlook for the mail matching term, in the folder with
// HyPlug's id folderID or every folder, and keeps in HyPlug's copy what it
// finds there (as a sync keeps it). It is the Outlook ids of the hits, and
// whether Outlook could not be asked (the list then says so). A mailbox not
// synced from Microsoft is not asked.
func (s *Service) searchOutlook(ctx context.Context, p authz.Principal, folderID, term string, need int) ([]string, bool) {
	if strings.Trim(outlookSearchQuery(term), `" `) == "" {
		return nil, false
	}
	var box store.EmailMailbox
	var token, remoteFolder string
	local := map[string]string{} // Outlook's folder id -> HyPlug's
	asked := false
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		var err error
		if box, err = q.MailboxForDelivery(ctx, p.UserID); database.IsNoRows(err) || (err == nil && box.Provider != ProviderMicrosoft) {
			return nil
		} else if err != nil {
			return err
		}
		if _, err := q.OutlookSync(ctx, box.ID); database.IsNoRows(err) {
			return nil
		} else if err != nil {
			return err
		}
		folders, err := q.OutlookFolders(ctx, box.ID)
		if err != nil {
			return err
		}
		for _, f := range folders {
			local[f.RemoteID] = f.ID
			if f.ID == folderID {
				remoteFolder = f.RemoteID
			}
		}
		if folderID != "" && remoteFolder == "" {
			return nil // a folder not this mailbox's: nothing to find
		}
		asked = true
		token, err = s.mailboxAccess(ctx, box)
		return err
	})
	if !asked {
		if err != nil {
			logx.From(ctx).Warn("outlook mail: search not asked of Outlook", "reason", "the mailbox could not be read")
		}
		return nil, false
	}
	if err != nil {
		logx.From(ctx).Warn("outlook mail: search not asked of Outlook; HyPlug's copy searched", "reason", "the mailbox could not be accessed")
		return nil, true
	}
	work, cancel := context.WithTimeout(ctx, outlookSearchWait)
	defer cancel()
	hits, err := s.outlookSearchHits(work, token, remoteFolder, term, need)
	if err != nil {
		var graph *outlookGraphError
		if !errors.As(err, &graph) {
			graph = &outlookGraphError{}
		}
		logx.From(ctx).Warn("outlook mail: search in Outlook failed; HyPlug's copy searched",
			"status", graph.status, "reason", outlookReason(graph), "held_here", graph.paused)
		return nil, true
	}
	ids := make([]string, 0, len(hits))
	rows := make([]store.SaveOutlookMessageParams, 0, len(hits))
	for _, hit := range hits {
		folder, ok := local[hit.ParentFolderID]
		if !ok {
			continue // a folder HyPlug does not sync
		}
		if row, ok := outlookRow(box.ID, folder, hit); ok {
			ids = append(ids, hit.ID)
			rows = append(rows, row)
		}
	}
	if err := s.keepOutlookHits(ctx, p, rows); err != nil {
		// What HyPlug had already still shows; the rest shows next time.
		logx.From(ctx).Warn("outlook mail: search hits not kept", "hits", len(rows), "error", err)
	}
	logx.From(ctx).Debug("outlook mail: searched in Outlook", "hits", len(hits), "kept", len(rows))
	return ids, false
}

// keepOutlookHits keeps a search's hits in HyPlug's copy of the mailbox, as a
// sync keeps them (never their text); a newer copy is left as it is. A sync
// holding one of them (it fetches for up to 45 s) is not waited for: kept
// next time.
func (s *Service) keepOutlookHits(ctx context.Context, p authz.Principal, rows []store.SaveOutlookMessageParams) error {
	if len(rows) == 0 {
		return nil
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('lock_timeout', $1, true)", messageKeyWait); err != nil {
			return err
		}
		q := store.New(tx)
		for _, row := range rows {
			if err := q.SaveOutlookMessage(ctx, row); err != nil {
				return err
			}
		}
		return nil
	})
}
