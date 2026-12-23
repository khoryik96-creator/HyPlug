package candidates

// The Bin (bin module): a binned candidate is hidden by the database until
// restored, then deleted for good. Called inside the bin module's
// transaction, which sees binned records.

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ErrEmailTaken: a candidate in the Bin cannot be restored while another has its email.
var ErrEmailTaken = errors.New("another candidate has this email now")

// Label is a candidate's name (not found when binned or not theirs to see).
func (m *Module) Label(ctx context.Context, tx pgx.Tx, id string) (string, error) {
	label, err := store.New(tx).CandidateLabel(ctx, id)
	if database.IsNoRows(err) {
		return "", apperr.NotFound("candidate")
	}
	return label, err
}

// Bin hides a candidate and returns their name.
func (m *Module) Bin(ctx context.Context, tx pgx.Tx, id string) (string, error) {
	label, err := store.New(tx).BinCandidate(ctx, id)
	if database.IsNoRows(err) {
		return "", apperr.NotFound("candidate")
	}
	return label, err
}

// Restore shows a binned candidate again, unless another candidate has
// their email or alternate email now (as either).
func (m *Module) Restore(ctx context.Context, tx pgx.Tx, id string) error {
	return showAgain(ctx, tx, id)
}

// showAgain shows a hidden candidate (in the Bin, or merged away) again,
// unless another candidate has their email or alternate email now: ErrEmailTaken.
func showAgain(ctx context.Context, tx pgx.Tx, id string) error {
	q := store.New(tx)
	_, err := q.RestoreCandidate(ctx, id)
	if database.IsUniqueViolation(err, emailUniqueIndex) {
		return ErrEmailTaken
	}
	if err != nil {
		return err
	}
	// The unique index covers email against email; the alternates are checked here.
	emails, err := q.CandidateEmails(ctx, id)
	if database.IsNoRows(err) {
		return nil // not theirs to see: restored as the unique index allows
	}
	if err != nil {
		return err
	}
	for _, e := range []*string{emails.Email, emails.AltEmail} {
		if e == nil {
			continue
		}
		if err := q.LockCandidateEmail(ctx, *e); err != nil {
			return err
		}
		_, err := q.OtherCandidateWithEmail(ctx, store.OtherCandidateWithEmailParams{Email: *e, SelfID: id})
		if err == nil {
			return ErrEmailTaken
		}
		if !database.IsNoRows(err) {
			return err
		}
	}
	return nil
}

// Binned returns which of ids are in the Bin.
func (m *Module) Binned(ctx context.Context, tx pgx.Tx, ids []string) ([]string, error) {
	return store.New(tx).BinnedCandidates(ctx, ids)
}

// MergedAway returns the duplicates merged into candidate id (and into
// those, and so on) still kept hidden for an undo (1.192.0): when id is
// deleted for good, the Bin deletes them too, so nothing of the person stays
// behind for the rest of the 30 days.
func (m *Module) MergedAway(ctx context.Context, tx pgx.Tx, id string) ([]string, error) {
	return store.New(tx).MergedAway(ctx, id)
}

// KeptOf returns, for those of ids merged into another candidate in the last
// 30 days, the candidate kept (as the caller may see them), in the caller's
// transaction: a record that still names the duplicate opens the one kept.
func (m *Module) KeptOf(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	out := map[string]string{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).KeptOf(ctx, ids)
	for _, r := range rows {
		out[r.DuplicateID] = r.KeptID
	}
	return out, err
}

// Purge deletes a binned candidate for good (with their salary, history,
// emails and consent; CVs, jobs and notes are removed by their modules first).
func (m *Module) Purge(ctx context.Context, tx pgx.Tx, id string) error {
	_, err := store.New(tx).PurgeCandidate(ctx, id)
	return err
}
