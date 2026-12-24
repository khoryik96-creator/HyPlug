package jobadder

// JobAdder's own duplicates (1.205.0): one person kept twice in JobAdder,
// under two ids. The duplicate check's rules, among the archive's people:
// the same email (any case) or LinkedIn profile and no clearly different
// name (a family's address, an office's or a made-up one is shared), or the
// same phone (its last nine digits) and names that agree as the check reads
// them. Found a page at a time (one query), whether brought into HyPlug or not.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// Alike is another JobAdder record of the same person.
type Alike struct {
	ID, JobadderID, FullName string
	By                       string  // email, linkedin or phone
	CandidateID              *string // brought into HyPlug as this candidate
}

type keyedAlike struct {
	first, last                                string
	emailKey, linkedinKey, phoneKey, mobileKey *string
}

// alike is each of people's other JobAdder records (by id).
func (s *Service) alike(ctx context.Context, tx pgx.Tx, people []keyed) (map[string][]Alike, error) {
	var emails, linkedins, phones []string
	for _, k := range people {
		for _, v := range []struct {
			to  *[]string
			key *string
		}{{&emails, k.emailKey}, {&linkedins, k.linkedinKey}, {&phones, k.phoneKey}, {&phones, k.mobileKey}} {
			if v.key != nil {
				*v.to = append(*v.to, *v.key)
			}
		}
	}
	out := map[string][]Alike{}
	if len(emails)+len(linkedins)+len(phones) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).JobadderPeopleAlike(ctx, store.JobadderPeopleAlikeParams{Emails: nonNil(emails), Linkedins: nonNil(linkedins),
		Phones: nonNil(phones)})
	if err != nil {
		return nil, err
	}
	for _, k := range people {
		mine := keyedAlike{first: k.first, last: k.last, emailKey: k.emailKey, linkedinKey: k.linkedinKey, phoneKey: k.phoneKey, mobileKey: k.mobileKey}
		for _, r := range rows {
			if r.ID == k.id {
				continue
			}
			theirs := keyedAlike{first: r.FirstName, last: r.LastName, emailKey: r.EmailKey, linkedinKey: r.LinkedinKey, phoneKey: r.PhoneKey, mobileKey: r.MobileKey}
			if by := s.sameOne(mine, theirs); by != "" {
				out[k.id] = append(out[k.id], Alike{ID: r.ID, JobadderID: r.JobadderID, By: by, CandidateID: r.CandidateID,
					FullName: Person{FirstName: r.FirstName, LastName: r.LastName}.FullName(r.JobadderID)})
			}
		}
	}
	return out, nil
}

// sameOne says by what two archive records are one person ("" not).
func (s *Service) sameOne(a, b keyedAlike) string {
	same := func(x, y *string) bool { return x != nil && y != nil && *x == *y }
	email, linkedin := same(a.emailKey, b.emailKey), same(a.linkedinKey, b.linkedinKey)
	phone := same(a.phoneKey, b.phoneKey) || same(a.phoneKey, b.mobileKey) || same(a.mobileKey, b.phoneKey) || same(a.mobileKey, b.mobileKey)
	if !email && !linkedin && !phone {
		return ""
	}
	nameA, nameB := knownName(a.first+" "+a.last), knownName(b.first+" "+b.last)
	another := s.deps.Candidates.AnotherName(nameA, nameB)
	switch {
	case email && !another:
		return "email"
	case linkedin && !another:
		return "linkedin"
	case phone && s.deps.Candidates.SameName(nameA, nameB):
		return "phone"
	}
	return ""
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
