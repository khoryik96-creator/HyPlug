package jobadder

// The archive's list (1.205.0): its people not brought into HyPlug yet,
// everyone or those a search finds, each with who they already are in HyPlug
// by the one duplicate check's rules (asked of the candidates module a page
// at a time: three queries a page, never one a person) and how many other
// JobAdder records are them. Kept to those not in HyPlug yet, those in
// HyPlug already or the possible matches, the archive is read a page at a
// time until enough are found, at most maxScan people a request: next says
// where to go on.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// What the list shows.
const (
	ShowAll      = "all"
	ShowNew      = "new"       // not in HyPlug yet: no one matches
	ShowInHyPlug = "in_hyplug" // the same email or LinkedIn, or phone and name
	ShowPossible = "possible"  // the same email, LinkedIn or phone, another name
)

// listScan is how many archive people one request of the list reads at most.
const listScan = 2000

// scanPage is how many it reads at a time, kept to a filter.
const scanPage = 200

// Shown is an archive person in the list.
type Shown struct {
	Found
	InHyPlug *Match // nil: no one in HyPlug matches
	Alike    int    // other JobAdder records that are them
}

// keyed is an archive person with what tells who they are.
type keyed struct {
	id, jobadderID, first, last                string
	email, phone, mobile                       *string
	emailKey, linkedinKey, phoneKey, mobileKey *string
	title, employer, candidateID               *string
	lastActive                                 *time.Time
	cvName                                     *string // the name their résumé fixed, as accepted (the CV check, 1.206.0)
	cvEmail, cvPhone                           *string // the email and phone their résumé filled, as accepted
}

func (k keyed) found() Found {
	phone := k.mobile
	if phone == nil {
		phone = k.phone
	}
	f := Found{ID: k.id, JobadderID: k.jobadderID, FullName: Person{FirstName: k.first, LastName: k.last}.FullName(k.jobadderID),
		Email: k.email, Phone: phone, Title: k.title, Employer: k.employer, LastActive: k.lastActive, CandidateID: k.candidateID}
	if k.cvName != nil && *k.cvName != f.FullName { // shown by their CV's name, JobAdder's beside it
		jobAdders := f.FullName
		f.FullName, f.JobAdderName = *k.cvName, &jobAdders
	}
	return f
}

func (k keyed) looking() Looking {
	l := Looking{Name: knownName(k.first + " " + k.last)}
	if k.cvName != nil { // the name they will be brought in by
		l.Name = knownName(*k.cvName)
	}
	// The email and phones they will be brought in with (Accepted.Apply).
	if email := k.email; k.cvEmail != nil || email != nil {
		if k.cvEmail != nil {
			email = k.cvEmail
		}
		l.Emails = []string{*email}
	}
	for _, ph := range []*string{k.mobile, k.phone} {
		if ph != nil {
			l.Phones = append(l.Phones, *ph)
		}
	}
	if k.cvPhone != nil && (k.mobile == nil || k.phone == nil) {
		l.Phones = append(l.Phones, *k.cvPhone)
	}
	if k.linkedinKey != nil {
		l.LinkedinProfile = *k.linkedinKey
	}
	return l
}

// List is a page of the archive's list (q "" for everyone), from after.
func (s *Service) List(ctx context.Context, p authz.Principal, q, show string, after, limit int) ([]Shown, *int, error) {
	var out []Shown
	var next *int
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, next, err = s.list(ctx, tx, q, show, after, limit, listScan)
		return err
	})
	return out, next, err
}

