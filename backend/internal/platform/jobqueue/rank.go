package jobqueue

// Which waiting job runs first: what a person asked for or waits for, then
// HyPlug's own upkeep, then an import (thousands of CVs at once, for hours).
// The AI worker keeps all but one of its slots for the first of these
// (ai/src/hiringplug_ai/worker.py: general_slots).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// Ranks: lower runs first. Each is a priority of the contract (KindInfo.Rank).
const (
	RankHigh   = 1 // someone waits on screen
	RankNormal = 5 // someone's own work: a CV just uploaded
	RankLow    = 8 // HyPlug's own upkeep: after everyone's own work
	RankImport = 9 // what came with an import: after everything else ("lowest")
)

// Rank is the queue's number for the kind's priority.
func (k KindInfo) Rank() int {
	switch k.Priority {
	case "high":
		return RankHigh
	case "low":
		return RankLow
	case "lowest":
		return RankImport
	default:
		return RankNormal
	}
}

// EnqueueRanked is Enqueue with a rank of its own, for a kind whose jobs
// are not all as urgent (an import's 80,000 CVs never hold up one uploaded
// now). The results the AI worker queues for it keep its rank.
func EnqueueRanked(ctx context.Context, tx pgx.Tx, tenantID string, kind api.JobKind, payload any, rank int) (string, error) {
	return enqueue(ctx, tx, tenantID, kind, payload, time.Time{}, rank)
}

// EnqueueLow is Enqueue for upkeep no one waits for (previews made again on
// their own): it runs after people's own work, whatever its kind's priority,
// and before an import's.
func EnqueueLow(ctx context.Context, tx pgx.Tx, tenantID string, kind api.JobKind, payload any) (string, error) {
	return EnqueueRanked(ctx, tx, tenantID, kind, payload, RankLow)
}

// Raise moves the caller's company's waiting jobs of kinds for these values
// (such as documentIds) up to rank, those less urgent only: someone waits
// for what an import, or the upkeep, queued. One that a worker or someone
// else holds at that moment is left to them.
//
// IS NOT DISTINCT FROM (= here) keeps the company out of the index chosen:
// the jobs are found by their documents, never by reading all the company has
// waiting (PostgreSQL may take that for nothing: migration 00350).
func Raise(ctx context.Context, tx pgx.Tx, kinds []api.JobKind, key string, values []string, rank int) error {
	if len(values) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `UPDATE job SET priority = $4, updated_at = now() WHERE id IN (
		SELECT id FROM job WHERE tenant_id IS NOT DISTINCT FROM app_current_tenant() AND status = 'pending' AND priority > $4
		  AND kind = ANY ($1) AND payload->>$2 = ANY ($3) FOR UPDATE SKIP LOCKED)`, names(kinds), key, values, rank)
	return err
}
