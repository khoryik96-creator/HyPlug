package matching

// The candidates who fit a job ad that is not a job of ours (a hiring lead,
// leads module): found the way a job's possible candidates are (by meaning
// and by the ad's words, the same one ranking), leaving out those who
// withdrew consent.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Ad is a job ad: its title, its text, the employer and the place.
type Ad struct {
	Title, Text, CompanyName, Location string
}

// AdMatch is a candidate who fits an ad: why meaning found them (nil: found
// only by the ad's words), and where their CV has the ad's words ("" none).
type AdMatch struct {
	CandidateID string
	Why         *api.MeaningWhy
	Snippet     string
	Fits        bool // a strong or good match by meaning, at the ad's level (as those a job's owner is alerted about)
}

// AdFound is who fits an ad, best first, and how meaning read it (Status
// reading: ask again in a moment, those found by the ad's words meanwhile;
// unavailable: no meaning model on this server, by the words only).
type AdFound struct {
	Status  api.MeaningOutcomeStatus
	Matches []AdMatch
}

// ForAd finds the candidates who fit an ad, best first, at most limit, in
// the caller's transaction and as p may see them.
func (m *Module) ForAd(ctx context.Context, tx pgx.Tx, p authz.Principal, ad Ad, limit int) (AdFound, error) {
	return m.service.forAd(ctx, tx, p, ad, limit)
}

func (s *Service) forAd(ctx context.Context, tx pgx.Tx, p authz.Principal, ad Ad, limit int) (AdFound, error) {
	out := AdFound{Status: api.MeaningOutcomeStatusUnavailable}
	j := Job{Title: strings.TrimSpace(ad.Title), CompanyName: ad.CompanyName, Description: nonEmpty(ad.Text), Location: nonEmpty(ad.Location)}
	if j.Title == "" {
		return out, nil
	}
	list, err := s.ranked(ctx, tx, p, j, nil, 2*limit, byLikelyScore)
	if err != nil {
		return out, err
	}
	if s.deps.Meaning != nil {
		out.Status = list.found.Outcome.Status
	}
	snippet := map[string]string{}
	for _, h := range list.hits {
		snippet[h.CandidateID] = h.Snippet
	}
	for _, id := range list.ids {
		if len(out.Matches) == limit {
			break
		}
		if no, err := s.consentWithdrawn(ctx, tx, id); err != nil {
			return out, err
		} else if no {
			continue
		}
		m := AdMatch{CandidateID: id, Snippet: snippet[id]}
		if f, ok := list.why[id]; ok {
			m.Why = &f.Why
			level, _ := Guard(j.Title, trimmed(list.briefs[id].Title))
			m.Fits = !f.Below && goodFit(f.Why) && !farDown(level)
		}
		out.Matches = append(out.Matches, m)
	}
	return out, nil
}

func nonEmpty(s string) *string {
	if s = strings.TrimSpace(s); s == "" {
		return nil
	}
	return &s
}
