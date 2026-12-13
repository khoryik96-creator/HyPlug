package app

// hp cv-recheck (1.183.0): every company's CVs recruiters corrected or
// flagged are read again on the server with the current rules (the AI
// worker's rules, never the AI), and what they read now is compared, per
// field, with what the recruiter set. Counts and document ids only: values
// are compared in memory and never printed.

import (
	"context"
	"crypto/rand"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// CVRecheckReport is what a re-check found (documents.CountRecheck).
type CVRecheckReport = documents.RecheckReport

// QueueCVRecheck queues reading again every corrected or flagged CV of a
// company (tenant; "" for every company), as one batch: it returns the
// batch and how many CVs.
func QueueCVRecheck(ctx context.Context, admin *pgxpool.Pool, tenant string) (string, int, error) {
	batch := rand.Text()
	total := 0
	err := eachCompany(ctx, admin, tenant, func(tenant string, tx pgx.Tx) error {
		n, err := documents.QueueRecheck(ctx, tx, tenant, batch)
		total += n
		return err
	})
	return batch, total, err
}

// CVRecheckRead is how many CVs batch has read so far, a company's (tenant;
// "" for every company).
func CVRecheckRead(ctx context.Context, admin *pgxpool.Pool, tenant, batch string) (int, error) {
	total := 0
	err := eachCompany(ctx, admin, tenant, func(_ string, tx pgx.Tx) error {
		n, err := documents.RecheckCount(ctx, tx, batch)
		total += n
		return err
	})
	return total, err
}

// CVRecheck counts what batch read, a company's (tenant; "" for every
// company): per field corrected, how many readings now match the
// candidate's value and how many changed.
func CVRecheck(ctx context.Context, admin *pgxpool.Pool, tenant, batch string) (CVRecheckReport, error) {
	var items []documents.RecheckItem
	err := eachCompany(ctx, admin, tenant, func(_ string, tx pgx.Tx) error {
		read, err := documents.RecheckItems(ctx, tx, batch)
		if err != nil || len(read) == 0 {
			return err
		}
		ids := make([]string, len(read))
		for i, it := range read {
			ids[i] = it.CandidateID
		}
		values, err := candidates.CVReadValues(ctx, tx, ids)
		if err != nil {
			return err
		}
		for i := range read {
			read[i].Candidate = values[read[i].CandidateID]
		}
		items = append(items, read...)
		return nil
	})
	return documents.CountRecheck(items), err
}

// eachCompany runs f for every company on the server (only: one company;
// "" for all), in its own transaction scoped to it (as the system).
func eachCompany(ctx context.Context, admin *pgxpool.Pool, only string, f func(tenant string, tx pgx.Tx) error) error {
	rows, err := admin.Query(ctx, `SELECT id FROM tenant WHERE $1 = '' OR id = $1 ORDER BY id`, only)
	if err != nil {
		return err
	}
	tenants, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	if only != "" && len(tenants) == 0 {
		return fmt.Errorf("no company %s", only)
	}
	for _, tenant := range tenants {
		if err := database.InTx(ctx, admin, authz.System(tenant), func(tx pgx.Tx) error { return f(tenant, tx) }); err != nil {
			return err
		}
	}
	return nil
}
