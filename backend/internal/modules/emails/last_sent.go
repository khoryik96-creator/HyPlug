package emails

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
)

// LastSentTo returns when each of these candidates was last sent an email
// at one of their own addresses (lower case), not returned from there, as
// the candidate page's Last contact counts them (none: left out), in the
// caller's transaction (who is worth a call again, 1.278.0).
func (m *Module) LastSentTo(ctx context.Context, tx pgx.Tx, addresses map[string][]string) (map[string]time.Time, error) {
	var ids, theirs []string
	for id, list := range addresses {
		for _, a := range list {
			ids, theirs = append(ids, id), append(theirs, a)
		}
	}
	if len(ids) == 0 {
		return map[string]time.Time{}, nil
	}
	rows, err := store.New(tx).LastEmailedCandidates(ctx, store.LastEmailedCandidatesParams{CandidateIds: ids, Addresses: theirs})
	out := make(map[string]time.Time, len(rows))
	for _, r := range rows {
		out[r.CandidateID] = r.At
	}
	return out, err
}

// LastSentToContacts is the same for contacts: by the emails linked to them
// (the lists' Last contact, 1.287.0).
func (m *Module) LastSentToContacts(ctx context.Context, tx pgx.Tx, contactIDs []string) (map[string]time.Time, error) {
	rows, err := store.New(tx).LastEmailedContacts(ctx, contactIDs)
	out := make(map[string]time.Time, len(rows))
	for _, r := range rows {
		out[r.ContactID] = r.At
	}
	return out, err
}

// SentAbout returns the candidates the emails sent since then are about (as
// their page shows them); whether one reached them, LastSentTo says.
func (m *Module) SentAbout(ctx context.Context, tx pgx.Tx, since time.Time) ([]string, error) {
	return store.New(tx).CandidatesEmailedAbout(ctx, since)
}

// SentToContacts is the same for contacts (LastSentToContacts).
func (m *Module) SentToContacts(ctx context.Context, tx pgx.Tx, since time.Time) ([]string, error) {
	return store.New(tx).ContactsEmailed(ctx, since)
}
