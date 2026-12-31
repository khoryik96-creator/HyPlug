package emails

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

func outlookDisconnected() error {
	return apperr.New(api.ErrorCodeOUTLOOKNOTCONNECTED, "Connect a Microsoft mailbox in Email connection and enable Outlook sync.")
}

// outlookRefreshGap is how soon after the last run, or the refresh asked
// before, a refresh is checked: at most one check every few seconds however
// often Refresh is clicked, far inside Microsoft's limits. After a failed
// check, outlookRefreshGapAfterError: a click does not keep asking a
// Microsoft that said no. While Microsoft asked HyPlug to wait, a click asks
// nothing (RequestOutlookSync).
const (
	outlookRefreshGap           = 5 * time.Second
	outlookRefreshGapAfterError = 20 * time.Second
)

// requestOutlook turns sync on, or asks for a refresh; folder is the folder on
// screen, checked right after the Inbox. A refresh is never dropped: asked
// while an earlier one is still to come, it joins it; otherwise it is checked
// now, or outlookRefreshGap after the last run or the one asked before.
func (s *Service) requestOutlook(ctx context.Context, p authz.Principal, disable bool, folder *string) error {
	var gone []string // PDFs of its attachments
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.LockMailboxUser(ctx); err != nil {
			return err
		}
		if disable {
			if err := q.CancelOutlookSendsForMailbox(ctx); err != nil {
				return err
			}
			var err error
			if gone, err = dropOutlookIndex(ctx, q); err != nil {
				return err
			}
			return audit.Record(ctx, tx, audit.Entry{Action: "outlook.sync_disabled", EntityType: "user", EntityID: p.UserID})
		}
		box, err := q.MailboxForDelivery(ctx, p.UserID)
		if database.IsNoRows(err) {
			return outlookDisconnected()
		}
		if err != nil {
			return err
		}
		if box.Provider != ProviderMicrosoft {
			return outlookDisconnected()
		}
		var at time.Time // when its check runs: now (zero), or a gap after the last run or ask (all by the database's clock)
		before, err := q.OutlookSync(ctx, box.ID)
		if err != nil && !database.IsNoRows(err) {
			return err
		}
		if err == nil {
			gap := outlookRefreshGap
			if before.SyncError != nil {
				gap = outlookRefreshGapAfterError
			}
			last := before.RequestedAt // the last ask, or the last run (checked or failed), whichever came later
			for _, t := range []*time.Time{before.LastSyncAt, before.RanAt} {
				if t != nil && t.After(last) {
					last = *t
				}
			}
			at = last.Add(gap) // passed already: now
		}
		state, err := q.RequestOutlookSync(ctx, store.RequestOutlookSyncParams{MailboxID: box.ID, Generation: randomMailboxToken()})
		nudge := store.NudgeOutlookFoldersParams{MailboxID: box.ID, First: folder}
		if database.IsNoRows(err) { // the check still to come (or Microsoft's wait) answers it, the folder on screen first
			return s.joinOutlookCheck(ctx, tx, q, p, before, nudge)
		}
		if err != nil {
			return err
		}
		if err := q.NudgeOutlookFolders(ctx, nudge); err != nil {
			return err
		}
		if err := enqueueOutlook(ctx, tx, api.OutlookMailSyncJob{MailboxId: box.ID, UserId: p.UserID, Generation: state.Generation}, p.TenantID, at); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "outlook.sync_requested", EntityType: "user", EntityID: p.UserID})
	})
	if err == nil {
		s.deleteFiles(ctx, gone)
	}
	return err
}

// joinOutlookCheck is a refresh asked while a check is still to come (or
// while Microsoft asked HyPlug to wait): that check answers it, the folder on
// screen first. Should no run be queued for it (the sync stopped after a
// restore, or its run died), one is, no sooner than Microsoft asked.
func (s *Service) joinOutlookCheck(ctx context.Context, tx pgx.Tx, q *store.Queries, p authz.Principal, state store.EmailOutlookSync, nudge store.NudgeOutlookFoldersParams) error {
	if err := q.NudgeOutlookFolders(ctx, nudge); err != nil {
		return err
	}
	live, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindEmailOutlookSync}, "generation", state.Generation)
	if err != nil || live {
		return err
	}
	var at time.Time
	if state.RetryAt != nil {
		at = *state.RetryAt
	}
	return enqueueOutlook(ctx, tx, api.OutlookMailSyncJob{MailboxId: state.MailboxID, UserId: p.UserID, Generation: state.Generation}, p.TenantID, at)
}

func (s *Service) profileAddress(ctx context.Context, tx pgx.Tx, p authz.Principal, candidate, contact *string) (*string, error) {
	if candidate != nil && contact == nil {
		if !p.Can(api.PermissionCandidatesRead) {
			return nil, apperr.NotFound("candidate")
		}
		people, err := s.deps.Candidates.Briefs(ctx, tx, []string{*candidate})
		if err != nil {
			return nil, err
		}
		person, found := people[*candidate]
		if !found {
			return nil, apperr.NotFound("candidate")
		}
		return person.Email, nil
	}
	if contact != nil && candidate == nil {
		if !p.Can(api.PermissionContactsRead) {
			return nil, apperr.NotFound("contact")
		}
		person, err := s.deps.Contacts.Contact(ctx, tx, *contact)
		return person.Email, err
	}
	return nil, apperr.Validation(apperr.FieldErrors{{Field: "candidateId", Message: "choose one candidate or contact"}})
}

