package pipeline

// Several candidates put on a job at once (1.188.0): the chosen rows of the
// candidate list, or the possible candidates the AI said fit.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// put inserts an application and does what follows an addition (the audit
// entry, then the hooks, such as matching's score). existed is true, with
// nothing written, when the candidate is on the job already.
func (s *Service) put(ctx context.Context, tx pgx.Tx, tenantID, jobID, candidateID, stage string, category *string) (store.Application, bool, error) {
	row, err := store.New(tx).InsertApplication(ctx, store.InsertApplicationParams{JobOrderID: jobID, CandidateID: candidateID, Stage: stage, Category: category})
	if database.IsNoRows(err) {
		return row, true, nil
	}
	if err != nil {
		return row, false, err
	}
	if err := audit.Record(ctx, tx, audit.Entry{
		Action: "application.created", EntityType: "application", EntityID: row.ID,
		Changes: map[string]any{"jobId": jobID, "candidateId": candidateID, "stage": stage},
	}); err != nil {
		return row, false, err
	}
	return row, false, s.added(ctx, tx, tenantID, OnJob{ID: row.ID, CandidateID: candidateID, Stage: stage}, jobID)
}

// Batch is what adding several candidates to a job did, candidate by
// candidate (each list in the order sent).
type Batch struct {
	Added, AlreadyOn, NotFound []string
}

// AddMany puts candidates on a job at its first stage (applied), each as Add
// does, in one transaction. Those on the job already are left as they are,
// and those that do not exist or the caller may not see are skipped: the
// result says which.
func (s *Service) AddMany(ctx context.Context, p authz.Principal, jobID string, candidateIDs []string) (Batch, error) {
	var out Batch
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		out = Batch{Added: []string{}, AlreadyOn: []string{}, NotFound: []string{}}
		if err := s.requireJob(ctx, tx, jobID); err != nil {
			return err
		}
		category, err := s.appCategory(ctx, tx, jobID, Applied, nil)
		if err != nil {
			return err
		}
		sent := uniq(candidateIDs)
		// Put on in one order whatever the order sent: two additions to the job at
		// once then wait for each other, instead of each holding a candidate the
		// other is waiting for (a deadlock, which would fail one of them).
		inOrder := slices.Sorted(slices.Values(sent))
		outcome := make(map[string]*[]string, len(sent))
		for _, id := range inOrder {
			ok, err := s.candidates.Exists(ctx, tx, id)
			if err != nil {
				return err
			}
			if !ok {
				outcome[id] = &out.NotFound
				continue
			}
			_, existed, err := s.put(ctx, tx, p.TenantID, jobID, id, Applied, category)
			switch {
			case err != nil:
				return err
			case existed:
				outcome[id] = &out.AlreadyOn
			default:
				outcome[id] = &out.Added
			}
		}
		for _, id := range sent { // each list in the order sent
			*outcome[id] = append(*outcome[id], id)
		}
		return nil
	})
	return out, err
}

// uniq is ids in order, each once.
func uniq(ids []string) []string {
	seen := make(map[string]bool, len(ids))
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}
