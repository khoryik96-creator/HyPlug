package jobqueue

// Repeating jobs: each run of a mailbox's sync or a calendar's refresh
// queues the next, so a run that ends without running (cancelled after a
// restore, or failed for good) would end its chain. ContinueChain queues the
// next one, later and later while the runs keep failing, and gives up after
// ChainGivesUpAfter in a row (Settings > System says so: StoppedChains). A
// run stopped after a restore ends its chain on purpose.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// ChainGivesUpAfter is how many runs of a chain in a row may fail for good
// before it is not queued again: a sync whose every run fails (a sign-in
// that no longer works) does not repeat for ever.
const ChainGivesUpAfter = 5

// ContinueChain queues the next run of a repeating job that ended without
// running (cancelled after a restore, or stopped for good): each run queues
// the next, so its chain would end there. The next run is the dead job's own
// kind and payload, due at; after runs that failed in a row, it waits twice
// as long for each one (at's wait doubled), and after ChainGivesUpAfter none
// is queued (recorded for the server checks). Nothing is queued either when
// the run was stopped after a restore (StoppedAfterRestore), or when a run
// of the same chain (the same key = value, such as a mailboxId) is already
// waiting, running or held, so a chain has one next run however often this
// is called. It reports whether it queued one.
func ContinueChain(ctx context.Context, tx pgx.Tx, dead Job, key, value string, at time.Time) (bool, error) {
	if WasStoppedAfterRestore(dead) {
		return false, nil
	}
	// One at a time per chain, so two notices of one death cannot both queue a run.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "chain:"+string(dead.Kind)+"/"+key+"="+value); err != nil {
		return false, err
	}
	if active, err := Active(ctx, tx, []api.JobKind{dead.Kind}, key, value); err != nil || active {
		return false, err
	}
	deaths, err := failedInARow(ctx, tx, dead.Kind, key, value)
	if err != nil {
		return false, err
	}
	if deaths >= ChainGivesUpAfter {
		logx.From(ctx).Warn("a repeating job failed too often in a row and is not queued again",
			"job_kind", dead.Kind, "deaths", deaths)
		_, err := tx.Exec(ctx, `INSERT INTO job_chain_stopped (tenant_id, kind, chain_key, chain_value, deaths, last_error)
			VALUES ($1, $2, $3, $4, $5, left(NULLIF($6, ''), 1000))
			ON CONFLICT (tenant_id, kind, chain_key, chain_value) DO UPDATE
			  SET deaths = EXCLUDED.deaths, last_error = EXCLUDED.last_error, stopped_at = now()`,
			dead.TenantID, string(dead.Kind), key, value, deaths, dead.LastError)
		return false, err
	}
	if deaths > 1 {
		at = time.Now().Add(time.Until(at) << (deaths - 1))
	}
	_, err = EnqueueAt(ctx, tx, dead.TenantID, dead.Kind, dead.Payload, at)
	return err == nil, err
}

// failedInARow is how many of a chain's latest runs failed for good, newest
// first, up to the first that did not (done, or cancelled after a restore:
// someone's choice, not a failure).
func failedInARow(ctx context.Context, tx pgx.Tx, kind api.JobKind, key, value string) (int, error) {
	rows, err := tx.Query(ctx, `SELECT status = 'dead' AND coalesce(last_error, '') NOT IN ($4, $5) FROM job
		WHERE tenant_id = app_current_tenant() AND kind = $1 AND payload->>$2 = $3 AND status IN ('done', 'dead')
		ORDER BY finished_at DESC NULLS LAST, id DESC LIMIT $6`,
		string(kind), key, value, CancelledAfterRestore, StoppedAfterRestore, ChainGivesUpAfter)
	if err != nil {
		return 0, err
	}
	failed, err := pgx.CollectRows(rows, pgx.RowTo[bool])
	if err != nil {
		return 0, err
	}
	n := 0
	for _, f := range failed {
		if !f {
			break
		}
		n++
	}
	return n, nil
}

// StoppedChain is a kind of repeating job some of whose chains were not
// queued again after failing ChainGivesUpAfter times in a row, and are not
// started again since.
type StoppedChain struct {
	Kind   string
	Chains int
	LastAt time.Time
}

// StoppedChains lists them, every company's (job_chains_stopped()).
func StoppedChains(ctx context.Context, db Querier) ([]StoppedChain, error) {
	rows, err := db.Query(ctx, `SELECT kind, chains, last_at FROM job_chains_stopped()`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (StoppedChain, error) {
		var s StoppedChain
		err := r.Scan(&s.Kind, &s.Chains, &s.LastAt)
		return s, err
	})
}
