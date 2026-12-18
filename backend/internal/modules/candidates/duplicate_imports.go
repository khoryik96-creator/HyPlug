package candidates

// The one duplicate check for an imported file (a CV upload, WhatsApp's and
// Outlook's Import CV, the LinkedIn companion; 1.192.0), once it is read.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// SettleCV fills the candidate made for an imported file in from its read
// CV, then asks the one duplicate check who they are, in the caller's
// transaction. Someone already here (the same email or LinkedIn profile, or
// the same phone, with a name that agrees) gets the file: the new candidate
// is merged into them, filling only their empty fields. Otherwise the new
// candidate stays, and each candidate with their phone and another name is
// put on the list to review with them (1.220.1: the same address or profile
// and a clearly different name is two people too, not merged). Only the
// CV says who they are (1.220.1): never who sent it, by email or WhatsApp (a
// job board sends every application from one address, "Dana Lim
// <applications@jobadder.com>", and a recruiter forwards CVs to themselves).
// finalID is the candidate the file now belongs to.
func (m *Module) SettleCV(ctx context.Context, tx pgx.Tx, id string, cv FromCV) (finalID string, joined bool, err error) {
	if _, err := m.FillFromCV(ctx, tx, id, cv); err != nil {
		return "", false, err
	}
	in := Incoming{FirstName: strings.TrimSpace(cv.FirstName), LastName: strings.TrimSpace(cv.LastName)}
	if cv.Profile.Email != nil {
		in.Emails = append(in.Emails, *cv.Profile.Email)
	}
	if p := cvPhone(cv.Profile); p != nil {
		in.Phones = append(in.Phones, *p)
	}
	if cv.Profile.LinkedinURL != nil {
		in.LinkedinURL = *cv.Profile.LinkedinURL
	}
	match, err := m.service.match(ctx, tx, id, in)
	if err != nil {
		return "", false, err
	}
	if match, err = m.service.unlessOtherName(ctx, tx, id, match, in); err != nil {
		return "", false, err
	}
	finalID = id
	if match.ID != "" {
		if err := m.MergeInto(ctx, tx, match.ID, id); err != nil {
			return "", false, err
		}
		finalID = match.ID
		if err := audit.Record(ctx, tx, joinedEntry(match.ID, match.By, ViaCVImport, map[string]any{"duplicateId": id})); err != nil {
			return "", false, err
		}
	} else if err := m.service.toReview(ctx, tx, id, match.Review, ViaCVImport); err != nil {
		return "", false, err
	}
	return finalID, match.ID != "", nil
}

// unlessOtherName keeps a match by email or LinkedIn profile only when the
// candidate found has a name that agrees with the incoming one (1.220.1): one
// clearly someone else's (both names known, and not the same person's) is not
// merged into, as a wrong merge mixes two people's CVs and details; their
// phone is still checked then (a match by phone already needs the names to
// agree).
func (s *Service) unlessOtherName(ctx context.Context, tx pgx.Tx, self string, match Match, in Incoming) (Match, error) {
	name := FullName(Profile{FirstName: in.FirstName, LastName: in.LastName})
	if match.ID == "" || match.By == ByPhone || strings.TrimSpace(name) == "" {
		return match, nil
	}
	row, err := store.New(tx).GetCandidate(ctx, match.ID)
	if database.IsNoRows(err) {
		return match, nil // one they may not see: as before, the merge says so
	}
	if err != nil {
		return Match{}, err
	}
	theirs := strings.TrimSpace(row.FirstName + " " + row.LastName)
	if theirs == "" || SameName(name, theirs) {
		return match, nil
	}
	// Two people: not merged. Someone here with their phone and a name that agrees still is them.
	return s.match(ctx, tx, self, Incoming{FirstName: in.FirstName, LastName: in.LastName, Phones: in.Phones})
}
