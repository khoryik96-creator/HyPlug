package candidates

import (
	"context"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Settings lists whose options candidates hold by key.
const (
	SourceList = "candidate_source"
	NoticeList = "notice_period" // keys like 2_week: the candidate's value and unit
)

// OptionUses counts the candidates holding an option of the source or notice
// period list, everyone's, binned ones too (they may come back), so an option
// deleted in Settings while candidates have it is kept for them. It runs in
// the caller's transaction.
func (m *Module) OptionUses(ctx context.Context, tx pgx.Tx, list, key string) (int, error) {
	q := store.New(tx)
	tenant, err := q.CurrentCandidateTenant(ctx)
	if err != nil {
		return 0, err
	}
	var n int32
	err = database.AsSystem(ctx, tx, tenant, func() error {
		return withBinned(ctx, tx, func() error {
			var err error
			switch list {
			case SourceList:
				n, err = q.CountCandidatesWithSource(ctx, &key)
			case NoticeList:
				v, unit, _ := strings.Cut(key, "_")
				// A key that is not a number of days, weeks or months: nobody has it.
				if value, convErr := strconv.ParseInt(v, 10, 32); convErr == nil {
					days := int32(value)
					n, err = q.CountCandidatesWithNotice(ctx, store.CountCandidatesWithNoticeParams{Value: &days, Unit: &unit})
				}
			}
			return err
		})
	})
	return int(n), err
}

// withBinned runs fn seeing binned candidates too, then sees as before.
func withBinned(ctx context.Context, tx pgx.Tx, fn func() error) error {
	var previous string
	if err := tx.QueryRow(ctx, "SELECT coalesce(current_setting('app.show_binned', true), '')").Scan(&previous); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "SELECT set_config('app.show_binned', 'on', true)"); err != nil {
		return err
	}
	err := fn()
	if _, restore := tx.Exec(ctx, "SELECT set_config('app.show_binned', $1, true)", previous); restore != nil && err == nil {
		err = restore
	}
	return err
}
