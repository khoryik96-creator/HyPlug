package emails

// Searching the mail as Outlook does. HyPlug keeps no message's text and only
// the addresses of who it went to, so its own copy cannot find a word in an
// email, nor the name of someone written to. A search is asked of Microsoft
// itself ($search: the text, the subject, the names and addresses of who sent
// it and who it went to, attachments' names), in every folder or in the one
// chosen, in several ways side by side (mail_search.go): Microsoft lists only
// by date, and the best answers may be far down. What it finds that HyPlug
// does not have yet (older than its copy) is added to the copy as a sync adds
// it, without its text, so it opens like any other. When Microsoft does not
// answer, HyPlug's copy alone is searched and the page says so. The words
// searched are never logged nor audited.

import (
	"cmp"
	"context"
	"errors"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const (
	// outlookSearchMost is how many of Outlook's hits a search takes at most
	// for each way it is asked (five of Outlook's pages): enough for five
	// pages of the list.
	outlookSearchMost = 250
	// outlookSearchPage is how many hits Outlook gives a page.
	outlookSearchPage = 50
	// outlookSearchCopy is how many emails of HyPlug's own copy a search takes
	// at most, the newest that have its words.
	outlookSearchCopy = 1000
	// outlookSearchWait is the longest the list waits for Outlook's answer.
	outlookSearchWait = 15 * time.Second
)

const (
	// outlookSearchFallback is the list's note when Outlook could not be asked.
	outlookSearchFallback = "Searched HyPlug's copy only: Outlook did not answer."
	// outlookSearchPartly is its note when Outlook gave its best answers, not
	// the emails that have the words anywhere.
	outlookSearchPartly = "Outlook did not answer in full: some emails may be missing."
)

// outlookWay is one way a search is asked of Outlook, on its way through the
// pages of the answer.
type outlookWay struct {
	outlookAsk
	next  string                 // the page to read next; "" when there is none
	read  map[string]bool        // the pages read
	page  []outlookRemoteMessage // the page just read
	found []string               // the emails it found that HyPlug can show
	more  bool                   // it found more than a page
	err   error                  // why its first page could not be had
}

// askOutlook asks Outlook for a search in every one of its ways (asks) side by
// side, in the folder whose Outlook id is folder (every folder when empty).
// Every email found goes to take, with how well it answers as far as the way
// says; take is whether HyPlug can show it (it may fill in what Outlook left
// out). A way is read on while it and the better ones before it found fewer
// than need, and never past outlookSearchMost. A page after the first that
// cannot be had ends its way with what it found.
func (s *Service) askOutlook(ctx context.Context, token, folder string, asks []outlookAsk, need int, take func(*outlookRemoteMessage, mailFit) bool) []*outlookWay {
	path := s.outlookRoot() + "/messages"
	if folder != "" {
		path = s.outlookRoot() + "/mailFolders/" + url.PathEscape(folder) + "/messages"
	}
	ways := make([]*outlookWay, len(asks))
	for i, ask := range asks {
		query := url.Values{"$search": {ask.query}, "$select": {outlookRowFields}, "$top": {strconv.Itoa(outlookSearchPage)}}
		ways[i] = &outlookWay{outlookAsk: ask, read: map[string]bool{},
			next: path + "?" + strings.ReplaceAll(query.Encode(), "+", "%20")} // a space as %20: a plus is a plus to Microsoft
	}
	for {
		var reading []*outlookWay
		found := map[string]bool{}
		for _, way := range ways {
			for _, id := range way.found {
				found[id] = true
			}
			if way.next != "" && len(found) < need && len(way.read) < outlookSearchMost/outlookSearchPage {
				reading = append(reading, way)
			}
		}
		if len(reading) == 0 {
			return ways
		}
		var all sync.WaitGroup
		for _, way := range reading {
			all.Go(func() { s.readOutlookWay(ctx, token, path, way) })
		}
		all.Wait()
		for _, way := range reading {
			for i := range way.page {
				hit := &way.page[i]
				if hit.ID != "" && len(hit.ID) <= 1024 && take(hit, way.fit) {
					way.found = append(way.found, hit.ID)
				}
			}
			way.page = nil
		}
	}
}

// readOutlookWay reads the next page of a way.
func (s *Service) readOutlookWay(ctx context.Context, token, path string, way *outlookWay) {
	target := way.next
	way.next = ""
	if len(target) > 16384 || !outlookContinuation(path, target) || way.read[target] {
		return // a link to elsewhere, or the same page again: what was found so far
	}
	first := len(way.read) == 0
	way.read[target] = true
	var page outlookPage[outlookRemoteMessage]
	err := s.outlookRequest(ctx, token, http.MethodGet, target, nil, &page)
	if err == nil && page.Value == nil {
		err = unreadable("it listed no messages")
	}
	if err != nil {
		if first {
			way.err = err
		}
		return
	}
	way.page, way.next = *page.Value, page.Next
	if first {
		way.more = page.Next != ""
	}
}

// outlookFound is what Outlook found for a search.
type outlookFound struct {
	fits map[string]mailFit // the emails' Outlook ids, and how well each answers
	// byDate: there are more best answers than Outlook gives at once, so they
	// are listed by date alone. Were those with the words together put first,
	// each page of the list would find more of them, and move the others.
	byDate bool
	note   string // the list's note, when Outlook did not answer in full
}

// searchOutlook asks Outlook for the mail that answers search, in the folder
// with HyPlug's id folderID or every folder, at least need of it when there is
// as much, and keeps in HyPlug's copy what it finds there (as a sync keeps
// it). A mailbox not synced from Microsoft is not asked.
func (s *Service) searchOutlook(ctx context.Context, p authz.Principal, folderID string, search mailSearch, need int) outlookFound {
	asks := search.asks()
	if len(asks) == 0 {
		return outlookFound{}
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
		return outlookFound{}
	}
	if err != nil {
		logx.From(ctx).Warn("outlook mail: search not asked of Outlook; HyPlug's copy searched", "reason", "the mailbox could not be accessed")
		return outlookFound{note: outlookSearchFallback}
	}
	work, cancel := context.WithTimeout(ctx, outlookSearchWait)
	defer cancel()
	out := outlookFound{fits: map[string]mailFit{}}
	rows := map[string]store.SaveOutlookMessageParams{}
	take := func(hit *outlookRemoteMessage, fit mailFit) bool {
		// Only mail in a folder HyPlug syncs, with a date to show it by.
		if hit.ParentFolderID == "" {
			hit.ParentFolderID = remoteFolder // in the folder searched (none when every folder was: left out)
		}
		folder, ok := local[hit.ParentFolderID]
		if !ok {
			return false
		}
		row, ok := outlookRow(box.ID, folder, *hit)
		if !ok {
			return false
		}
		fit = fit.better(search.fit(hit.Subject, outlookNames(*hit), row.Participants))
		if fit == 0 && !search.asTyped {
			return false
		}
		rows[hit.ID], out.fits[hit.ID] = row, fit.better(out.fits[hit.ID])
		return true
	}
	ways := s.askOutlook(work, token, remoteFolder, asks, need, take)
	if ctx.Err() != nil {
		return outlookFound{} // another search was typed meanwhile: nobody waits for this one
	}
	unanswered := 0
	for _, way := range ways {
		if way.err == nil {
			out.byDate = out.byDate || way.more && way.fit <= fitWords
			continue
		}
		unanswered++
		var graph *outlookGraphError
		if !errors.As(way.err, &graph) {
			graph = &outlookGraphError{}
		}
		logx.From(ctx).Warn("outlook mail: search in Outlook failed",
			"asked_for", way.kind, "status", graph.status, "reason", outlookReason(graph), "held_here", graph.paused)
	}
	switch {
	case unanswered == len(ways):
		return outlookFound{note: outlookSearchFallback}
	case ways[len(ways)-1].err != nil: // the words anywhere
		out.note = outlookSearchPartly
	}
	// In one order, so two searches that found the same emails do not hold each other up.
	kept, err := s.keepOutlookHits(ctx, p, box.ID, slices.SortedFunc(maps.Values(rows),
		func(a, b store.SaveOutlookMessageParams) int { return cmp.Compare(a.RemoteID, b.RemoteID) }))
	if err != nil {
		// What HyPlug had already still shows; the rest shows next time.
		logx.From(ctx).Warn("outlook mail: search hits not kept", "hits", len(rows), "error", err)
	}
	logx.From(ctx).Debug("outlook mail: searched in Outlook", "hits", len(rows), "kept", kept)
	return out
}

// outlookNames are the names of who a message is from and to.
func outlookNames(item outlookRemoteMessage) []string {
	names := []string{item.senderName()}
	for _, list := range [][]outlookRecipient{item.ToRecipients, item.CcRecipients, item.ReplyTo} {
		for _, recipient := range list {
			names = append(names, recipient.EmailAddress.Name)
		}
	}
	return names
}

// foundMail is an email a search found, and how well it answers.
type foundMail struct {
	store.EmailOutlookMessage
	fit mailFit
}

// searchedMail is a search's mail in HyPlug's copy: what Outlook found and
// what the copy itself has, the best answers first, the newest first among
// equals.
func searchedMail(ctx context.Context, q *store.Queries, mailbox, folder string, search mailSearch, outlook outlookFound) ([]foundMail, error) {
	hits := slices.AppendSeq([]string{}, maps.Keys(outlook.fits))
	rows, err := q.SearchOutlookMessages(ctx, store.SearchOutlookMessagesParams{MailboxID: mailbox, Folder: folder,
		Hits: hits, Patterns: search.copyPatterns(), Most: int32(len(hits) + outlookSearchCopy)}) //nolint:gosec // a search takes a thousand or so
	if err != nil {
		return nil, err
	}
	found := make([]foundMail, 0, len(rows))
	for _, row := range rows {
		fit, hit := outlook.fits[row.RemoteID]
		if !hit && !search.asTyped {
			if fit = search.fit(row.Subject, []string{row.SenderName}, row.Participants); fit == 0 {
				if search.quoted {
					continue // it has the words, not together as asked
				}
				fit = fitApart // parts of words
			}
		}
		if outlook.byDate && fit == fitExact {
			fit = fitWords
		}
		found = append(found, foundMail{EmailOutlookMessage: row, fit: fit})
	}
	slices.SortFunc(found, func(a, b foundMail) int {
		return cmp.Or(cmp.Compare(a.fit, b.fit), b.ReceivedAt.Compare(a.ReceivedAt), cmp.Compare(b.ID, a.ID))
	})
	return found, nil
}

// searchKeepWait is the longest keeping a search's hits waits for a row
// another transaction holds: less than PostgreSQL's deadlock check (a
// second), so a search gives way before a sync would be stopped for it.
const searchKeepWait = "500ms"

// keepOutlookHits keeps a search's hits in HyPlug's copy of the mailbox, as a
// sync keeps them (never their text), marked as a search's; it is how many
// were. Mail the sync keeps is left to it, so a search does not touch (nor
// wait on) the rows a sync is saving; a newer copy is left as it is.
func (s *Service) keepOutlookHits(ctx context.Context, p authz.Principal, mailbox string, rows []store.SaveOutlookMessageParams) (int, error) {
	if len(rows) == 0 {
		return 0, nil
	}
	kept := 0
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT set_config('lock_timeout', $1, true)", searchKeepWait); err != nil {
			return err
		}
		q := store.New(tx)
		ids := make([]string, len(rows))
		for i, row := range rows {
			ids[i] = row.RemoteID
		}
		synced, err := q.SyncedOutlookMessages(ctx, store.SyncedOutlookMessagesParams{MailboxID: mailbox, RemoteIds: ids})
		if err != nil {
			return err
		}
		leave := make(map[string]bool, len(synced))
		for _, id := range synced {
			leave[id] = true
		}
		for _, row := range rows {
			if leave[row.RemoteID] {
				continue
			}
			if err := q.KeepOutlookSearchHit(ctx, store.KeepOutlookSearchHitParams(row)); err != nil {
				return err
			}
			kept++
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return kept, nil
}
