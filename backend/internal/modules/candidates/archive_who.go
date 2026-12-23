package candidates

// Who someone of an archive is, as they are brought in (archive_bring.go):
// the one duplicate check, except that the same email or LinkedIn profile
// with a clearly different name (AnotherName) is someone else (1.261.0): a
// family, an office or a job board shares an address, and an old system has
// made-up ones (noemail@...). A wrong merge mixes two people's CVs and
// details, with no undo, and bringing everyone in does it unseen. They are a
// new candidate then, without the email (one candidate per email), put on
// Possible duplicates with whoever has it. The name is Incoming's first
// name, whole ("" when the archive's is no person's).

import (
	"context"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
)

// archivedWho is who someone of an archive is (Match), and the candidates
// with their email and another name.
type archivedWho struct {
	Match
	SameEmail []string
}

// whoArchived asks the check, again without each address or profile that is
// someone else's, until it finds them or no one.
func (s *Service) whoArchived(ctx context.Context, tx pgx.Tx, in Incoming) (archivedWho, error) {
	var who archivedWho
	in.Emails = lowerEmails(in.Emails)
	for {
		var err error
		if who.Match, err = s.match(ctx, tx, "", in); err != nil || who.ID == "" || who.By == ByPhone || in.FirstName == "" {
			return who, err
		}
		row, err := store.New(tx).GetCandidate(ctx, who.ID)
		if database.IsNoRows(err) {
			return who, nil // one the user may not see: refused, as Add candidate does
		}
		if err != nil {
			return who, err
		}
		if !AnotherName(in.FirstName, knownAs(row.FirstName, row.LastName)) {
			return who, nil
		}
		if who.By == ByLinkedin {
			in.LinkedinURL = ""
			continue
		}
		who.SameEmail = append(who.SameEmail, who.ID)
		in.Emails = slices.DeleteFunc(in.Emails, func(e string) bool {
			return (row.Email != nil && *row.Email == e) || (row.AltEmail != nil && *row.AltEmail == e)
		})
	}
}

// flagArchived puts a new candidate on the list to review with each one who
// has their email, or their phone, and another name; true when any is.
func (s *Service) flagArchived(ctx context.Context, tx pgx.Tx, newID string, who archivedWho) (bool, error) {
	flagged := false
	for _, l := range []struct {
		reason string
		others []string
	}{{sameEmail, who.SameEmail}, {samePhone, who.Review}} {
		for _, other := range l.others {
			added, err := s.flagPair(ctx, tx, newID, other, l.reason, ViaJobAdder)
			if err != nil {
				return flagged, err
			}
			flagged = flagged || added
		}
	}
	return flagged, nil
}

// withoutTakenEmails is a new candidate's profile without the emails another
// candidate has (theirs stay on the archive page).
func (s *Service) withoutTakenEmails(ctx context.Context, tx pgx.Tx, p Profile) (Profile, error) {
	q := store.New(tx)
	for _, e := range []**string{&p.Email, &p.AltEmail} {
		if *e == nil {
			continue
		}
		_, err := q.OtherCandidateWithEmail(ctx, store.OtherCandidateWithEmailParams{Email: **e})
		if err == nil {
			*e = nil
		} else if !database.IsNoRows(err) {
			return p, err
		}
	}
	if p.Email == nil {
		p.Email, p.AltEmail = p.AltEmail, nil
	}
	return p, nil
}

// notInBin refuses someone in HyPlug's Bin, by the same rules: whoever was
// deleted does not come back as a second candidate beside themselves.
func (s *Service) notInBin(ctx context.Context, tx pgx.Tx, in Incoming) error {
	url, _, _ := linkedin.Profile(in.LinkedinURL)
	rows, err := store.New(tx).CandidatesInBin(ctx, store.CandidatesInBinParams{
		Emails: append([]string{}, lowerEmails(in.Emails)...), LinkedinUrl: url, Phones: append([]string{}, s.readPhones(in.Phones)...)})
	if err != nil {
		return err
	}
	for _, r := range rows {
		if theirs := knownAs(r.FirstName, r.LastName); SameName(in.FirstName, theirs) || (!r.ByPhone && !AnotherName(in.FirstName, theirs)) {
			return apperr.New(api.ErrorCodeCANDIDATEINBIN,
				"This person was deleted from HyPlug and is still in the Bin. An owner or admin can restore them there; then bring them in again.")
		}
	}
	return nil
}

// knownAs is a candidate's name, "" for one an archive gave no name (shown by
// their id there: "JobAdder 1042"): it tells no two people apart.
func knownAs(first, last string) string {
	name := strings.TrimSpace(first + " " + last)
	if strings.HasPrefix(name, "JobAdder ") {
		return ""
	}
	return name
}

// WhoIs is what tells who a candidate is, in the caller's transaction (also
// one in the Bin, in the Bin's own); nothing for one that is not there.
func (m *Module) WhoIs(ctx context.Context, tx pgx.Tx, id string) (Looking, error) {
	r, err := store.New(tx).CandidateIdentity(ctx, id)
	if database.IsNoRows(err) {
		return Looking{}, nil
	}
	out := Looking{Name: knownAs(r.FirstName, r.LastName), LinkedinProfile: r.Profile}
	for _, e := range []*string{r.Email, r.AltEmail} {
		if e != nil {
			out.Emails = append(out.Emails, *e)
		}
	}
	for _, ph := range []*string{r.Phone, r.AltPhone} {
		if ph != nil {
			out.Phones = append(out.Phones, *ph)
		}
	}
	return out, err
}
