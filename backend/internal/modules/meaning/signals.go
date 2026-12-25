package meaning

// The numbers a candidate was compared with a job by, before the ranking
// weighs them: what the matching module learns the AI's scores from. NaN
// when there was nothing to compare.

import (
	"context"
	"math"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/meaning/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// Signals are one candidate's comparisons with a job.
type Signals struct {
	Read    bool    // they (and their titles) have been read by meaning
	Role    float64 // their title that matches best, its age and level counted
	RoleNow float64 // the title of their job now (or their latest)
	Met     float64 // the job's needs against their CV, on average
	NeedMin float64 // ... the need met least
	NeedMax float64 // ... and the one met best
	Profile float64 // their profile as a whole
	Passage float64 // their CV's nearest passage
	Another bool    // their best title is in another field
	Same    bool    // ... or in the job's own
}

// SignalsOf reads them from what was compared.
func SignalsOf(q Query, e Evidence, scored Scored) Signals {
	none := math.NaN()
	s := Signals{Read: e.Read, Role: none, RoleNow: none, Met: none, NeedMin: none, NeedMax: none, Profile: none, Passage: none}
	if !e.Read {
		return s
	}
	s.Profile = e.Profile
	if e.Passage != "" {
		s.Passage = e.PassageWhole
	}
	if q.HasRole && len(e.Roles) > 0 {
		s.Role = scored.RoleScore
		now := latest(e.Roles)
		s.RoleNow = math.Max(now.Field, now.Work)
		if best := scored.Role; best != nil && best.Family != nil && q.Family != "" {
			s.Another, s.Same = q.InAnotherField(best.Family), *best.Family == q.Family
		}
	}
	if q.Needs > 0 && len(e.Needs) > 0 {
		s.Met = NeedsMet(q, e)
		s.NeedMin, s.NeedMax = e.Needs[0], e.Needs[0]
		for _, n := range e.Needs {
			s.NeedMin, s.NeedMax = math.Min(s.NeedMin, n), math.Max(s.NeedMax, n)
		}
	}
	return s
}

// latest is their job now (the one matching best, when they have several),
// else the one that ended last; a past job with no known end only when
// nothing else is known.
func latest(roles []RoleSim) RoleSim {
	when := func(r RoleSim) int {
		switch {
		case r.Now:
			return math.MaxInt
		case r.EndYear != nil:
			return *r.EndYear
		}
		return 0
	}
	best := roles[0]
	for _, r := range roles[1:] {
		if a, b := when(r), when(best); a > b || (a == b && math.Max(r.Field, r.Work) > math.Max(best.Field, best.Work)) {
			best = r
		}
	}
	return best
}

// Near is how near each of these candidates' profiles is to a text (1: the
// same), of those read by the model that reads the text, in the caller's
// transaction. reading: the text is being read, ask again in a moment.
func (m *Module) Near(ctx context.Context, tx pgx.Tx, p authz.Principal, text string, among []string) (near map[string]float64, reading bool, err error) {
	s := m.service
	if text = withoutMoney(redact.WithoutSalary(text)); strings.TrimSpace(text) == "" || len(among) == 0 {
		return nil, false, nil
	}
	sweep, err := s.ensureRunning(ctx, tx, p.TenantID)
	if err != nil || (sweep.UnavailableUntil != nil && sweep.UnavailableUntil.After(s.now())) {
		return nil, false, err
	}
	model := ""
	if sweep.Model != nil {
		model = *sweep.Model
	}
	query, ready, err := s.readQuery(ctx, tx, p.TenantID, model, Ask{Body: text})
	if err != nil || !ready {
		return nil, err == nil, err
	}
	rows, err := store.New(tx).ProfileScores(ctx, store.ProfileScoresParams{QueryID: query.ID, CandidateIds: among})
	if err != nil {
		return nil, false, err
	}
	near = make(map[string]float64, len(rows))
	for _, r := range rows {
		if Space(r.Model) == Space(model) && r.Sim != 0 { // 0: nothing of theirs to compare
			near[r.MCandidateID] = float64(r.Sim)
		}
	}
	return near, false, nil
}
