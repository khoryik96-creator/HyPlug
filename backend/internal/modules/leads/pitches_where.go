package leads

// Whom one candidate can be pitched to (1.281.0), asked of Bola ("who can I
// pitch Dana to?"): the companies with an open ad they fit well, whoever
// fits it better, and those they were pitched to lately.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const (
	hiringFor   = 30 * 24 * time.Hour // how long ago an ad was first seen, at most
	hiringRead  = 200                 // open ads read, those with a title like theirs first
	hiringFit   = 120                 // of them (other agencies' aside), compared with the candidate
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

// PitchesOpen is whom a candidate can be pitched to.
type PitchesOpen struct {
	Off     api.LeadPitchState // placed or not looking: pitched to nobody ("": they can be)
	Hiring  []Hiring           // the companies hiring someone like them, clients first, then where they fit best
	Pitched []PitchedTo        // whom they were pitched to lately, the last first: not again
	Reading int                // open ads HyPlug is still reading: more may turn up in a moment
	Unread  bool               // the candidate could not be compared with the ads yet
}

// MayPitch says whether a user may pitch candidates to companies.
func (m *Module) MayPitch(p authz.Principal) bool {
	return m.service.pitch != nil && m.service.people != nil && mayPitch(p)
}

// HiringFor returns whom a candidate can be pitched to now, one ad a
// company. ok is false when p may not pitch, may not see them, or they
// withdrew consent.
func (m *Module) HiringFor(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (out PitchesOpen, ok bool, err error) {
	s := m.service
	if !m.MayPitch(p) {
		return out, false, nil
	}
	briefs, err := s.candidates.Briefs(ctx, tx, []string{candidateID})
	who, ok := briefs[candidateID]
	if err != nil || !ok {
		return out, false, err
	}
	q := store.New(tx)
	done, err := q.PitchesOfCandidate(ctx, store.PitchesOfCandidateParams{CandidateID: candidateID, Since: pitchedLately(), RowLimit: pitchesRead})
	if err != nil {
		return out, false, err
	}
	for _, d := range done {
		out.Pitched = append(out.Pitched, PitchedTo{Title: d.Title, CompanyName: d.CompanyName, At: d.PitchedAt})
	}
	standing, err := s.pitch.Standings(ctx, tx, []PitchTo{{Candidates: []string{candidateID}}})
	if err != nil {
		return out, false, err
	}
	switch st := standing[""][candidateID]; {
	case st.Placed:
		out.Off = api.LeadPitchStatePlaced
		return out, true, nil
	case st.NotLooking:
		out.Off = api.LeadPitchStateNotLooking
		return out, true, nil
	}
	title := ""
	if who.Title != nil {
		title = *who.Title
	}
	rows, err := q.OpenLeadsLike(ctx, store.OpenLeadsLikeParams{Since: time.Now().Add(-hiringFor), Title: title, RowLimit: hiringRead})
	if err != nil {
		return out, false, err
	}
	rows = slices.DeleteFunc(rows, func(r store.OpenLeadsLikeRow) bool { return IsAgency(r.JobLead.CompanyName) })
	rows = rows[:min(len(rows), hiringFit)]
	ads := make([]PeopleAd, len(rows))
	for i, r := range rows {
		ads[i] = peopleAd(r.JobLead.Title, r.Ad, r.JobLead.CompanyName, r.JobLead.Location)
	}
	fit, err := s.people.AdsFor(ctx, tx, p, candidateID, ads)
	if err != nil {
		return out, false, err
	}
	out.Reading, out.Unread = fit.Reading, fit.Unread
	leads := make([]store.JobLead, len(fit.Fits))
	for i, at := range fit.Fits {
		leads[i] = rows[at].JobLead
	}
	if leads, err = s.canPitch(ctx, tx, leads, candidateID); err != nil {
		return out, false, err
	}
	text := make(map[string]string, len(rows))
	for _, r := range rows {
		text[r.JobLead.ID] = r.Ad
	}
	out.Hiring, err = s.hiring(ctx, tx, leads, text)
	return out, true, err
}

// canPitch is those of these leads a candidate can be pitched for as things stand now.
func (s *Service) canPitch(ctx context.Context, tx pgx.Tx, leads []store.JobLead, candidateID string) ([]store.JobLead, error) {
	if err := s.inHyPlug(ctx, tx, leads); err != nil {
		return nil, err
	}
	who := make(map[string][]string, len(leads))
	for _, l := range leads {
		who[l.ID] = []string{candidateID}
	}
	worth, err := s.worthPitching(ctx, tx, leads, who)
	return slices.DeleteFunc(leads, func(l store.JobLead) bool { return len(worth[l.ID]) == 0 }), err
}

// hiring is the companies of these leads (best first), one lead each,
// clients first; text is each one's ad.
func (s *Service) hiring(ctx context.Context, tx pgx.Tx, leads []store.JobLead, text map[string]string) ([]Hiring, error) {
	var views []*LeadView
	companies := map[string]bool{}
	for _, l := range leads {
		if l.CompanyKey != nil {
			if companies[*l.CompanyKey] {
				continue
			}
			companies[*l.CompanyKey] = true
		}
		views = append(views, &LeadView{Lead: l})
	}
	if err := s.withSignals(ctx, tx, views); err != nil {
		return nil, err
	}
	out := make([]Hiring, len(views))
	for i, v := range views {
		h := Hiring{LeadID: v.Lead.ID, Title: v.Lead.Title, CompanyName: v.Lead.CompanyName, Ad: text[v.Lead.ID]}
		if v.Lead.Location != nil {
			h.Place = *v.Lead.Location
		}
		if v.Signals != nil {
			h.Client = v.Signals.Client
			if v.Lead.PostedAt != nil {
				h.PostedDays = v.Signals.OpenDays
			}
		}
		out[i] = h
	}
	slices.SortStableFunc(out, func(a, b Hiring) int {
		switch {
		case a.Client == b.Client:
			return 0
		case a.Client:
			return -1
		}
		return 1
	})
	return out[:min(len(out), hiringShown)], nil
}
