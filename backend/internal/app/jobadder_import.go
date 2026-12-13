package app

import (
	"context"
	"io"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/config"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// ImportJobAdder runs hp jobadder-import (1.196.0) with the server's
// settings: its database (as the app's role, so every row is the company's
// under row-level security) and its file store (each file checked for
// viruses when HP_CLAMAV_ADDR is set, as uploads are).
func ImportJobAdder(ctx context.Context, getenv func(string) string, log io.Writer, opts jobadder.ImportOptions) (jobadder.ImportCounts, error) {
	cfg, err := config.Load(getenv)
	if err != nil {
		return jobadder.ImportCounts{}, err
	}
	d, closeDeps, err := NewDeps(ctx, cfg, logx.New(log, "hp", cfg.LogFormat, cfg.LogLevel))
	if err != nil {
		return jobadder.ImportCounts{}, err
	}
	defer closeDeps()
	return NewModules(d).Jobadder.Import(ctx, opts)
}
