package today

// Done, Later, Stop and Not a fit on a row, and Undo (or Put back). Done
// takes the row off its person's list and into their Archive; it changes
// nothing else but for a task (ticked off) and a lead's follow-up (sent).

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Marking is a mark asked for on one of the user's rows.
type Marking struct {
	Key, Mark string
	When      string     // later: later_today, tomorrow or next_week
	Fact      *time.Time // done: the row's fact as the person saw it
	Version   int        // the application's (not a fit) or the lead's (done)
}

// Mark marks one of the user's rows: done (off their list until something
// new happens to it), later (gone until When), stop (no more chasers of that
// kind for that item) or not a fit (the applicant's application is closed).
func (s *Service) Mark(ctx context.Context, p authz.Principal, m Marking) (Mark, error) {
	kind, err := CheckMark(m.Key, m.Mark)
	if err != nil {
		return Mark{}, err
	}
	now := s.now()
	out := Mark{Mark: m.Mark, At: now}
	if m.Mark == Later {
		t, err := LaterUntil(m.When, now, s.zone)
		if err != nil {
			return Mark{}, err
		}
		out.Until = &t
	}
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		switch {
		case m.Mark == NotAFit:
			err = s.notAFit(ctx, tx, p, m, now)
		case m.Mark == Done && kind == KindLeadFollowUp && p.Can(api.PermissionLeadsManage):
			out.Mark = Sent
			err = s.sent(ctx, tx, p, m)
		case m.Mark == Done:
			err = s.done(ctx, tx, p, kind, m, now)
		default:
			err = putMark(ctx, tx, m.Key, out)
		}
		if err != nil {
			return err
		}
		changes := map[string]any{"mark": out.Mark}
		if out.Until != nil {
			changes["until"] = out.Until.UTC().Format(time.RFC3339)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "today.marked", EntityType: "today_row", EntityID: m.Key, Changes: changes})
	})
	if err != nil {
		return Mark{}, err
	}
	return out, nil
}

func putMark(ctx context.Context, tx pgx.Tx, key string, m Mark) error {
	return store.New(tx).PutMark(ctx, store.PutMarkParams{ItemKey: key, Mark: m.Mark, Until: m.Until, FactAt: m.Fact, MarkedAt: m.At})
}

// archive puts a finished thing in the user's Archive: ids and numbers only.
func archive(ctx context.Context, tx pgx.Tx, f Finished) error {
	return store.New(tx).PutDone(ctx, store.PutDoneParams{ItemKey: f.Key, FactAt: f.Fact, How: f.How, DoneAt: f.At,
		CandidateID: some(f.CandidateID), ApplicationID: some(f.ApplicationID), JobID: some(f.JobID),
		Number: int32(f.Number)}) //nolint:gosec // how many a row is about: at most hundreds
}

// done takes a row off the user's list and into their Archive. A row no
// longer true when Done is pressed (the client has answered since) is only
// marked: there is nothing to say was done.
func (s *Service) done(ctx context.Context, tx pgx.Tx, p authz.Principal, kind string, m Marking, now time.Time) error {
	if kind == KindTask && p.Can(api.PermissionAutomationsTasksUpdate) {
		return s.tickedOff(ctx, tx, p, m.Key, now)
	}
	rows, err := s.made(ctx, tx, p, now, only{kind})
	if err != nil {
		return err
	}
	it, ok := rows.row(m.Key)
	switch {
	case !ok && kind == KindTask:
		return s.tick(ctx, tx, p, m.Key, true) // says why not: someone else's, or none of theirs to tick
	case !ok:
		mark := Mark{Mark: Done, At: now}
		if movable(kind) {
			mark.Fact = m.Fact
		}
		return putMark(ctx, tx, m.Key, mark)
	}
	fact := SeenFact(it, m.Fact)
	if err := putMark(ctx, tx, m.Key, Mark{Mark: Done, Fact: &fact, At: now}); err != nil {
		return err
	}
	return archive(ctx, tx, Finished{Key: it.Key, How: Done, Fact: fact, At: now, CandidateID: it.Refs.CandidateID,
		ApplicationID: it.Refs.ApplicationID, JobID: it.Refs.JobID, Number: it.Number})
}

