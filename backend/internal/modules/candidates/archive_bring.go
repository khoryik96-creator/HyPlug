package candidates

// Bring into HyPlug (1.196.0): someone kept in an archive of the system an
// agency moved from (JobAdder's) becomes a live candidate through the one
// duplicate check (archive_who.go). Someone already here whom the user may
// see and change is joined (only their empty fields are filled, as a
// spreadsheet's row joins); someone already here whom they may not is
// refused, naming them as Add candidate does, and so is someone in the Bin;
// anyone else is a new candidate, theirs. An archive is taken as written: a
// value HyPlug's rules refuse (a phone in no known format, a LinkedIn address
// that is no profile) is left out rather than refusing the person, and the
// company's mandatory fields are not asked for (as for imports).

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
	KnownName                                                                   string // the name, as far as it is a person's ("" not): what is compared
	Email, Phone, AltPhone, LinkedinURL, CurrentTitle, CurrentCompany, Location *string
	Extras                                                                      Extras
}

// Brought is who someone brought in is now: the candidate, whether they
// were here already (joined), by what, and the empty fields filled. Flagged:
// they are new, and on the list to review with someone here who has their
// phone, or the email the archive has for them, and another name.
type Brought struct {
	CandidateID string
	Joined      bool
	By          string
	Filled      []string
	Flagged     bool
}

// BringIn brings someone in from an archive, in the caller's transaction,
// for p (who needs candidates:create; joining needs candidates:update).
// others are their other records there: what a lacks is filled from them, and
// who they are is asked with all of their emails and phones.
func (m *Module) BringIn(ctx context.Context, tx pgx.Tx, p authz.Principal, a Archived, others ...Archived) (Brought, error) {
	s := m.service
	profile := s.archivedProfile(a)
	in := incomingOf(profile)
	extras := []Extras{a.Extras}
	for _, o := range others {
		extras = append(extras, o.Extras)
		theirs := s.archivedProfile(o)
		profile, _ = FillFrom(profile, theirs)
		more := incomingOf(theirs)
		in.Emails, in.Phones = append(in.Emails, more.Emails...), append(in.Phones, more.Phones...)
	}
	in.FirstName, in.LastName, in.LinkedinURL = a.KnownName, "", incomingOf(profile).LinkedinURL
	if s.industries != nil {
		if err := s.industries.LockIn(ctx, tx); err != nil {
			return Brought{}, err
		}
	}
	who, err := s.whoHeld(ctx, tx, in)
	if err != nil {
		return Brought{}, err
	}
	if match := who.Match; match.ID != "" {
		if p.Can(api.PermissionCandidatesUpdate) {
			row, err := store.New(tx).GetCandidate(ctx, match.ID) // only one the user may see
			if err == nil {
				joined, err := s.joinRow(ctx, tx, p, row, profile, match.By, ViaJobAdder)
				if err != nil {
					return Brought{}, err
				}
				gave, err := s.giveSalary(ctx, tx, p, row.ID, extras)
				if gave {
					joined.Filled = append(joined.Filled, salaryFilled)
				}
				return Brought{CandidateID: row.ID, Joined: true, By: match.By, Filled: joined.Filled}, err
			}
			if !database.IsNoRows(err) {
				return Brought{}, err
			}
		}
		return Brought{}, s.alreadyHere(ctx, tx, match, profile)
	}
	if err := s.notInBin(ctx, tx, in); err != nil {
		return Brought{}, err
	}
	if profile, err = s.withoutTakenEmails(ctx, tx, profile); err != nil {
		return Brought{}, err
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
	s.used.learnAny(profile)
	if _, err := s.giveSalary(ctx, tx, p, row.ID, extras); err != nil {
		return Brought{}, err
	}
	flagged, err := s.flagArchived(ctx, tx, row.ID, who)
	return Brought{CandidateID: row.ID, Filled: []string{}, Flagged: flagged}, err
}

// whoHeld is whoArchived with merges of the one matched, and their undo, held
// until the transaction ends (lockMerging), as the import that gives them
// what came since holds them (HoldMerging): the two never add the same at
// once. Someone merged away while waiting is asked for again.
func (s *Service) whoHeld(ctx context.Context, tx pgx.Tx, in Incoming) (who archivedWho, err error) {
	for range 3 {
		if who, err = s.whoArchived(ctx, tx, in); err != nil || who.ID == "" {
			return who, err
		}
		if err := lockMerging(ctx, store.New(tx), who.ID); err != nil {
			return who, err
		}
		if there, err := s.Exists(ctx, tx, who.ID); err != nil || there {
			return who, err
		}
	}
	return who, nil // one the user may not see: refused, as Add candidate does
}

// archivedProfile is an archive's person as a profile HyPlug keeps: each
// value its rules refuse left out (a name always stays: the archive gives
// one, else its own id).
func (s *Service) archivedProfile(a Archived) Profile {
	p := a.Extras.profile()
	p.FirstName, p.LastName, p.Email, p.Phone, p.AltPhone = a.FirstName, a.LastName, a.Email, a.Phone, a.AltPhone
	p.LinkedinURL, p.CurrentTitle, p.CurrentCompany, p.Location = a.LinkedinURL, a.CurrentTitle, a.CurrentCompany, a.Location
	if p.Phone == nil {
		p.Phone, p.AltPhone = p.AltPhone, nil
	}
	for range 4 { // each pass leaves out what the last refused
		normal, errs := NormalizeProfile(p, s.phoneRegion)
		if len(errs) == 0 {
			return normal
		}
		for _, e := range errs {
			switch e.Field {
			case "altEmail":
				p.AltEmail = nil
			case "email":
				p.Email = nil
			case "phone":
				p.Phone = nil
			case "altPhone":
				p.AltPhone = nil
			case "linkedinUrl":
				p.LinkedinURL = nil
			case "currentTitle":
				p.CurrentTitle = cutPtr(p.CurrentTitle, 200)
			case "currentCompany":
				p.CurrentCompany = cutPtr(p.CurrentCompany, 200)
			case "location":
				p.Location = cutPtr(p.Location, 200)
			case "firstName", "lastName":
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
