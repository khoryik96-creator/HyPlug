package contacts

// The contact list, and the same list in the caller's transaction (exports).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/contacts/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/boolsearch"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// List returns up to limit contacts matching f, newest first.
func (s *Service) List(ctx context.Context, p authz.Principal, f Filter, cursor *string, limit int) (Page, error) {
	var page Page
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		page, err = s.listTx(ctx, tx, p, f, cursor, limit)
		return err
	})
	return page, err
}

func (s *Service) listTx(ctx context.Context, tx pgx.Tx, p authz.Principal, f Filter, cursor *string, limit int) (Page, error) {
	var page Page
	tsquery, err := boolsearch.TSQueryOf("boolean", f.Boolean)
	if err != nil {
		return page, err
	}
	similar := f.Similar && f.Query != nil
	if similar {
		cursor = nil // ordered by likeness, not by id: one page
	}
	sort, offset := sortedBy(f.Sort, f.Offset, similar)
	if sort != "" {
		cursor = nil // a sorted list pages by position
	}
	inIDs, err := s.folderItems.IDs(ctx, tx, p, f.Folder)
	if err != nil {
		return page, err
	}
	var untouchedSince *time.Time
	if f.Stale {
		since := StaleSince(time.Now())
		untouchedSince = &since
	}
	rows, err := store.New(tx).ListContacts(ctx, store.ListContactsParams{
		Cursor: cursor, CompanyID: f.CompanyID, Query: f.Query, Tsquery: tsquery, Status: f.Status, Role: f.Role, RoleNotSet: f.Role == nil && f.RoleNotSet, InIds: inIDs, UntouchedSince: untouchedSince,
		Owners: f.Owners.Owners(), NoOwner: f.Owners.None,
		SimilarNames: similar, Sort: sort, RowOffset: int32(offset), RowLimit: int32(limit + 1), //nolint:gosec // offset 0..10,000,000 and limit 1..100 per the contract
	})
	if err != nil {
		return page, err
	}
	if similar && len(rows) > limit {
		rows = rows[:limit]
	}
	if len(rows) > limit {
		rows = rows[:limit]
		if sort != "" {
			next := offset + limit
			page.NextOffset = &next
		} else {
			last := rows[len(rows)-1].ID
			page.NextCursor = &last
		}
	}
	ids := make([]string, len(rows))
	owners := make([]*string, len(rows))
	for i, r := range rows {
		ids[i], owners[i] = r.CompanyID, r.OwnerID
	}
	names, err := s.companies.Names(ctx, tx, ids)
	if err != nil {
		return page, err
	}
	ownerNames, err := s.ownerNames(ctx, tx, owners)
	if err != nil {
		return page, err
	}
	page.Items = make([]Summary, len(rows))
	for i, r := range rows {
		page.Items[i] = Summary{
			ID: r.ID, CompanyID: r.CompanyID, CompanyName: names[r.CompanyID], FirstName: r.FirstName, LastName: r.LastName,
			Status: r.Status, Title: r.Title, Email: r.Email, EmailCheckStatus: r.EmailCheckStatus, MailboxStatus: r.MailboxStatus,
			Phone: r.Phone, Mobile: r.Mobile, Role: r.Role, UpdatedAt: r.UpdatedAt, TouchedAt: r.TouchedAt,
		}
		page.Items[i].MailboxCheckedAt = r.MailboxCheckedAt
		if r.OwnerID != nil {
			page.Items[i].OwnerID = r.OwnerID
			if n, ok := ownerNames[*r.OwnerID]; ok {
				page.Items[i].OwnerName = &n
			}
		}
		if r.LinkedinCheckedAt != nil {
			page.Items[i].Linkedin = &LinkedinEmployment{Current: r.LinkedinCurrent, Joined: r.LinkedinJoined, Left: r.LinkedinLeft,
				MatchedByName: r.LinkedinMatchedByName, CheckedAt: *r.LinkedinCheckedAt}
		}
	}
	return page, nil
}

// sortedBy is the column a list is sorted by and where its page starts: none (newest first, by cursor) for
// newest, or when names are matched by likeness (closest first).
func sortedBy(sort string, offset int, similar bool) (string, int) {
	if sort == "" || sort == "newest" || similar {
		return "", 0
	}
	return sort, max(offset, 0)
}