// tickedOff ticks the task off and keeps it in the user's Archive, with who
// it was about: its application may go before the 30 days are over.
func (s *Service) tickedOff(ctx context.Context, tx pgx.Tx, p authz.Principal, key string, now time.Time) error {
	if err := s.tick(ctx, tx, p, key, true); err != nil {
		return err
	}
	fact := noFact
	if err := putMark(ctx, tx, key, Mark{Mark: Done, Fact: &fact, At: now}); err != nil {
		return err
	}
	f := Finished{Key: key, How: Done, Fact: fact, At: now}
	tasks, err := s.src.TasksByID(ctx, tx, p.UserID, []string{f.id(1)})
	if err != nil {
		return err
	}
	var about ids
	for _, t := range tasks {
		about.add(t.ApplicationID)
	}
	apps, err := s.src.Applications(ctx, tx, about.list)
	if err != nil {
		return err
	}
	for _, a := range apps {
		f.CandidateID, f.ApplicationID, f.JobID = a.CandidateID, a.ID, a.JobID
	}
	return archive(ctx, tx, f)
}

// notAFit closes a new applicant's application (the pipeline's own move)
// and keeps it in the Archive.
func (s *Service) notAFit(ctx context.Context, tx pgx.Tx, p authz.Principal, m Marking, now time.Time) error {
	if err := needVersion(m, "refs.applicationVersion"); err != nil {
		return err
	}
	id := strings.TrimPrefix(m.Key, KindNewApplicant+":")
	apps, err := s.src.Applications(ctx, tx, []string{id})
	if err != nil {
		return err
	}
	if err := s.src.NotAFit(ctx, tx, p, id, m.Version); err != nil {
		return err
	}
	a := apps[id]
	return archive(ctx, tx, Finished{Key: m.Key, How: NotAFit, Fact: now, At: now, CandidateID: a.CandidateID, ApplicationID: id, JobID: a.JobID})
}

// sent records a lead's follow-up as sent (the lead's own action: the next
// one is set, and Module.FollowedUp keeps it in the Archive).
func (s *Service) sent(ctx context.Context, tx pgx.Tx, p authz.Principal, m Marking) error {
	if err := needVersion(m, "refs.leadVersion"); err != nil {
		return err
	}
	return s.src.FollowUpSent(ctx, tx, p, strings.TrimPrefix(m.Key, KindLeadFollowUp+":"), m.Version)
}

func needVersion(m Marking, which string) error {
	var errs apperr.FieldErrors
	if m.Version < 1 {
		errs.Add("version", "is needed: the row's "+which)
	}
	return errs.Err()
}

// Unmark undoes the user's mark on a row: it comes back, and leaves the
// Archive when it was done. A task ticked off, from here or on its own page,
// is open again whatever its mark says: Later stays on one put off and then
// ticked off elsewhere. What was done before to the same row stays done.
// Nothing to undo is not an error.
func (s *Service) Unmark(ctx context.Context, p authz.Principal, key string) error {
	kind, err := CheckMark(key, Done)
	if err != nil {
		return err
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.DeleteMark(ctx, key)
		none := database.IsNoRows(err)
		if err != nil && !none {
			return err
		}
		if kind == KindTask && p.Can(api.PermissionAutomationsTasksUpdate) {
			tasks, err := s.src.TasksByID(ctx, tx, p.UserID, []string{strings.TrimPrefix(key, KindTask+":")})
			switch {
			case err != nil:
				return err
			case len(tasks) == 0 && !none:
				return apperr.NotFound("task")
			case len(tasks) > 0 && tasks[0].Done:
				if err := s.tick(ctx, tx, p, key, false); err != nil {
					return err
				}
				row.Mark, none = Done, false
			}
		}
		if none {
			return nil
		}
		if row.Mark == Done {
			if err := q.DeleteDone(ctx, store.DeleteDoneParams{ItemKey: key, DoneAt: row.MarkedAt, IsTask: kind == KindTask}); err != nil {
				return err
			}
		}
		if err := q.RestoreMark(ctx, key); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "today.unmarked", EntityType: "today_row", EntityID: key,
			Changes: map[string]any{"mark": row.Mark}})
	})
}

// tick ticks the task a row is about off or back on.
func (s *Service) tick(ctx context.Context, tx pgx.Tx, p authz.Principal, key string, done bool) error {
	if !p.Can(api.PermissionAutomationsTasksUpdate) {
		return apperr.New(api.ErrorCodeFORBIDDEN, "You cannot tick tasks off.")
	}
	ok, err := s.src.TickTask(ctx, tx, p.UserID, strings.TrimPrefix(key, KindTask+":"), done)
	if err == nil && !ok {
		return apperr.NotFound("task")
	}
	return err
}
