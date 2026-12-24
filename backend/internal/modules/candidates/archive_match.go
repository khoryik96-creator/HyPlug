package candidates

// Who people kept in an archive (JobAdder's) already are in HyPlug
// (1.205.0), before anyone brings them in: the one duplicate check's rules,
// a page of them at a time (three queries, whatever the page's size). The
// same email (either of a candidate's two) or LinkedIn profile is the same
// person unless the name is clearly another; the same phone number is when
// the names agree. Any of them with another name is only a possible match.
// Only candidates the user may see are named (row-level security); nothing is
// locked or written.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
)

// Looking is someone of an archive, as the check reads them.
type Looking struct {
	Name            string   // as far as it is a person's ("" not)
	Emails          []string // any case
	Phones          []string // any common format; read in the agency's country
	LinkedinProfile string   // app_linkedin_profile's key ("" none)
}

// ArchiveMatch is the candidate someone already is (ID "" for no one).
type ArchiveMatch struct {
	ID, Name string
	By       string // ByEmail, ByLinkedin or ByPhone
	Possible bool   // they have another name
}

type known struct{ id, first, last string }

// ArchiveMatches says who each of people already is, in the caller's
// transaction (the user's: only candidates they may see).
func (m *Module) ArchiveMatches(ctx context.Context, tx pgx.Tx, people []Looking) ([]ArchiveMatch, error) {
	s := m.service
	out := make([]ArchiveMatch, len(people))
	var emails, phones, profiles []string
	for _, p := range people {
		emails = append(emails, lowerEmails(p.Emails)...)
		phones = append(phones, s.readPhones(p.Phones)...)
		if p.LinkedinProfile != "" {
			profiles = append(profiles, p.LinkedinProfile)
		}
	}
	q := store.New(tx)
	byEmail, byProfile, byPhone := map[string]known{}, map[string]known{}, map[string][]known{}
	if len(emails) > 0 {
		rows, err := q.CandidatesWithAnyEmail(ctx, emails)
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			k := known{r.ID, r.FirstName, r.LastName}
			for _, e := range []*string{r.AltEmail, r.Email} { // their own email first
				if e != nil {
					byEmail[*e] = k
				}
			}
		}
	}
	if len(profiles) > 0 {
		rows, err := q.CandidatesWithAnyLinkedin(ctx, profiles)
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			if _, ok := byProfile[r.Profile]; !ok {
				byProfile[r.Profile] = known{r.ID, r.FirstName, r.LastName}
			}
		}
	}
	if len(phones) > 0 {
		rows, err := q.CandidatesWithAnyPhone(ctx, phones)
		if err != nil {
			return nil, err
		}
		for _, r := range rows {
			k := known{r.ID, r.FirstName, r.LastName}
			for _, ph := range []*string{r.Phone, r.AltPhone} {
				if ph != nil && !slices.ContainsFunc(byPhone[*ph], func(o known) bool { return o.id == k.id }) {
					byPhone[*ph] = append(byPhone[*ph], k)
				}
			}
		}
	}
	for i, p := range people {
		out[i] = s.archiveMatch(p, byEmail, byProfile, byPhone)
	}
	return out, nil
}

// archiveMatch is who one person is, by the rules' order (whoArchived):
// email, LinkedIn, phone; else whoever has one of them and another name
// (possible).
func (s *Service) archiveMatch(p Looking, byEmail, byProfile map[string]known, byPhone map[string][]known) ArchiveMatch {
	var possible ArchiveMatch
	is := func(k known, by string) (ArchiveMatch, bool) {
		m := ArchiveMatch{ID: k.id, Name: FullName(Profile{FirstName: k.first, LastName: k.last}), By: by}
		if theirs := knownAs(k.first, k.last); SameName(p.Name, theirs) || (by != ByPhone && !AnotherName(p.Name, theirs)) {
			return m, true
		}
		if possible.ID == "" {
			possible = m
			possible.Possible = true
		}
		return m, false
	}
	for _, e := range lowerEmails(p.Emails) {
		if k, ok := byEmail[e]; ok {
			if m, ok := is(k, ByEmail); ok {
				return m
			}
		}
	}
	if k, ok := byProfile[p.LinkedinProfile]; ok && p.LinkedinProfile != "" {
		if m, ok := is(k, ByLinkedin); ok {
			return m
		}
	}
	for _, ph := range s.readPhones(p.Phones) {
		for _, k := range byPhone[ph] {
			if m, ok := is(k, ByPhone); ok {
				return m
			}
		}
	}
	return possible
}
