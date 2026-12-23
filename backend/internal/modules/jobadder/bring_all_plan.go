package jobadder

// What Bring in all would do, said before it starts: how many, how long,
// how much disk, and what is better done first (the Archive CV check).

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// BringAllPlan is what a run would do now.
type BringAllPlan struct {
	People, WithResume, Files          int
	FileBytes                          int64
	NotChecked, Checking, FixesWaiting int
	PerMinute, Minutes, CVMinutes      int
	Room                               room
	ImportRunning, ImportUnfinished    bool
}

func (s *Service) filesToBring(ctx context.Context, q *store.Queries) (store.JobadderBringAllFilesRow, error) {
	return q.JobadderBringAllFiles(ctx, store.JobadderBringAllFilesParams{MaxBytes: s.cvLimit(), Kept: int32(s.deps.CVsKept)}) //nolint:gosec // a few
}

// PlanBringAll is what a run started now would do.
func (s *Service) PlanBringAll(ctx context.Context, p authz.Principal) (BringAllPlan, error) {
	var out BringAllPlan
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		cvs, err := q.JobadderCvCounts(ctx, s.cvLimit())
		if err != nil {
			return err
		}
		files, err := s.filesToBring(ctx, q)
		if err != nil {
			return err
		}
		out = BringAllPlan{People: int(cvs.People), WithResume: int(cvs.WithResume), Files: int(files.Files), FileBytes: files.Bytes,
			NotChecked: max(0, int(cvs.WithResume-cvs.Read-cvs.Reading-cvs.Failed)), Checking: int(cvs.Reading), FixesWaiting: int(files.FixesWaiting),
			PerMinute: perMinuteFirst, CVMinutes: minutesFor(int(files.Files), cvsPerMinute), Room: s.roomOf(int(cvs.People), files)}
		last, err := q.LastJobadderBringRun(ctx)
		if err != nil && !database.IsNoRows(err) {
			return err
		}
		if last.PerMinute != nil && *last.PerMinute > 0 {
			out.PerMinute = int(*last.PerMinute)
		}
		out.Minutes = minutesFor(out.People, out.PerMinute)
		if out.ImportRunning, err = q.JobadderImportGoing(ctx); err != nil {
			return err
		}
		imports, err := q.JobadderImportNow(ctx)
		out.ImportUnfinished = imports.Unfinished != ""
		return err
	})
	return out, err
}

func (s *Service) roomOf(people int, files store.JobadderBringAllFilesRow) room {
	here := s.deps.BackupDir == "" || sameDisk(s.deps.FilesDir, s.deps.BackupDir)
	return roomFor(people, int(files.WordFiles), files.Bytes, s.freeRoom(), s.bringAll.KeepFree, s.deps.BackupsKept, here)
}

func (s *Service) freeRoom() int64 { return s.bringAll.Free(s.deps.FilesDir) }

// checkRoom refuses a run whose people would not fit on the disk.
func (s *Service) checkRoom(ctx context.Context, q *store.Queries, people int) error {
	files, err := s.filesToBring(ctx, q)
	if err != nil {
		return err
	}
	r := s.roomOf(people, files)
	if r.Enough() {
		return nil
	}
	return apperr.New(api.ErrorCodeJOBADDERBRINGALLDISKFULL, fmt.Sprintf(
		"The server's disk has %s free. Bringing in %d people takes about %s, and %s has to stay free. Free some space first.",
		gigabytes(r.Free), people, gigabytes(r.Need), gigabytes(r.Keep))).
		WithDetail("needBytes", r.Need).WithDetail("freeBytes", r.Free).WithDetail("keepFreeBytes", r.Keep)
}
