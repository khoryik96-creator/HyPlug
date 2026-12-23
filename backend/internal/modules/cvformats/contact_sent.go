package cvformats

// Where a formatted CV that shows contact details went out from HyPlug: on
// client links, and attached to emails to someone other than the candidate or
// a colleague. Looked up when it is found, again when a clean file takes its
// place (a client may have opened the link meanwhile), and, for one a person
// has to see to, each time the list is read.

import (
	"cmp"
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// SentCV is once that a CV went out from HyPlug: on a client link, or
// attached to an email.
type SentCV struct {
	How      string     `json:"how"` // link or email
	At       time.Time  `json:"at"`
	To       string     `json:"to"` // the client's name, or the address
	OpenedAt *time.Time `json:"openedAt,omitempty"`
	By       string     `json:"by"` // the user who sent it
	// Addresses are everyone an email went to: one only to the candidate or
	// colleagues did not go to a client. MadeAt is when it was written.
	Addresses []string  `json:"-"`
	MadeAt    time.Time `json:"-"`
}

// Sent knows where CVs went out from HyPlug (shortlists and emails modules).
type Sent interface {
	// SentOut is every time some CVs did, by the CV's id: on any client link,
	// and on emails since a moment, found by its files' bytes and by its PDF
	// copy's name while it was the candidate's.
	SentOut(ctx context.Context, tx pgx.Tx, cvs []MadeCV, emailedSince time.Time) (map[string][]SentCV, error)
	// ReplaceCV puts a cleaned CV in the old one's place on client links.
	ReplaceCV(ctx context.Context, tx pgx.Tx, fromID, toID string) error
}

// KnowSentWith gives the module where CVs went (wired after both exist).
func (m *Module) KnowSentWith(s Sent) { m.svc.sent = s }

// sentToClients is where some CVs went out, by the CV's id: not to the
// candidate themselves, nor to a colleague.
func (s *Service) sentToClients(ctx context.Context, tx pgx.Tx, tenantID string, cvs []MadeCV, emailedSince time.Time) (map[string][]SentCV, error) {
	all, err := s.sent.SentOut(ctx, tx, cvs, emailedSince)
	if err != nil || len(all) == 0 {
		return nil, err
	}
	colleague, err := s.deps.Users.AgencyAddress(ctx, tx) // not what a template says: a client's address may be on one
	if err != nil {
		return nil, err
	}
	out := map[string][]SentCV{}
	for _, cv := range cvs {
		var theirs []string // the candidate's own addresses, asked for once an email has the CV
		for _, one := range all[cv.ID] {
			if one.How == "email" {
				if theirs == nil {
					_, reach, err := s.whoseCV(ctx, tx, tenantID, cv.CandidateID)
					if err != nil {
						return nil, err
					}
					theirs = []string{""}
					if reach != nil {
						theirs = strings.Split(strings.ToLower(reach.Email), ", ")
					}
				}
				outside := slices.DeleteFunc(slices.Clone(one.Addresses), func(a string) bool {
					return colleague(a) || slices.Contains(theirs, strings.ToLower(strings.TrimSpace(a)))
				})
				if len(outside) == 0 {
					continue
				}
				one.To = cmp.Or(one.To, strings.Join(outside, ", "))
			}
			if one.OpenedAt != nil && cv.BinnedAt != nil && one.OpenedAt.After(*cv.BinnedAt) {
				one.OpenedAt = nil // the CV was off the link by then
			}
			out[cv.ID] = append(out[cv.ID], one)
		}
	}
	return out, nil
}

// sentByNow brings where the CVs of some leaks went up to date, for those a
// clean file has not taken the place of: a link made or opened since they
// were found, an email since. The links and emails are read as HyPlug itself:
// a colleague's email, which the user may not open, went out all the same.
func (s *Service) sentByNow(ctx context.Context, tx pgx.Tx, tenantID string, leaks []ContactLeak) error {
	var ids []string
	first := time.Now()
	for _, l := range leaks {
		if l.Status != api.CvContactLeakStatusCleaned {
			ids = append(ids, l.DocumentID)
			if l.FoundAt.Before(first) {
				first = l.FoundAt
			}
		}
	}
	if len(ids) == 0 {
		return nil
	}
	return database.AsSystem(ctx, tx, tenantID, func() error {
		cvs, err := s.deps.Files.FormattedCVs(ctx, tx, ids)
		if err != nil || len(cvs) == 0 {
			return err // one deleted for good stays as it was then (FormattedGoes)
		}
		now, err := s.sentToClients(ctx, tx, tenantID, cvs, first)
		if err != nil {
			return err
		}
		for i, l := range leaks {
			if l.Status != api.CvContactLeakStatusCleaned {
				leaks[i].Sent = broughtUpToDate(l.Sent, now[l.DocumentID], l.FoundAt)
			}
		}
		return nil
	})
}

// FormattedGoes keeps where a CV that shows contact details went by the time
// it is deleted for good, in the transaction that deletes it: its places on
// links go with it.
func (m *Module) FormattedGoes(ctx context.Context, tx pgx.Tx, documentID string) error {
	q := store.New(tx)
	row, err := q.ContactLeak(ctx, documentID)
	if database.IsNoRows(err) || (err == nil && row.DoneAt != nil) {
		return nil
	}
	if err != nil {
		return err
	}
	one := []ContactLeak{{DocumentID: documentID, Status: api.CvContactLeakStatus(row.Status), FoundAt: row.FoundAt}}
	if err := json.Unmarshal(row.Sent, &one[0].Sent); err != nil {
		return err
	}
	if err := m.svc.sentByNow(ctx, tx, row.TenantID, one); err != nil {
		return err
	}
	sent, err := asSent(one[0].Sent)
	if err != nil {
		return err
	}
	return q.SetContactLeakSent(ctx, store.SetContactLeakSentParams{DocumentID: documentID, Sent: sent})
}

// broughtUpToDate is where a CV had gone at a moment, with what is known now:
// each link as it is, and what was made or sent since. A link that is gone
// (its job deleted) stays as last known.
func broughtUpToDate(known, now []SentCV, at time.Time) []SentCV {
	out := slices.Clone(known)
	for _, one := range now {
		i := slices.IndexFunc(out, func(k SentCV) bool { return k.How == one.How && k.At.Equal(one.At) && k.By == one.By })
		switch {
		case i >= 0 && one.How == "link":
			out[i].OpenedAt = one.OpenedAt
		case i < 0 && (one.How == "link" || !one.MadeAt.Before(at)): // an older email is not another one
			out = append(out, one)
		}
	}
	slices.SortStableFunc(out, func(a, b SentCV) int {
		return cmp.Or(cmp.Compare(b.How, a.How), a.At.Compare(b.At)) // links, then emails
	})
	return out
}

// asSent is where a CV went, as it is kept: never null.
func asSent(sent []SentCV) ([]byte, error) { return json.Marshal(append([]SentCV{}, sent...)) }
