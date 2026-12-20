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

// ReleaseJobAdder runs hp jobadder-release (1.205.0) with the server's settings.
func ReleaseJobAdder(ctx context.Context, getenv func(string) string, log io.Writer, opts jobadder.ReleaseOptions) (jobadder.Released, error) {
	var out jobadder.Released
	err := withJobAdder(ctx, getenv, log, func(m *jobadder.Module) error {
		var err error
		out, err = m.Release(ctx, opts)
		return err
	})
	return out, err
}

// ScoreJobAdderContacts runs hp jobadder-contacts (1.226.0) with the server's
// settings: its database, and the network to ask email domains about mail.
func ScoreJobAdderContacts(ctx context.Context, getenv func(string) string, log io.Writer, opts jobadder.HealthOptions) (jobadder.HealthReport, error) {
	var out jobadder.HealthReport
	err := withJobAdder(ctx, getenv, log, func(m *jobadder.Module) error {
		var err error
		out, err = m.ScoreContacts(ctx, opts)
		return err
	})
	return out, err
}

// ClearJobAdder runs hp jobadder-clear (1.205.0) with the server's
// settings: its database and its file store (the files removed there too).
func ClearJobAdder(ctx context.Context, getenv func(string) string, log io.Writer, opts jobadder.ClearOptions) (jobadder.Cleared, error) {
	var out jobadder.Cleared
	err := withJobAdder(ctx, getenv, log, func(m *jobadder.Module) error {
		var err error
		out, err = m.Clear(ctx, opts)
		return err
	})
	return out, err
}

func withJobAdder(ctx context.Context, getenv func(string) string, log io.Writer, f func(*jobadder.Module) error) error {
	cfg, err := config.Load(getenv)
	if err != nil {
		return err
	}
	d, closeDeps, err := NewDeps(ctx, cfg, logx.New(log, "hp", cfg.LogFormat, cfg.LogLevel))
	if err != nil {
		return err
	}
	defer closeDeps()
	return f(NewModules(d).Jobadder)
}
