package jobadder

// Leaving waiting records out of Make live, and putting them back (00348):
// set_aside_at beside why it waits, which stays, so put back it is as it
// was. What hangs off one left out (a company's contacts, jobs and
// placements, a job's placements) is not left out with it: it goes on
// waiting, and a release leaves it waiting while its company or job is left
// out (CompanyLeftOut, JobLeftOut: waiting_stays.go). All that match a
// search are found here from the search, never from a list of ids sent, and
// all of a change is made or none.

import (
	"context"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Why a waiting record stays though nothing is wrong with it: its company,
// or a placement's job, was left out of Make live. Never kept as its
// left_out: it stays held, and goes live once that is put back.
const (
	CompanyLeftOut = "company_left_out"
	JobLeftOut     = "job_left_out"
)

// WaitingMatch is "all that match": the list's search and bucket, and how
// many it showed (another number now is refused: JOBADDER_WAITING_CHANGED).
type WaitingMatch struct {
	Bucket, Q string
	Companies CompaniesFilter
	Matched   int
}

// WaitingChosen are the records of a kind a change is for: IDs, or Match,
// or (put back only) all that one leave-out took (Change).
type WaitingChosen struct {
	Entity string
	IDs    []string
	Match  *WaitingMatch
	Change string
}

// WithThem is what leaving records out keeps in the archive with them.
type WithThem struct {
	Count                                int // the records chosen
	Contacts, Jobs, Placements, Invoices int // that stay with their company or job
	JobsWithoutContact                   int // contacts: waiting jobs that go live without them
}

// CheckLeaveOut is what leaving the records chosen out would keep with them.
func (s *Service) CheckLeaveOut(ctx context.Context, p authz.Principal, c WaitingChosen) (WithThem, error) {
	var with WithThem
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		ids, err := s.chosenOf(ctx, tx, q, c, false)
		if err != nil {
			return err
		}
		with, err = withThem(ctx, q, c.Entity, ids)
		return err
	})
	return with, err
}

// LeaveOut leaves the records chosen out of Make live, all or none, and
// returns how many and the change's id (for Undo).
func (s *Service) LeaveOut(ctx context.Context, p authz.Principal, c WaitingChosen) (int, string, error) {
	var with WithThem
	change := ""
	err := s.changeWaiting(ctx, p, func(tx pgx.Tx, q *store.Queries) error {
		ids, err := s.chosenOf(ctx, tx, q, c, false)
		if err != nil {
			return err
		}
		if with, err = withThem(ctx, q, c.Entity, ids); err != nil {
			return err
		}
		if change, err = q.NewJobadderLeaveOutID(ctx); err != nil {
			return err
		}
		n, err := q.SetJobadderAside(ctx, store.SetJobadderAsideParams{Ids: ids, SetBy: p.UserID, ChangeID: change})
		if err != nil {
			return err
		}
		if int(n) != len(ids) {
			return gone(len(ids)-int(n), false)
		}
		of, id := "jobadder_leave_out", change
		if len(ids) == 1 {
			of, id = "jobadder_record", ids[0]
		}
		said := map[string]any{"entity": c.Entity, "count": with.Count, "change": change, "searched": c.Match != nil && c.Match.Q != "",
			"contacts": with.Contacts, "jobs": with.Jobs, "placements": with.Placements, "invoices": with.Invoices}
		if c.Match != nil && c.Match.Bucket != "" {
			said["bucket"] = c.Match.Bucket
		}
		return s.audit(ctx, tx, "jobadder.waiting_left_out", of, id, said)
	})
	return with.Count, change, err
}

// PutBack puts records left out back on the Waiting list, all or none.
func (s *Service) PutBack(ctx context.Context, p authz.Principal, c WaitingChosen) (int, error) {
	count := 0
	err := s.changeWaiting(ctx, p, func(tx pgx.Tx, q *store.Queries) error {
		if c.Change != "" {
			var err error
			count, err = s.undo(ctx, tx, q, c)
			return err
		}
		ids, err := s.chosenOf(ctx, tx, q, c, true)
		if err != nil {
			return err
		}
		n, err := q.PutJobadderBack(ctx, ids)
		if err != nil {
			return err
		}
		if int(n) != len(ids) {
			return gone(len(ids)-int(n), true)
		}
		count = len(ids)
		of, id := "jobadder_transfer", p.TenantID
		if len(ids) == 1 {
			of, id = "jobadder_record", ids[0]
		}
		return s.audit(ctx, tx, "jobadder.waiting_put_back", of, id, map[string]any{"entity": c.Entity, "count": count})
	})
	return count, err
}

// undo puts back what one leave-out took, but for those put back since.
func (s *Service) undo(ctx context.Context, tx pgx.Tx, q *store.Queries, c WaitingChosen) (int, error) {
	if len(c.IDs) > 0 || c.Match != nil {
		return 0, oneOf("change")
	}
	rows, err := q.UndoJobadderAside(ctx, c.Change)
	if err != nil {
		return 0, err
	}
	count, counts := 0, map[string]int{}
	for _, r := range rows {
		count += int(r.N)
		counts[r.Entity] = int(r.N)
	}
	if count == 0 {
		return 0, apperr.New(api.ErrorCodeJOBADDERNOTWAITING, "These were already put back.").WithDetail("count", 0)
	}
	return count, s.audit(ctx, tx, "jobadder.waiting_put_back", "jobadder_leave_out", c.Change, map[string]any{"change": c.Change, "counts": counts})
}

