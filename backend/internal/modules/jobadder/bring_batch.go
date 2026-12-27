package jobadder

// Bulk Bring into HyPlug (1.205.0): up to 200 archive people at once, the
// ones chosen or the first the list's search and filter find. Each is
// brought in exactly as Bring into HyPlug brings one (the one duplicate
// check, their JobAdder duplicates with them), in a transaction of their
// own, as the user who started the batch: what their role may not do is
// refused for that person, with why, and the rest go on. The batch runs on
// the core job queue (a batch can take longer than a request); what
// happened to each person is kept as it goes, so its page shows progress,
// and a run cut short goes on where it stopped. A run takes at most
// batchSlice, then queues the rest as a job of its own (well inside a job's
// lease).

import (
	"context"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

const (
	batchMax   = 200             // people a batch brings in at most
	batchScan  = 10000           // archive people read to find them by search and filter
	batchSlice = 2 * time.Minute // one job's run (a job's lease is 5)
)

// Matching is the list's search and filter, for a batch of all it finds.
type Matching struct{ Q, Show string }

// BatchResult is what happened to one person of a batch.
type BatchResult struct {
	PersonID    string  `json:"personId"`
	Outcome     string  `json:"outcome"` // made, joined or refused
	CandidateID *string `json:"candidateId,omitempty"`
	Code        string  `json:"code,omitempty"`
	Message     string  `json:"message,omitempty"`
	FullName    string  `json:"-"`
}

// Batch is a bulk Bring into HyPlug's progress and result.
type Batch struct {
	ID, Status string
	Total      int
	Results    []BatchResult
	Error      *string
}

// StartBatch queues a batch of the people chosen (ids), or of the first
// batchMax the list's search and filter find (matching).
func (s *Service) StartBatch(ctx context.Context, p authz.Principal, ids []string, matching *Matching) (Batch, error) {
	if (len(ids) == 0) == (matching == nil) {
		var f apperr.FieldErrors
		f.Add("personIds", "Choose the people, or bring in all the search finds: one of the two.")
		return Batch{}, f.Err()
	}
	var out Batch
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := notWhileImporting(ctx, q); err != nil {
			return err
		}
		if matching != nil {
			found, _, err := s.list(ctx, tx, matching.Q, matching.Show, 0, batchMax, batchScan)
			if err != nil {
				return err
			}
			for _, f := range found {
				ids = append(ids, f.ID)
			}
		}
		rows, err := q.JobadderPeopleKeys(ctx, ids)
		if err != nil {
			return err
		}
		waiting := map[string]bool{}
		for _, r := range rows {
			waiting[r.ID] = r.CandidateID == nil
		}
		var chosen []string
		for _, id := range ids {
			if waiting[id] {
				chosen = append(chosen, id)
				waiting[id] = false // once
			}
		}
		if len(chosen) == 0 {
			return apperr.New(api.ErrorCodeJOBADDERNOTHINGTOBRING, "No one to bring in: they are all in HyPlug already, or none match.")
		}
		id, err := q.InsertJobadderBringBatch(ctx, store.InsertJobadderBringBatchParams{UserID: p.UserID, PersonIds: chosen})
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindJobadderBringBatch, api.JobadderBringBatchJob{BatchId: id}); err != nil {
			return err
		}
		out = Batch{ID: id, Status: "queued", Total: len(chosen), Results: []BatchResult{}}
		return s.audit(ctx, tx, "jobadder.bring_batch_started", "jobadder_bring_batch", id, map[string]any{"people": len(chosen)})
	})
	return out, err
}

// GetBatch is a batch of p's.
func (s *Service) GetBatch(ctx context.Context, p authz.Principal, id string) (Batch, error) {
	var out Batch
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetJobadderBringBatch(ctx, store.GetJobadderBringBatchParams{ID: id, UserID: &p.UserID})
		if database.IsNoRows(err) {
			return apperr.NotFound("bring-in")
		}
		if err != nil {
			return err
		}
		out = Batch{ID: row.ID, Status: row.Status, Total: len(row.PersonIds), Error: row.Error}
		if err := json.Unmarshal(row.Results, &out.Results); err != nil {
			return err
		}
		ids := make([]string, len(out.Results))
		for i, r := range out.Results {
			ids[i] = r.PersonID
		}
		names, err := s.peopleNamed(ctx, tx, ids)
		if err != nil {
			return err
		}
		for i, r := range out.Results {
			out.Results[i].FullName = "A JobAdder record removed since"
			if n, ok := names[r.PersonID]; ok {
				out.Results[i].FullName = n.Name
			}
		}
		return nil
	})
	return out, err
}

