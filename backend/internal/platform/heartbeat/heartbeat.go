// Package heartbeat lets each background process (the Go worker, the AI
// worker, the reader of recorded calls) say every half minute that it runs
// and which version (server_process, through server_process_seen()), and
// gives Settings › System what they last said: a worker that stopped, or one
// still on the old version after an update, shows there. Each instance (a
// replica: its host and process id) reports on its own.
package heartbeat

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Every is how often a process reports; Stale is when one counts as stopped.
const (
	Every = 30 * time.Second
	Stale = 2 * time.Minute
)

// Process names.
const (
	Worker   = "worker"
	AIWorker = "ai-worker"
	Speech   = "speech" // reads recorded calls; on a laptop the AI worker does
)

// Instance names this process among others of its kind: its host and
// process id.
func Instance() string {
	host, _ := os.Hostname()
	return fmt.Sprintf("%s/%d", host, os.Getpid())
}

// Beat reports once that the instance of process name runs version since started.
func Beat(ctx context.Context, pool *pgxpool.Pool, name, instance, version string, started time.Time) error {
	_, err := pool.Exec(ctx, `SELECT server_process_seen($1, $2, $3, $4)`, name, instance, version, started)
	return err
}

// Forget takes an instance off the list (a worker removed for good); false
// when there was none.
func Forget(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, name, instance string) (bool, error) {
	var gone bool
	err := db.QueryRow(ctx, `SELECT server_process_forget($1, $2)`, name, instance).Scan(&gone)
	return gone, err
}

// Run reports at once and then every Every until ctx ends, as Instance; a
// failed report is logged and tried again at the next beat.
func Run(ctx context.Context, pool *pgxpool.Pool, name, version string, logger *slog.Logger) {
	RunAs(ctx, pool, name, Instance(), version, logger)
}

// RunAs is Run as instance.
func RunAs(ctx context.Context, pool *pgxpool.Pool, name, instance, version string, logger *slog.Logger) {
	started := time.Now()
	tick := time.NewTicker(Every)
	defer tick.Stop()
	for {
		if err := Beat(ctx, pool, name, instance, version, started); err != nil && ctx.Err() == nil {
			logger.Warn("could not report that this process runs", "process", name, "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// Process is what an instance of a kind of process last reported.
type Process struct {
	Name      string
	Instance  string // "" for one of before instances (1.63.0)
	Version   string
	StartedAt time.Time
	SeenAt    time.Time
}

// Read returns what each instance last reported (a pool or a transaction),
// by kind, the oldest started first.
func Read(ctx context.Context, db interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}) (map[string][]Process, error) {
	rows, err := db.Query(ctx, `SELECT name, instance, version, started_at, seen_at FROM server_process ORDER BY name, started_at, instance`)
	if err != nil {
		return nil, err
	}
	out := map[string][]Process{}
	for rows.Next() {
		var p Process
		if err := rows.Scan(&p.Name, &p.Instance, &p.Version, &p.StartedAt, &p.SeenAt); err != nil {
			rows.Close()
			return nil, err
		}
		out[p.Name] = append(out[p.Name], p)
	}
	return out, rows.Err()
}
