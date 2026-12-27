package jobadder

// JobAdder's job applications in an import (1.285.0). Each is kept as
// extracted, for everyone the archive has. It goes on HyPlug's job once its
// person is in HyPlug and the job is live, whichever comes last: as they are
// brought in, else at the end of the import or the release that made the job
// live. It is put there once: one taken off its job in HyPlug stays off. One
// that has moved on in JobAdder since moves on here too, unless someone in
// HyPlug has moved it (the pipeline module knows).

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

var applicationsQuery = recordsQuery("applications", routeApplication, routeApplications, routePersonApplications, routeJobApplications,
	routePersonApplications+activeOnly, routeJobApplications+activeOnly)

// ApplicationIn is an application as the pipeline module takes it.
type ApplicationIn struct {
	JobID, CandidateID string
	Stage              string // HyPlug's: open, rejected or withdrawn
	Step, Note         string // JobAdder's name of it: its step, or why it closed
	Channel            *string
	AddedAt, StageAt   time.Time
}

// Applications puts a candidate on a job as JobAdder had them (made: false
// when they are on it already, and left as they are), under the job's steps
// of those names (JobAdder's own, for a job with none), and moves one on as
// it has there since, unless someone in HyPlug moved it. In the caller's
// transaction, as the system (the pipeline module). Nothing is queued, sent
// or scored for them.
type Applications interface {
	Put(ctx context.Context, tx pgx.Tx, in ApplicationIn) (id string, made bool, err error)
	Move(ctx context.Context, tx pgx.Tx, id string, in ApplicationIn) (moved bool, err error)
}

// ApplicationCounts is what a run did with applications.
type ApplicationCounts struct {
	Added, Updated, Unchanged int // kept in the archive
	NoPerson                  int // of someone the archive has no profile of, or who was deleted for good: not kept
	NoJob                     int // of those kept, on no job in JobAdder (only on a job ad)
	Put                       int // put on their job in HyPlug, or found there
	Moved                     int // moved on there, as in JobAdder
	Held                      int // moved on in JobAdder while records are held: for a run after the release
	Failed                    int // people whose applications could not be put just now: the next import tries again
}

func (im *importer) applications(ctx context.Context) error {
	return im.eachRecord(ctx, "applications", applicationsQuery, im.writeApplications)
}

// in is an application as the pipeline takes it, on a job (dated: as JobAdder dated it).
func (a Application) in(jobID, candidateID string) ApplicationIn {
	out := ApplicationIn{JobID: jobID, CandidateID: candidateID, Stage: a.Stage, Step: a.Step, Note: a.Note, Channel: a.Channel}
	now := time.Now()
	if out.AddedAt = now; a.AddedAt != nil && a.AddedAt.Before(now) {
		out.AddedAt = *a.AddedAt
	}
	if out.StageAt = out.AddedAt; a.UpdatedAt != nil && a.UpdatedAt.After(out.AddedAt) && a.UpdatedAt.Before(now) {
		out.StageAt = *a.UpdatedAt
	}
	return out
}

func (im *importer) writeApplications(ctx context.Context, tx pgx.Tx, batch []rec) error {
	q := store.New(tx)
	read := make([]Application, len(batch))
	ids := make([]string, len(batch))
	for i, r := range batch {
		read[i] = ReadApplication(r.read)
		ids[i] = read[i].Person.ID
	}
	rows, err := q.JobadderPeopleIDs(ctx, ids)
	if err != nil {
		return err
	}
	kept := make(map[string]bool, len(rows))
	for _, p := range rows {
		kept[p.JobadderID] = true
	}
	var added, updated, moved []string
	c := &im.counts.Applications
	for i, r := range batch {
		a := read[i]
		switch {
		case !kept[a.Person.ID]:
			c.NoPerson++
			continue
		case r.old != nil && r.old.RecordSha256 == r.sha:
			c.Unchanged++
			continue
		}
		out := outcome{}
		if r.old != nil && r.old.TargetID != nil {
			if im.hold {
				c.Held++
				continue
			}
			out.target = r.old.TargetID
			did, err := im.s.deps.Applications.Move(ctx, tx, *out.target, a.in("", ""))
			if err != nil {
				return err
			}
			if did {
				c.Moved++
				moved = append(moved, *out.target)
			}
		} else if a.Job.ID == "" {
			out.leftOut = NoJob
			c.NoJob++
		}
		id, err := im.keep(ctx, q, "applications", r, out)
		if err != nil {
			return err
		}
		if r.old == nil {
			c.Added++
			added = append(added, id)
		} else {
			c.Updated++
			updated = append(updated, id)
		}
	}
	return im.audited(ctx, tx, "jobadder.applications_imported", map[string][]string{"added": added, "updated": updated, "moved": moved})
}

