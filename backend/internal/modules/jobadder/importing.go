package jobadder

// An import and Bring into HyPlug, one at a time (1.262.0). An import writes
// the people first, then their notes, then their files: someone brought in
// between would be a candidate without their notes and résumé until the
// import gives them theirs (bring_later.go), or the next one when it stopped
// before. So the import holds everyone while it writes
// those three (holdPeople, until peopleIn): one press and a batch of 200 are
// refused meanwhile, and Bring in all, which cannot start beside an import,
// waits for one that starts later. One that stopped half way leaves some
// without theirs until it is run again: Bring in all says so, and goes on
// only when someone presses Go on.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

const (
	peopleKey  = `hashtextextended('hp.jobadder-people:' || $1::text, 0)`
	peopleWait = "5min"           // how long an import waits for whoever is being brought in
	importWait = 15 * time.Second // Bring in all looks again this often while an import writes people
)

// holdPeople holds the company's people for the import that is about to write
// them: it waits for the one being brought in, then nobody is, until
// peopleIn or the end of the staging session.
func (s *stage) holdPeople(ctx context.Context, tenantID string) error {
	if _, err := s.conn.Exec(ctx, `SET lock_timeout = '`+peopleWait+`'`); err != nil {
		return err
	}
	_, err := s.conn.Exec(ctx, `SELECT pg_advisory_lock(`+peopleKey+`)`, tenantID)
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "55P03" {
		return fmt.Errorf("someone is still being brought into HyPlug: run the import again in a few minutes: %w", err)
	}
	if err != nil {
		return err
	}
	_, err = s.conn.Exec(ctx, `RESET lock_timeout`)
	return err
}

// filesThenPeopleIn writes the files, the last of what people have, and lets
// them be brought in again.
func (im *importer) filesThenPeopleIn(ctx context.Context) error {
	if err := im.files(ctx); err != nil || im.dry != nil {
		return err
	}
	if err := im.write(ctx, func(tx pgx.Tx) error { return store.New(tx).JobadderImportPeopleIn(ctx, im.run) }); err != nil {
		return err
	}
	_, err := im.stage.conn.Exec(ctx, `SELECT pg_advisory_unlock(`+peopleKey+`)`, im.opts.Tenant)
	return err
}

// notWhileImporting refuses to bring anyone in while an import writes people,
// their notes and files, and keeps one from starting to until tx ends. One
// stopped half way by a server update counts too: it goes on in a moment.
func notWhileImporting(ctx context.Context, q *store.Queries) error {
	now, err := q.JobadderImportNow(ctx)
	if err == nil && writing(now) {
		err = apperr.New(api.ErrorCodeJOBADDERTRANSFERBUSY,
			"People are being imported from JobAdder just now, and this person's notes or résumé may not be in yet. Try again once the import is done.")
	}
	return err
}

func writing(now store.JobadderImportNowRow) bool {
	return !now.Free || (now.Coming && now.Unfinished != "")
}

// besideNoImport refuses to start, or go on with, Bring in all while an
// import, sorting or release is queued or under way, also one of hp's
// commands on the server. unfinished is the last import when it stopped
// before everyone's notes and files were in ("": none): whoever presses was
// told, so the run goes on past that one.
func besideNoImport(ctx context.Context, q *store.Queries) (unfinished string, err error) {
	going, err := q.JobadderImportGoing(ctx)
	if err != nil {
		return "", err
	}
	if going {
		return "", busy()
	}
	now, err := q.JobadderImportNow(ctx)
	return now.Unfinished, err
}
