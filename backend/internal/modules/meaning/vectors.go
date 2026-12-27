package meaning

// How the model reads a job and people, as numbers: the matching module
// learns from them which jobs, and which people, are alike.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/meaning/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Vectors are a job (its title and description) and these candidates as the
// model reads them, in the caller's transaction: the product of two says how
// alike they are (1: the same). whole is empty while the job is being read
// (ask again in a moment); a candidate not read by the same model is left out.
func (m *Module) Vectors(ctx context.Context, tx pgx.Tx, p authz.Principal, title, body string, among []string) (whole []float32, people map[string][]float32, err error) {
	s := m.service
	model, ok, err := s.reader(ctx, tx, p.TenantID)
	if err != nil || !ok {
		return nil, nil, err
	}
	query, ready, err := s.readQuery(ctx, tx, p.TenantID, model, Ask{Title: title, Body: body}.cleaned())
	if err != nil || !ready {
		return nil, nil, err
	}
	q := store.New(tx)
	if whole, err = q.QueryWhole(ctx, query.ID); err != nil || len(among) == 0 {
		return whole, nil, err
	}
	rows, err := q.ProfileVectors(ctx, among)
	if err != nil {
		return nil, nil, err
	}
	people = make(map[string][]float32, len(rows))
	for _, r := range rows {
		if Space(r.Model) == Space(model) {
			people[r.CandidateID] = r.Profile
		}
	}
	return whole, people, nil
}

// Along is how far each of these candidates lies along a direction among
// the numbers of a model (its Space), in the caller's transaction: the
// product of the two. Those read by another model are left out.
func (m *Module) Along(ctx context.Context, tx pgx.Tx, space string, direction []float32, among []string) (map[string]float64, error) {
	if len(direction) == 0 || len(among) == 0 {
		return map[string]float64{}, nil
	}
	rows, err := store.New(tx).ProfilesAlong(ctx, store.ProfilesAlongParams{Direction: vector(direction), CandidateIds: among})
	if err != nil {
		return nil, err
	}
	out := make(map[string]float64, len(rows))
	for _, r := range rows {
		if Space(r.Model) == space {
			out[r.MCandidateID] = float64(r.Along)
		}
	}
	return out, nil
}

// reader is the model that reads the company's candidates (started when it
// is not); false while the server has none.
func (s *Service) reader(ctx context.Context, tx pgx.Tx, tenantID string) (model string, ok bool, err error) {
	sweep, err := s.ensureRunning(ctx, tx, tenantID)
	if err != nil || (sweep.UnavailableUntil != nil && sweep.UnavailableUntil.After(s.now())) {
		return "", false, err
	}
	if sweep.Model != nil {
		model = *sweep.Model
	}
	return model, true, nil
}