// putApplications puts on their jobs the applications of everyone in HyPlug
// that are on none yet, one person at a time: those of an export newer than
// their being brought in, and those of a job made live since.
func (im *importer) putApplications(ctx context.Context) error {
	if im.hold { // nothing live is made
		return nil
	}
	var ids []string
	if err := im.write(ctx, func(tx pgx.Tx) (err error) {
		ids, err = store.New(tx).JobadderCandidatesToPut(ctx)
		return err
	}); err != nil {
		return err
	}
	return im.forEach(ctx, ids, "the JobAdder applications of", func(ctx context.Context, id string) error {
		n := 0
		err := im.write(ctx, func(tx pgx.Tx) error {
			there, err := im.s.deps.Candidates.HoldMerging(ctx, tx, id)
			if err != nil || !there { // in HyPlug's Bin: once restored
				return err
			}
			if n, err = im.s.putApplications(ctx, tx, id); err == nil && im.dry != nil {
				return errDry // as giveMore: a dry run holds no one until it ends
			}
			return err
		})
		if err == nil || errors.Is(err, errDry) {
			im.counts.Applications.Put += n
			return nil
		}
		return err
	}, func() { im.counts.Applications.Failed++ })
}

// putApplications puts a candidate on the live jobs JobAdder had them on, as
// the system, in tx, and says on how many. Of two applications there to one
// job, the one that moved last says how far they got.
func (s *Service) putApplications(ctx context.Context, tx pgx.Tx, candidateID string) (int, error) {
	q := store.New(tx)
	rows, err := q.JobadderApplicationsToPut(ctx, candidateID)
	if err != nil || len(rows) == 0 {
		return 0, err
	}
	jobIDs := make([]string, len(rows))
	for i, r := range rows {
		jobIDs[i] = r.JobID
	}
	there, err := s.deps.Jobs.JobsThere(ctx, tx, jobIDs)
	if err != nil {
		return 0, err
	}
	binned, err := s.deps.Bin.InBin(ctx, tx, jobIDs)
	if err != nil {
		return 0, err
	}
	of := map[string][]string{} // a job's records, by HyPlug job
	last := map[string]ApplicationIn{}
	for _, r := range rows {
		if !there[r.JobID] || binned[r.JobID] { // in the Bin: once restored
			continue
		}
		in := ReadApplication([]byte(r.Record)).in(r.JobID, candidateID)
		if one, ok := last[r.JobID]; !ok || in.StageAt.After(one.StageAt) {
			last[r.JobID] = in
		}
		of[r.JobID] = append(of[r.JobID], r.ID)
	}
	put := make([]ApplicationIn, 0, len(last))
	for _, in := range last {
		put = append(put, in)
	}
	slices.SortFunc(put, func(a, b ApplicationIn) int { // in the order they were added there, as lists show them
		return cmp.Or(a.AddedAt.Compare(b.AddedAt), cmp.Compare(a.JobID, b.JobID))
	})
	made, found := []string{}, []string{}
	for _, in := range put {
		id, isNew, err := s.deps.Applications.Put(ctx, tx, in)
		if err != nil {
			return 0, err
		}
		if isNew {
			made = append(made, id)
		} else {
			found = append(found, id)
		}
		for _, record := range of[in.JobID] {
			if err := q.SetJobadderApplicationPut(ctx, store.SetJobadderApplicationPutParams{ID: record, TargetID: id}); err != nil {
				return 0, err
			}
		}
	}
	if len(put) == 0 {
		return 0, nil
	}
	return len(put), s.audit(ctx, tx, "jobadder.applications_put", "candidate", candidateID, map[string]any{"added": made, "thereAlready": found})
}
