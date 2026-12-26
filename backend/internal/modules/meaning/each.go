package meaning

// How near candidates' CVs come to each thing of a list (a job's key
// requirements), read by itself as the lines of a job's description are.

import (
	"context"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/meaning/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// Each says how near each of these candidates' CVs comes to each thing of a
// list by meaning, in its order (1: the same): by the CV's passage nearest
// to it, in the caller's transaction. Left out: who has no CV read by the
// model that reads the list. reading: the list is being read, ask again in a
// moment (or first with nobody, to have it read for later).
func (m *Module) Each(ctx context.Context, tx pgx.Tx, p authz.Principal, list, among []string) (near map[string][]float64, reading bool, err error) {
	s := m.service
	lines := make([]string, 0, len(list)) // those there is something to read of, ...
	of := make([]int, 0, len(list))       // ... and which of the list each is
	for i, item := range list {
		if line := withoutMoney(redact.WithoutSalary(item)); line != "" {
			lines, of = append(lines, line), append(of, i)
		}
	}
	if len(lines) == 0 {
		return nil, false, nil
	}
	model, ok, err := s.reader(ctx, tx, p.TenantID)
	if err != nil || !ok {
		return nil, false, err
	}
	query, ready, err := s.readQuery(ctx, tx, p.TenantID, model, Ask{Body: strings.Join(lines, "\n"), eachLine: true})
	if err != nil || !ready || len(among) == 0 {
		return nil, err == nil && !ready, err
	}
	q := store.New(tx)
	readings, err := q.ReadOf(ctx, among)
	if err != nil {
		return nil, false, err
	}
	same := make([]string, 0, len(readings)) // vectors of another model mean nothing next to these
	for _, r := range readings {
		if Space(r.Model) == Space(model) {
			same = append(same, r.CandidateID)
		}
	}
	rows, err := q.NeedScores(ctx, store.NeedScoresParams{QueryID: query.ID, CandidateIds: same})
	if err != nil {
		return nil, false, err
	}
	near = make(map[string][]float64, len(same))
	for _, r := range rows {
		if int(r.Ordinal) >= len(of) {
			continue
		}
		if near[r.PCandidateID] == nil {
			near[r.PCandidateID] = make([]float64, len(list))
		}
		near[r.PCandidateID][of[r.Ordinal]] = float64(r.Sim)
	}
	return near, false, nil
}
