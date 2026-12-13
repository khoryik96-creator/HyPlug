package candidates

// One candidate per email: an email or alternate email another candidate
// already has, as either, is refused, naming who has it.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// checkEmailsFree refuses an email or alternate email another candidate has
// as either (one candidate per email, whichever of the two it is in).
func (s *Service) checkEmailsFree(ctx context.Context, tx pgx.Tx, p Profile, selfID string) error {
	// Held until the save ends, in one order (no two saves wait on each other).
	var held []string
	for _, e := range []*string{p.Email, p.AltEmail} {
		if e != nil {
			held = append(held, *e)
		}
	}
	slices.Sort(held)
	for _, e := range held {
		if err := store.New(tx).LockCandidateEmail(ctx, e); err != nil {
			return err
		}
	}
	if err := s.checkEmailFree(ctx, tx, p.Email, selfID, ""); err != nil {
		return err
	}
	return s.checkEmailFree(ctx, tx, p.AltEmail, selfID, "altEmail")
}

// checkEmailFree refuses an email another candidate has (as their email or
// their alternate one), naming that candidate and who owns them when the
// user may see them; one they may not see is not named. field, when not the
// email itself, is said in the error's details.
func (s *Service) checkEmailFree(ctx context.Context, tx pgx.Tx, email *string, selfID, field string) error {
	if email == nil {
		return nil
	}
	q := store.New(tx)
	existing, err := q.OtherCandidateWithEmail(ctx, store.OtherCandidateWithEmailParams{Email: *email, SelfID: selfID})
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.nameExisting(ctx, tx, withField(duplicateEmail(""), field), existing)
}

// nameExisting is e naming the candidate already here (existingID), with
// who owns them, when the user may see them; one they may not see is not
// named.
func (s *Service) nameExisting(ctx context.Context, tx pgx.Tx, e *apperr.Error, existingID string) error {
	row, err := store.New(tx).GetCandidate(ctx, existingID) // only one the user may see
	if database.IsNoRows(err) {
		return e
	}
	if err != nil {
		return err
	}
	c := fromRow(row)
	e = e.WithDetail("existingCandidateId", existingID).WithDetail("existingCandidateName", FullName(c.Profile))
	if owner, err := ownerName(ctx, tx, s.users, c.OwnerID); err != nil {
		return err
	} else if owner != nil {
		e = e.WithDetail("existingOwnerName", *owner)
	}
	return e
}

// withField says which of the two the email is in, when not the email itself.
func withField(e *apperr.Error, field string) *apperr.Error {
	if field != "" {
		return e.WithDetail("field", field)
	}
	return e
}

func duplicateEmail(existingID string) *apperr.Error {
	e := apperr.New(api.ErrorCodeCANDIDATEDUPLICATEEMAIL, "Another candidate already has this email.")
	if existingID != "" {
		e = e.WithDetail("existingCandidateId", existingID)
	}
	return e
}
