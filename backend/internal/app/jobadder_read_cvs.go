package app

import (
	"context"
	"io"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/config"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// ReadJobAdderCVs runs hp jobadder-read-cvs (1.206.0) with the server's
// settings, as the company's system: queues reading the archive's résumés,
// then, for up to wait, checks every 5 seconds until none is being read,
// and says how far the check is (counts and groups only).
func ReadJobAdderCVs(ctx context.Context, getenv func(string) string, log io.Writer, tenant string, opts jobadder.ReadOptions,
	wait time.Duration) (jobadder.ReadCounts, jobadder.CheckSummary, error) {
	cfg, err := config.Load(getenv)
	if err != nil {
		return jobadder.ReadCounts{}, jobadder.CheckSummary{}, err
	}
	d, closeDeps, err := NewDeps(ctx, cfg, logx.New(log, "hp", cfg.LogFormat, cfg.LogLevel))
	if err != nil {
		return jobadder.ReadCounts{}, jobadder.CheckSummary{}, err
	}
	defer closeDeps()
	m, p := NewModules(d).Jobadder, authz.System(tenant)
	counts, err := m.ReadCVs(ctx, p, opts)
	if err != nil {
		return counts, jobadder.CheckSummary{}, err
	}
	deadline := time.Now().Add(wait)
	for {
		summary, err := m.CVCheck(ctx, p)
		if err != nil || opts.DryRun || summary.Reading == 0 || !time.Now().Before(deadline) {
			return counts, summary, err
		}
		select {
		case <-ctx.Done():
			return counts, summary, ctx.Err()
		case <-time.After(5 * time.Second):
		}
	}
}