// oneOf refuses a choice that is not exactly one of ids, match and change.
func oneOf(field string) error {
	var errs apperr.FieldErrors
	errs.Add(field, "choose either some records (ids) or all that match (match)")
	return errs.Err()
}

// chosenOf are the ids of the records chosen, all of them waiting (or left
// out): refused when one is not, or another number matches than was shown.
func (s *Service) chosenOf(ctx context.Context, tx pgx.Tx, q *store.Queries, c WaitingChosen, leftOut bool) ([]string, error) {
	if (len(c.IDs) > 0) == (c.Match != nil) {
		return nil, oneOf("ids")
	}
	var errs apperr.FieldErrors
	if c.Entity == "" {
		errs.Add("entity", "is required")
		return nil, errs.Err()
	}
	if m := c.Match; m != nil {
		if m.Bucket != "" && c.Entity != "contacts" {
			errs.Add("bucket", "only contacts have buckets")
			return nil, errs.Err()
		}
		if err := m.Companies.refused(c.Entity); err != nil {
			return nil, err
		}
		only := []string{}
		if m.Companies.any() {
			var err error
			if only, _, err = s.companiesIn(ctx, tx, q, leftOut, m.Companies); err != nil {
				return nil, err
			}
		}
		ids, err := q.MatchJobadderWaiting(ctx, store.MatchJobadderWaitingParams{Entity: c.Entity, SetAside: leftOut, Bucket: m.Bucket,
			Narrowed: m.Companies.any(), OnlyIds: only,
			Words: WaitingWords(m.Q)})
		if err != nil {
			return nil, err
		}
		if len(ids) != m.Matched {
			match := "match"
			if len(ids) == 1 {
				match = "matches"
			}
			return nil, apperr.New(api.ErrorCodeJOBADDERWAITINGCHANGED, fmt.Sprintf("The list changed since you looked: %d %s now, not %d. "+
				"Nothing was changed. Look again, then try again.", len(ids), match, m.Matched)).WithDetail("matched", len(ids))
		}
		return ids, nil
	}
	ids := slices.Clone(c.IDs)
	slices.Sort(ids)
	ids = slices.Compact(ids)
	there, err := q.JobadderWaitingOf(ctx, store.JobadderWaitingOfParams{Ids: ids, Entity: c.Entity, SetAside: leftOut})
	if err != nil {
		return nil, err
	}
	if len(there) != len(ids) {
		return nil, gone(len(ids)-len(there), leftOut)
	}
	return ids, nil
}

// gone refuses a change to records of which n are not waiting (or left out) any more.
func gone(n int, leftOut bool) error {
	are, was := "is", "it was"
	if n != 1 {
		are, was = "are", "they were"
	}
	why := "left out any more."
	if !leftOut {
		why = "waiting any more: " + was + " made live, left out or cleared since."
	}
	return apperr.New(api.ErrorCodeJOBADDERNOTWAITING, fmt.Sprintf("%d of these %s not %s Nothing was changed. Reload the list and try again.",
		n, are, why)).WithDetail("count", n)
}

// withThem is what leaving these records out keeps in the archive with them.
func withThem(ctx context.Context, q *store.Queries, entity string, ids []string) (WithThem, error) {
	w := WithThem{Count: len(ids)}
	switch entity {
	case "companies", "jobs":
		chosen := store.JobadderStayingWithParams{CompanyIds: ids}
		if entity == "jobs" {
			chosen = store.JobadderStayingWithParams{JobIds: ids}
		}
		n, err := q.JobadderStayingWith(ctx, chosen)
		w.Contacts, w.Jobs, w.Placements, w.Invoices = int(n.Contacts), int(n.Jobs), int(n.Placements), int(n.Invoices)
		return w, err
	case "contacts":
		n, err := q.JobadderJobsNaming(ctx, ids)
		w.JobsWithoutContact = int(n)
		return w, err
	}
	return w, nil
}

// Staying is what waits but would stay in the archive at a Make live, as the
// company or job it hangs off is left out (CompanyLeftOut, JobLeftOut).
type Staying struct {
	Contacts, Jobs, Placements int
	Buckets                    map[string]int // of the contacts (Unsorted: not sorted as they are now)
}

// StayingWithLeftOut counts what stays with the companies and jobs left out.
func (s *Service) StayingWithLeftOut(ctx context.Context, p authz.Principal) (Staying, error) {
	out := Staying{Buckets: map[string]int{}}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		aside, err := q.JobadderLeftOutWithOthers(ctx)
		if err != nil || len(aside) == 0 {
			return err
		}
		var with store.JobadderStayingWithParams
		for _, r := range aside {
			if r.Entity == "companies" {
				with.CompanyIds = append(with.CompanyIds, r.ID)
			} else {
				with.JobIds = append(with.JobIds, r.ID)
			}
		}
		n, err := q.JobadderStayingWith(ctx, with)
		out.Contacts, out.Jobs, out.Placements = int(n.Contacts), int(n.Jobs), int(n.Placements)
		out.Buckets = map[string]int{BucketKeep: int(n.Keep), BucketCheck: int(n.CheckFirst), BucketMoved: int(n.Moved), BucketDead: int(n.Dead),
			Unsorted: int(n.Contacts - n.Keep - n.CheckFirst - n.Moved - n.Dead)}
		return err
	})
	return out, err
}
