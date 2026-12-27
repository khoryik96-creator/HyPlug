package leads

// Whom one candidate can be pitched to (1.280.0), asked of Bola ("who can I
// pitch Dana to?"): the companies with an open ad they fit well, and those
// they were pitched to lately.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const (
	hiringFor   = 30 * 24 * time.Hour // how long ago an ad was first seen, at most
	hiringRead  = 40                  // ads they fit, looked at
	hiringShown = 5                   // companies given
	pitchesRead = 10                  // companies they were pitched to, given
)

// Hiring is a company that is hiring someone like a candidate, by its ad.
type Hiring struct {
	LeadID, Title, CompanyName, Place, Ad string
	Client                                bool // the agency counts the company as a client
	PostedDays                            *int // how many days ago the ad was posted; nil: it does not say
}

// PitchedTo is a company a candidate was pitched to, and for which ad of its.
type PitchedTo struct {
	Title, CompanyName string
	At                 time.Time
}

// MayPitch says whether a user may pitch candidates to companies.
func (m *Module) MayPitch(p authz.Principal) bool { return m.service.pitch != nil && mayPitch(p) }

// HiringFor returns the companies that are hiring someone like a candidate,
// clients first, then where they fit best (one ad a company, none they
// cannot be pitched to), and those they were pitched to lately. ok is false
// when p may not pitch, may not see them, or they withdrew consent.
func (m *Module) HiringFor(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (hiring []Hiring, pitched []PitchedTo, ok bool, err error) {
	s := m.service
	if !m.MayPitch(p) {
		return nil, nil, false, nil
	}
	briefs, err := s.candidates.Briefs(ctx, tx, []string{candidateID})
	if _, ok = briefs[candidateID]; err != nil || !ok {
		return nil, nil, false, err
	}
	q := store.New(tx)
	done, err := q.PitchesOfCandidate(ctx, store.PitchesOfCandidateParams{CandidateID: candidateID, Since: pitchedLately(), RowLimit: pitchesRead})
	if err != nil {
		return nil, nil, false, err
	}
	for _, d := range done {
		pitched = append(pitched, PitchedTo{Title: d.Title, CompanyName: d.CompanyName, At: d.PitchedAt})
	}
	rows, err := q.LeadsFittingCandidate(ctx, store.LeadsFittingCandidateParams{CandidateID: candidateID, Since: time.Now().Add(-hiringFor), RowLimit: hiringRead})
	if err != nil {
		return nil, nil, false, err
	}
	fit := make([]store.JobLead, len(rows))
	who := make(map[string][]string, len(rows))
	for i, r := range rows {
		fit[i], who[r.JobLead.ID] = r.JobLead, []string{candidateID}
	}
	if err := s.inHyPlug(ctx, tx, fit); err != nil {
		return nil, nil, false, err
	}
	worth, err := s.worthPitching(ctx, tx, fit, who)
	if err != nil {
		return nil, nil, false, err
	}
	hiring, err = s.hiring(ctx, tx, fit, worth)
	return hiring, pitched, true, err
}

// hiring is the companies of those of these ads (best first) worth pitching to.
func (s *Service) hiring(ctx context.Context, tx pgx.Tx, fit []store.JobLead, worth map[string][]string) ([]Hiring, error) {
	var views []*LeadView
	companies := map[string]bool{}
	for _, l := range fit {
		if len(worth[l.ID]) == 0 || l.CompanyKey != nil && companies[*l.CompanyKey] {
			continue
		}
		if l.CompanyKey != nil {
			companies[*l.CompanyKey] = true
		}
		views = append(views, &LeadView{Lead: l})
	}
	if err := s.withSignals(ctx, tx, views); err != nil {
		return nil, err
	}
	client := func(v *LeadView) bool { return v.Signals != nil && v.Signals.Client }
	slices.SortStableFunc(views, func(a, b *LeadView) int {
		switch {
		case client(a) == client(b):
			return 0
		case client(a):
			return -1
		}
		return 1
	})
	var out []Hiring
	for _, v := range views[:min(len(views), hiringShown)] {
		ad, err := store.New(tx).LeadForPeople(ctx, v.Lead.ID)
		if err != nil {
			return nil, err
		}
		h := Hiring{LeadID: v.Lead.ID, Title: ad.Title, CompanyName: ad.CompanyName, Ad: ad.Ad, Client: client(v)}
		if ad.Location != nil {
			h.Place = *ad.Location
		}
		if v.Lead.PostedAt != nil && v.Signals != nil {
			h.PostedDays = v.Signals.OpenDays
		}
		out = append(out, h)
	}
	return out, nil
}