// list reads the archive from after until limit are kept or scan are read.
func (s *Service) list(ctx context.Context, tx pgx.Tx, q, show string, after, limit, scan int) ([]Shown, *int, error) {
	out := []Shown{}
	words, digits := SearchTerms(q)
	if q != "" && len(words) == 0 && digits == "" {
		return out, nil, nil
	}
	page := scanPage
	if show == ShowAll || show == "" {
		page = limit + 1
	}
	pos, read := after, 0
	for read < scan {
		rows, err := store.New(tx).ListJobadderPeople(ctx, store.ListJobadderPeopleParams{Words: nonNil(words), Digits: digits,
			RowOffset: int32(pos), RowLimit: int32(min(page, scan-read))}) //nolint:gosec // bounded by the contract
		if err != nil {
			return nil, nil, err
		}
		people := make([]keyed, len(rows))
		for i, r := range rows {
			people[i] = keyed{id: r.ID, jobadderID: r.JobadderID, first: r.FirstName, last: r.LastName, email: r.Email, phone: r.Phone,
				mobile: r.Mobile, emailKey: r.EmailKey, linkedinKey: r.LinkedinKey, phoneKey: r.PhoneKey, mobileKey: r.MobileKey,
				title: r.CurrentTitle, employer: r.CurrentEmployer, lastActive: r.LastActiveAt, cvName: r.CvName, candidateID: r.CandidateID}
		}
		listed, err := s.described(ctx, tx, people)
		if err != nil {
			return nil, nil, err
		}
		for i, l := range listed {
			if len(out) == limit { // one more is there: go on from it
				n := pos + i
				return out, &n, nil
			}
			if shown(show, l.InHyPlug) {
				out = append(out, l)
			}
		}
		pos, read = pos+len(rows), read+len(rows)
		if len(rows) < page { // the end
			return out, nil, nil
		}
	}
	return out, &pos, nil
}

// RecordsOf are the records someone in HyPlug came from (none: they did not
// come from JobAdder): what did not come along (older CVs, pay, the files of
// their notes) is found there.
func (s *Service) RecordsOf(ctx context.Context, p authz.Principal, candidateID string) ([]Shown, error) {
	out := []Shown{}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		ids, err := q.JobadderPeopleOfCandidate(ctx, candidateID)
		if err != nil || len(ids) == 0 {
			return err
		}
		rows, err := q.JobadderPeopleKeys(ctx, ids)
		for _, r := range rows {
			out = append(out, Shown{Found: keyed{id: r.ID, jobadderID: r.JobadderID, first: r.FirstName, last: r.LastName, email: r.Email, phone: r.Phone,
				mobile: r.Mobile, title: r.CurrentTitle, employer: r.CurrentEmployer, lastActive: r.LastActiveAt, candidateID: r.CandidateID}.found()})
		}
		return err
	})
	return out, err
}

// shown says whether the list's filter keeps someone.
func shown(show string, m *Match) bool {
	switch show {
	case ShowNew:
		return m == nil
	case ShowInHyPlug:
		return m != nil && !m.Possible
	case ShowPossible:
		return m != nil && m.Possible
	}
	return true
}

// described is each of people with who they are in HyPlug and how many
// other JobAdder records are them.
func (s *Service) described(ctx context.Context, tx pgx.Tx, people []keyed) ([]Shown, error) {
	out := make([]Shown, len(people))
	if len(people) == 0 {
		return out, nil
	}
	if err := s.withCV(ctx, tx, people); err != nil {
		return nil, err
	}
	looking := make([]Looking, len(people))
	for i, k := range people {
		looking[i] = k.looking()
	}
	matches, err := s.deps.Candidates.InHyPlug(ctx, tx, looking)
	if err != nil {
		return nil, err
	}
	alike, err := s.alike(ctx, tx, people)
	if err != nil {
		return nil, err
	}
	for i, k := range people {
		out[i] = Shown{Found: k.found(), Alike: len(alike[k.id])}
		if i < len(matches) && matches[i].CandidateID != "" {
			m := matches[i]
			out[i].InHyPlug = &m
		}
	}
	return out, nil
}

// withCV puts in each of people the name, email and phone their résumé
// fixed, as accepted (the CV check, 1.206.0): their bring-in uses them, so
// who they already are in HyPlug is checked with them too (one query).
func (s *Service) withCV(ctx context.Context, tx pgx.Tx, people []keyed) error {
	ids := make([]string, len(people))
	at := make(map[string]int, len(people))
	for i, k := range people {
		ids[i], at[k.id] = k.id, i
	}
	rows, err := store.New(tx).AcceptedJobadderCvContacts(ctx, ids)
	if err != nil {
		return err
	}
	for _, r := range rows {
		k := &people[at[r.PersonID]]
		v := r.CvValue
		switch r.Field {
		case FieldName:
			k.cvName = &v
		case FieldEmail:
			k.cvEmail = &v
		case FieldPhone:
			k.cvPhone = &v
		}
	}
	return nil
}