// runBatch is the batch's job: each person not done yet, one at a time.
func (s *Service) runBatch(ctx context.Context, job jobqueue.Job) error {
	var payload api.JobadderBringBatchJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	sys := authz.System(job.TenantID)
	var row store.JobadderBringBatch
	var p authz.Principal
	running := false
	err := database.InTx(ctx, s.pool, sys, func(tx pgx.Tx) error {
		q := store.New(tx)
		var err error
		row, err = q.GetJobadderBringBatch(ctx, store.GetJobadderBringBatchParams{ID: payload.BatchId})
		if database.IsNoRows(err) || (err == nil && (row.Status == "done" || row.Status == "failed")) {
			return nil
		}
		if err != nil {
			return err
		}
		p, running, err = s.deps.Users.PrincipalFor(ctx, tx, row.UserID)
		switch {
		case err != nil:
			return err
		case !running:
			return s.finishBatch(ctx, tx, row.ID, "failed", "The person who started it can no longer sign in.")
		case !p.Can(api.PermissionCandidatesCreate):
			running = false
			return s.finishBatch(ctx, tx, row.ID, "failed", "Their role may no longer add candidates.")
		}
		return q.SetJobadderBringBatchRunning(ctx, row.ID)
	})
	if err != nil || !running {
		return err
	}
	var results []BatchResult
	if err := json.Unmarshal(row.Results, &results); err != nil {
		return err
	}
	done := map[string]bool{}
	for _, r := range results {
		done[r.PersonID] = true
	}
	until := time.Now().Add(batchSlice)
	for _, id := range row.PersonIds {
		if done[id] {
			continue
		}
		if time.Now().After(until) { // the rest in a job of its own
			return database.InTx(ctx, s.pool, sys, func(tx pgx.Tx) error {
				_, err := jobqueue.Enqueue(ctx, tx, job.TenantID, api.JobKindJobadderBringBatch, payload)
				return err
			})
		}
		if err := s.bringOneOf(ctx, p, row.ID, id); err != nil {
			return err // retried: those done are not done again
		}
	}
	return database.InTx(ctx, s.pool, sys, func(tx pgx.Tx) error { return s.finishBatch(ctx, tx, row.ID, "done", "") })
}

// bringOneOf brings one person of a batch in and records what happened (a
// refusal in a transaction of its own; anything else is the job's error).
func (s *Service) bringOneOf(ctx context.Context, p authz.Principal, batchID, personID string) error {
	_, err := s.bringAgain(ctx, p, personID, bringing{done: func(tx pgx.Tx, out Outcome) error {
		r := BatchResult{PersonID: personID, Outcome: "made", CandidateID: &out.CandidateID}
		if out.Joined {
			r.Outcome = "joined"
		}
		return s.recordResult(ctx, tx, p.TenantID, batchID, r)
	}})
	e, refused := apperr.As(err)
	if err == nil || !refused {
		return err
	}
	r := BatchResult{PersonID: personID, Outcome: "refused", Code: string(e.Code), Message: e.Message}
	if c, ok := e.Details["candidateId"].(string); ok && e.Code == api.ErrorCodeJOBADDERALREADYBROUGHT {
		r = BatchResult{PersonID: personID, Outcome: "joined", CandidateID: &c} // brought in meanwhile (with their JobAdder duplicate, ...)
	}
	return database.InTx(ctx, s.pool, authz.System(p.TenantID), func(tx pgx.Tx) error {
		return s.recordResult(ctx, tx, p.TenantID, batchID, r)
	})
}

func (s *Service) recordResult(ctx context.Context, tx pgx.Tx, tenantID, batchID string, r BatchResult) error {
	raw, err := json.Marshal(r)
	if err != nil {
		return err
	}
	return database.AsSystem(ctx, tx, tenantID, func() error {
		return store.New(tx).AddJobadderBringResult(ctx, store.AddJobadderBringResultParams{ID: batchID, Result: raw})
	})
}

func (s *Service) finishBatch(ctx context.Context, tx pgx.Tx, id, status, why string) error {
	if err := store.New(tx).FinishJobadderBringBatch(ctx, store.FinishJobadderBringBatchParams{ID: id, Status: status, Error: opt(why)}); err != nil {
		return err
	}
	return s.audit(ctx, tx, "jobadder.bring_batch_"+status, "jobadder_bring_batch", id, map[string]any{})
}

// batchDied ends a batch whose job stopped for good, unless it ended already.
func (s *Service) batchDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var payload api.JobadderBringBatchJob
	if err := job.Decode(&payload); err != nil {
		return nil //nolint:nilerr // an unreadable job names no batch
	}
	row, err := store.New(tx).GetJobadderBringBatch(ctx, store.GetJobadderBringBatchParams{ID: payload.BatchId})
	if database.IsNoRows(err) || (err == nil && (row.Status == "done" || row.Status == "failed")) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.finishBatch(ctx, tx, row.ID, "failed", "Something went wrong: those listed were done, the rest were not. Try again to bring in the rest.")
}