func (s *Service) listOutlook(ctx context.Context, p authz.Principal, params api.ListOutlookMailParams) (api.OutlookMailPage, error) {
	out := api.OutlookMailPage{
		Folders: []api.OutlookMailFolder{}, Items: []api.OutlookMessage{},
		Error: apiconv.OrNull[string](nil), LastSyncAt: apiconv.OrNull[time.Time](nil), NextOffset: apiconv.OrNull[int](nil),
		SearchNote: apiconv.OrNull[string](nil),
	}
	// A search is asked of Outlook itself, before the list is read: what it
	// finds is then in HyPlug's copy (searchOutlook). Within a thread or a
	// profile's mail, HyPlug's copy is enough.
	search := readMailSearch(deref(params.Search))
	searching := search.typed != "" && params.Conversation == nil && params.CandidateId == nil && params.ContactId == nil
	var found outlookFound
	if searching && !deref(params.Quick) {
		found = s.searchOutlook(ctx, p, deref(params.Folder), search, deref(params.Offset)+51)
		out.SearchNote = apiconv.OrNull(orNil(found.note))
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if params.CandidateId != nil || params.ContactId != nil {
			if _, err := s.profileAddress(ctx, tx, p, params.CandidateId, params.ContactId); err != nil {
				return err
			}
		}
		q := store.New(tx)
		box, err := q.MailboxForDelivery(ctx, p.UserID)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if box.Provider != ProviderMicrosoft {
			return nil
		}
		out.Connected = true
		state, err := q.OutlookSync(ctx, box.ID)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		out.Enabled = true
		out.Error = apiconv.OrNull(state.SyncError)
		out.LastSyncAt = apiconv.OrNull(state.LastSyncAt)
		out.RefreshRequestedAt = apiconv.OrNull(&state.RequestedAt)
		out.Syncing = state.LastSyncAt == nil && state.SyncError == nil
		folders, err := q.OutlookFolders(ctx, box.ID)
		if err != nil {
			return err
		}
		localFolderIds := make(map[string]string, len(folders))
		for _, folder := range folders {
			localFolderIds[folder.RemoteID] = folder.ID
		}
		counts, err := q.OutlookUnreadCounts(ctx, box.ID)
		if err != nil {
			return err
		}
		unread := make(map[string]int, len(counts))
		for _, c := range counts {
			unread[c.FolderID] = int(c.Unread)
		}
		for _, folder := range folders {
			parent := orNil(localFolderIds[deref(folder.ParentID)])
			out.Folders = append(out.Folders, api.OutlookMailFolder{Id: folder.ID, Name: folder.Name, Kind: folder.Kind, ParentId: apiconv.OrNull(parent), Unread: unread[folder.ID]})
			out.Syncing = out.Syncing || (!folder.Complete && state.SyncError == nil)
		}
		var offset int
		if params.Offset != nil {
			offset = *params.Offset
		}
		if offset < 0 || offset > 100000 {
			return apperr.Validation(apperr.FieldErrors{{Field: "offset", Message: "select a smaller offset"}})
		}
		folderID := deref(params.Folder)
		if folderID == "" && params.CandidateId == nil && params.ContactId == nil && params.Conversation == nil && search.typed == "" {
			for _, folder := range folders {
				if folder.Kind == "inbox" {
					folderID = folder.ID
					break
				}
			}
		}
		var rows []foundMail
		if searching {
			if rows, err = searchedMail(ctx, q, box.ID, folderID, search, found.fits); err != nil {
				return err
			}
			rows = rows[min(offset, len(rows)):]
		} else {
			listed, err := q.ListOutlookMessages(ctx, store.ListOutlookMessagesParams{MailboxID: box.ID, Folder: folderID, Thread: deref(params.Conversation), Candidate: deref(params.CandidateId), Contact: deref(params.ContactId), Search: strings.TrimSpace(deref(params.Search)), Skip: int32(offset)}) //nolint:gosec // range checked above
			if err != nil {
				return err
			}
			for _, row := range listed {
				rows = append(rows, foundMail{EmailOutlookMessage: row})
			}
		}
		if len(rows) > 50 && offset < 100000 {
			next := offset + 50
			out.NextOffset = apiconv.OrNull(&next)
		}
		for _, row := range rows[:min(50, len(rows))] {
			out.Items = append(out.Items, api.OutlookMessage{Id: row.ID, FolderId: row.FolderID, Conversation: row.Conversation, Subject: row.Subject, Sender: row.Sender, Participants: row.Participants, ReceivedAt: row.ReceivedAt, IsRead: row.IsRead, IsDraft: row.IsDraft, HasAttachments: row.HasAttachments, WebUrl: apiconv.OrNull(row.WebUrl),
				SenderName: row.SenderName, Flagged: row.Flagged, Match: row.fit.match()})
		}
		return nil
	})
	return out, err
}

func loadOutlookMessage(ctx context.Context, q *store.Queries, user, id string) (store.EmailMailbox, store.EmailOutlookMessage, error) {
	box, err := q.MailboxForDelivery(ctx, user)
	if database.IsNoRows(err) {
		return box, store.EmailOutlookMessage{}, outlookDisconnected()
	}
	if err != nil {
		return box, store.EmailOutlookMessage{}, err
	}
	if box.Provider != ProviderMicrosoft {
		return box, store.EmailOutlookMessage{}, outlookDisconnected()
	}
	row, err := q.OutlookMessage(ctx, store.OutlookMessageParams{MailboxID: box.ID, ID: id})
	if database.IsNoRows(err) {
		err = apperr.NotFound("Outlook message")
	}
	return box, row, err
}
