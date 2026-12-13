package candidates

// The one duplicate check for Add candidate and a spreadsheet import's rows
// (POST /v1/candidates; 1.192.0): someone already here is refused, naming
// them, or, for a spreadsheet (joinExisting), joined: their empty fields are
// filled from the row and nothing they have is changed (the owner's rule for
// imports).

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Joined is someone added who was already here: the candidate as they now
// are, what showed it, and the empty fields filled.
type Joined struct {
	View   View
	By     string
	Filled []string
}

// checkNew is the one duplicate check for Create, in its transaction.
// review: candidates with the new one's phone and another name, to put on
// the list to review once it is added. With join, someone already here whom
// the user may see and change (candidates:update: joining fills their empty
// fields) is joined (joined is set); otherwise they are refused.
func (s *Service) checkNew(ctx context.Context, tx pgx.Tx, p authz.Principal, profile Profile, join bool) (review []string, joined *Joined, err error) {
	match, err := s.match(ctx, tx, "", incomingOf(profile))
	if err != nil || match.ID == "" {
		return match.Review, nil, err
	}
	if join && p.Can(api.PermissionCandidatesUpdate) {
		row, err := store.New(tx).GetCandidate(ctx, match.ID) // only one the user may see
		if err == nil {
			joined, err := s.joinRow(ctx, tx, p, row, profile, match.By, ViaSpreadsheet)
			return nil, joined, err
		}
		if !database.IsNoRows(err) {
			return nil, nil, err
		}
	}
	return nil, nil, s.alreadyHere(ctx, tx, match, profile)
}

// alreadyHere refuses someone already here, naming them when the user may
// see them.
func (s *Service) alreadyHere(ctx context.Context, tx pgx.Tx, match Match, profile Profile) error {
	switch match.By {
	case ByEmail: // as before: which of the two emails, and who has it
		if err := s.checkEmailsFree(ctx, tx, profile, ""); err != nil {
			return err
		}
		return duplicateEmail("")
	case ByLinkedin:
		return s.nameExisting(ctx, tx, apperr.New(api.ErrorCodeCANDIDATEDUPLICATELINKEDIN, "Another candidate already has this LinkedIn profile."), match.ID)
	default:
		return s.nameExisting(ctx, tx, apperr.New(api.ErrorCodeCANDIDATEDUPLICATEPHONE, "Another candidate with this name already has this phone number."), match.ID)
	}
}

// joinRow fills row's empty fields from in (nothing it has is changed; an
// email another candidate has is not taken; their status only for a role
// that may change it, as Update), audited with field names only and the way
// in (via).
func (s *Service) joinRow(ctx context.Context, tx pgx.Tx, p authz.Principal, row store.Candidate, in Profile, by, via string) (*Joined, error) {
	q := store.New(tx)
	if !p.Can(api.PermissionCandidatesStatusUpdate) {
		in.Availability = nil
	}
	before := fromRow(row).Profile
	after, filled := FillFrom(before, in)
	for _, f := range []struct {
		name string
		at   **string
		was  *string
	}{{"email", &after.Email, before.Email}, {"altEmail", &after.AltEmail, before.AltEmail}} {
		if !slices.Contains(filled, f.name) {
			continue
		}
		_, err := q.OtherCandidateWithEmail(ctx, store.OtherCandidateWithEmailParams{Email: **f.at, SelfID: row.ID})
		if err == nil { // one candidate per email: not taken
			*f.at, filled = f.was, slices.DeleteFunc(filled, func(n string) bool { return n == f.name })
		} else if !database.IsNoRows(err) {
			return nil, err
		}
	}
	if len(filled) > 0 {
		updated, err := q.UpdateCandidate(ctx, updateParams(row.ID, int(row.Version), after))
		if database.IsNoRows(err) {
			return nil, apperr.StaleVersion("candidate")
		}
		if err != nil {
			return nil, err
		}
		row = updated
		s.used.learnAny(after)
		if slices.Contains(filled, "industry") {
			after.IndustrySelections = in.IndustrySelections
			if err := s.saveIndustries(ctx, tx, row.ID, after); err != nil {
				return nil, err
			}
		}
	}
	if filled == nil {
		filled = []string{}
	}
	if err := audit.Record(ctx, tx, joinedEntry(row.ID, by, via, map[string]any{"filled": filled})); err != nil {
		return nil, err
	}
	view, err := s.loadView(ctx, tx, s.users, p, fromRow(row))
	return &Joined{View: view, By: by, Filled: filled}, err
}

// viaOf is the way in Create records: a spreadsheet's row joins (join).
func viaOf(join bool) string {
	if join {
		return ViaSpreadsheet
	}
	return ViaAddCandidate
}
