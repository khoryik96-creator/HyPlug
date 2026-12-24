package candidates

// The one duplicate check (1.192.0): every way a candidate comes in (a CV
// upload, a spreadsheet, the careers page and job boards, WhatsApp's and
// Outlook's Import CV, the LinkedIn companion, Add candidate) asks who they
// already are, by the same rules. The same email (either of a candidate's
// two, any case) or LinkedIn profile is the same person; the same phone
// number is the same person only when the names agree too (SameName). The
// same phone with another name makes a new candidate, and the pair goes on a
// list to review.

import (
	"context"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
)

// The ways in, as the review list and the audit log record them.
const (
	ViaCVImport     = "cv_import"     // a CV upload, WhatsApp's or Outlook's Import CV, the LinkedIn companion
	ViaCareers      = "careers"       // the careers page, and job boards' applications through it
	ViaAddCandidate = "add_candidate" // Add candidate (the API)
	ViaSpreadsheet  = "spreadsheet"   // a spreadsheet import's row
	ViaJobAdder     = "jobadder"      // Bring into HyPlug, on a JobAdder archive page
)

// What showed that two are one person.
const (
	ByEmail    = "email"
	ByLinkedin = "linkedin"
	ByPhone    = "phone" // the same number, and names that agree
)

// Incoming is someone coming in, any way: what is known of them.
type Incoming struct {
	FirstName, LastName string
	Emails              []string // any case
	Phones              []string // any common format; read in the agency's country
	LinkedinURL         string
}

// Match is who someone coming in already is.
type Match struct {
	ID string // the candidate they are; "" for nobody: a new candidate
	By string // ByEmail, ByLinkedin or ByPhone
	// Review: candidates with their phone number and another name; once the
	// new candidate is added, each pair is put on the list to review.
	Review []string
}

// match is the one duplicate check, across the company and whoever may see
// them, in tx. self ("" none) is the candidate already made for them, never
// matched. The emails, the profile and the numbers are held until tx ends, so
// two people coming in with them at once cannot both find nobody.
func (s *Service) match(ctx context.Context, tx pgx.Tx, self string, in Incoming) (Match, error) {
	q := store.New(tx)
	emails := lowerEmails(in.Emails)
	phones := s.readPhones(in.Phones)
	url, key, hasProfile := linkedin.Profile(in.LinkedinURL)
	// One order for every check (emails, the profile, numbers), so none waits on another.
	for _, e := range emails {
		if err := q.LockCandidateEmail(ctx, e); err != nil {
			return Match{}, err
		}
	}
	if hasProfile {
		if err := q.LockCandidateLinkedin(ctx, key); err != nil {
			return Match{}, err
		}
	}
	for _, p := range phones {
		if err := q.LockCandidatePhone(ctx, p); err != nil {
			return Match{}, err
		}
	}
	for _, e := range emails {
		id, err := q.OtherCandidateWithEmail(ctx, store.OtherCandidateWithEmailParams{Email: e, SelfID: self})
		if err == nil {
			return Match{ID: id, By: ByEmail}, nil
		}
		if !database.IsNoRows(err) {
			return Match{}, err
		}
	}
	if hasProfile {
		id, err := q.OtherCandidateWithLinkedin(ctx, store.OtherCandidateWithLinkedinParams{LinkedinUrl: url, SelfID: self})
		if err == nil {
			return Match{ID: id, By: ByLinkedin}, nil
		}
		if !database.IsNoRows(err) {
			return Match{}, err
		}
	}
	if len(phones) == 0 {
		return Match{}, nil
	}
	rows, err := q.CandidatesWithPhone(ctx, store.CandidatesWithPhoneParams{Phones: phones, SelfID: self})
	if err != nil {
		return Match{}, err
	}
	name := FullName(Profile{FirstName: in.FirstName, LastName: in.LastName})
	var out Match
	for _, r := range rows {
		if SameName(name, r.FirstName+" "+r.LastName) {
			return Match{ID: r.ID, By: ByPhone}, nil
		}
		out.Review = append(out.Review, r.ID)
	}
	return out, nil
}

// lowerEmails are the addresses trimmed and in lower case, once each, sorted.
func lowerEmails(in []string) []string {
	var out []string
	for _, e := range in {
		if e = strings.ToLower(strings.TrimSpace(e)); e != "" && !slices.Contains(out, e) {
			out = append(out, e)
		}
	}
	slices.Sort(out)
	return out
}

// readPhones are the numbers in international form (+60123456789 for
// 012-345 6789), once each, sorted; one that cannot be read is left out.
func (s *Service) readPhones(in []string) []string {
	var out []string
	for _, p := range in {
		if e164, ok := NormalizePhone(p, s.phoneRegion); ok && !slices.Contains(out, e164) {
			out = append(out, e164)
		}
	}
	slices.Sort(out)
	return out
}

// incomingOf is a profile as someone coming in.
func incomingOf(p Profile) Incoming {
	in := Incoming{FirstName: p.FirstName, LastName: p.LastName}
	for _, e := range []*string{p.Email, p.AltEmail} {
		if e != nil {
			in.Emails = append(in.Emails, *e)
		}
	}
	for _, ph := range []*string{p.Phone, p.AltPhone} {
		if ph != nil {
			in.Phones = append(in.Phones, *ph)
		}
	}
	if p.LinkedinURL != nil {
		in.LinkedinURL = *p.LinkedinURL
	}
	return in
}

// toReview puts the new candidate and each of others (the same phone number,
// another name) on the list to review, once, audited with ids only.
func (s *Service) toReview(ctx context.Context, tx pgx.Tx, newID string, others []string, via string) error {
	for _, other := range others {
		if _, err := s.flagPair(ctx, tx, newID, other, samePhone, via); err != nil {
			return err
		}
	}
	return nil
}

// Why a pair is on the list to review.
const (
	samePhone = "same_phone"
	sameEmail = "same_email" // an archive's: the new candidate is without it
)

// flagPair puts one pair on the list; false when it is there, or five are
// with that one for the same (a shared number or address, not a duplicate).
func (s *Service) flagPair(ctx context.Context, tx pgx.Tx, newID, other, reason, via string) (bool, error) {
	n, err := store.New(tx).AddDuplicateReview(ctx, store.AddDuplicateReviewParams{CandidateID: newID, OtherID: other, Reason: reason, Via: via})
	if err != nil || n == 0 {
		return false, err
	}
	return true, audit.Record(ctx, tx, audit.Entry{
		Action: "candidate.duplicate_flagged", EntityType: "candidate", EntityID: newID,
		Changes: map[string]any{"otherId": other, "reason": reason, "via": via},
	})
}

// joinedEntry is the audit entry for someone coming in who was keepID
// already: by what, which way in, and more (ids and field names only).
func joinedEntry(keepID, by, via string, more map[string]any) audit.Entry {
	changes := map[string]any{"by": by, "via": via}
	for k, v := range more {
		changes[k] = v
	}
	return audit.Entry{Action: "candidate.joined", EntityType: "candidate", EntityID: keepID, Changes: changes}
}
