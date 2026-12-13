package candidates

// Bring into HyPlug (1.193.0): someone kept in an archive of the system an
// agency moved from (JobAdder's) becomes a live candidate through the one
// duplicate check. Someone already here whom the user may see and change is
// joined (only their empty fields are filled, as a spreadsheet's row joins);
// someone already here whom they may not is refused, naming them as Add
// candidate does; anyone else is a new candidate, theirs. An archive is
// taken as written: a value HyPlug's rules refuse (a phone in no known
// format, a LinkedIn address that is no profile) is left out rather than
// refusing the person, and the company's mandatory fields are not asked
// for (as for imports).

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Archived is what an archive knows of someone brought in.
type Archived struct {
	FirstName, LastName                                                         string
	Email, Phone, AltPhone, LinkedinURL, CurrentTitle, CurrentCompany, Location *string
}

// Brought is who someone brought in is now: the candidate, whether they
// were here already (joined), by what, and the empty fields filled.
type Brought struct {
	CandidateID string
	Joined      bool
	By          string
	Filled      []string
}

// BringIn brings someone in from an archive, in the caller's transaction,
// for p (who needs candidates:create; joining needs candidates:update).
func (m *Module) BringIn(ctx context.Context, tx pgx.Tx, p authz.Principal, a Archived) (Brought, error) {
	s := m.service
	profile := s.archivedProfile(a)
	if s.industries != nil {
		if err := s.industries.LockIn(ctx, tx); err != nil {
			return Brought{}, err
		}
	}
	match, err := s.match(ctx, tx, "", incomingOf(profile))
	if err != nil {
		return Brought{}, err
	}
	if match.ID != "" {
		if p.Can(api.PermissionCandidatesUpdate) {
			row, err := store.New(tx).GetCandidate(ctx, match.ID) // only one the user may see
			if err == nil {
				joined, err := s.joinRow(ctx, tx, p, row, profile, match.By, ViaJobAdder)
				if err != nil {
					return Brought{}, err
				}
				return Brought{CandidateID: row.ID, Joined: true, By: match.By, Filled: joined.Filled}, nil
			}
			if !database.IsNoRows(err) {
				return Brought{}, err
			}
		}
		return Brought{}, s.alreadyHere(ctx, tx, match, profile)
	}
	row, err := s.insertNew(ctx, tx, profile, ownerFor(p))
	if database.IsUniqueViolation(err, emailUniqueIndex) {
		return Brought{}, duplicateEmail("")
	}
	if err != nil {
		return Brought{}, err
	}
	if err := audit.Record(ctx, tx, audit.Entry{
		Action: "candidate.created", EntityType: "candidate", EntityID: row.ID, Changes: map[string]any{"via": ViaJobAdder},
	}); err != nil {
		return Brought{}, err
	}
	if err := s.toReview(ctx, tx, row.ID, match.Review, ViaJobAdder); err != nil {
		return Brought{}, err
	}
	return Brought{CandidateID: row.ID, Filled: []string{}}, nil
}

// archivedProfile is an archive's person as a profile HyPlug keeps: each
// value its rules refuse left out (a name always stays: the archive gives
// one, else its own id).
func (s *Service) archivedProfile(a Archived) Profile {
	p := Profile{FirstName: a.FirstName, LastName: a.LastName, Email: a.Email, Phone: a.Phone, AltPhone: a.AltPhone,
		LinkedinURL: a.LinkedinURL, CurrentTitle: a.CurrentTitle, CurrentCompany: a.CurrentCompany, Location: a.Location}
	if p.Phone == nil {
		p.Phone, p.AltPhone = p.AltPhone, nil
	}
	for range 4 { // each pass leaves out what the last refused
		normal, errs := NormalizeProfile(p, s.phoneRegion)
		if len(errs) == 0 {
			return normal
		}
		for _, e := range errs {
			switch {
			case e.Field == "altEmail":
				p.AltEmail = nil
			case e.Field == "email":
				p.Email = nil
			case e.Field == "phone":
				p.Phone = nil
			case e.Field == "altPhone":
				p.AltPhone = nil
			case e.Field == "linkedinUrl":
				p.LinkedinURL = nil
			case e.Field == "currentTitle":
				p.CurrentTitle = cutPtr(p.CurrentTitle, 200)
			case e.Field == "currentCompany":
				p.CurrentCompany = cutPtr(p.CurrentCompany, 200)
			case e.Field == "location":
				p.Location = cutPtr(p.Location, 200)
			case e.Field == "firstName" || e.Field == "lastName":
				p.FirstName, p.LastName = cutRunes(squeeze(p.FirstName), 100), cutRunes(squeeze(p.LastName), 100)
				if p.FirstName == "" {
					p.FirstName, p.LastName = p.LastName, ""
				}
				if p.FirstName == "" {
					p.FirstName = "JobAdder candidate"
				}
			}
		}
	}
	normal, _ := NormalizeProfile(p, s.phoneRegion)
	return normal
}

func cutRunes(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n]))
	}
	return s
}

func cutPtr(s *string, n int) *string {
	if s == nil {
		return nil
	}
	c := cutRunes(strings.TrimSpace(*s), n)
	return &c
}
