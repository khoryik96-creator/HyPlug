package today

// The Archive: what the user finished in the last 30 days. Their own only,
// whatever their role. Its records are read at once for a page, never one
// by one.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Archive is a page of what the user finished in the last KeptDays, with
// every day's count.
type Archive struct {
	Items []Entry
	Days  []DayCount
	Total int
	Today time.Time
	Next  string // the next page's cursor; "": the last
}

// Archive reads a page of the user's Archive, newest first.
func (s *Service) Archive(ctx context.Context, p authz.Principal, cursor string, limit int) (Archive, error) {
	now := s.now()
	out := Archive{Today: Day(now, s.zone)}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		// Older is never shown, also when the upkeep has not deleted it yet.
		list, err := s.finishedSince(ctx, tx, p, now.AddDate(0, 0, -KeptDays))
		if err != nil {
			return err
		}
		out.Total, out.Days = len(list), byDay(list, s.zone)
		if list, out.Next, err = page(list, cursor, limit); err != nil {
			return err
		}
		// Whether a row would come back: made as the list makes it, for the kinds on this page.
		var kinds only
		for _, f := range list {
			if f.How == Done && !slices.Contains(kinds, f.Kind) {
				kinds = append(kinds, f.Kind)
			}
		}
		var rows made
		if len(kinds) > 0 {
			if rows, err = s.made(ctx, tx, p, now, kinds); err != nil {
				return err
			}
		}
		out.Items, err = s.entries(ctx, tx, p, now, list, rows)
		return err
	})
	return out, err
}

// finishedSince is what the user finished since a moment, each thing once,
// newest first: their rows, and their tasks ticked off anywhere.
func (s *Service) finishedSince(ctx context.Context, tx pgx.Tx, p authz.Principal, since time.Time) ([]Finished, error) {
	rows, err := store.New(tx).DoneSince(ctx, since)
	if err != nil {
		return nil, err
	}
	marked := make([]Finished, 0, len(rows))
	for _, r := range rows {
		kind, err := CheckMark(r.ItemKey, Done)
		if err != nil { // a kind no longer on the list
			continue
		}
		marked = append(marked, Finished{Key: r.ItemKey, Kind: kind, How: r.How, Fact: r.FactAt, At: r.DoneAt,
			CandidateID: from(r.CandidateID), ApplicationID: from(r.ApplicationID), JobID: from(r.JobID), Number: int(r.Number)})
	}
	if !p.Can(api.PermissionAutomationsTasksRead) {
		return everyOnce(marked, nil, nil), nil
	}
	ticked, err := s.src.DoneTasks(ctx, tx, p.UserID, since)
	if err != nil {
		return nil, err
	}
	open, err := s.openTasks(ctx, tx, p, marked, ticked)
	if err != nil {
		return nil, err
	}
	return everyOnce(marked, ticked, open), nil
}

// openTasks is which tasks marked done are open again, for who ticks them
// off (for who may not, Done only took theirs off the list).
func (s *Service) openTasks(ctx context.Context, tx pgx.Tx, p authz.Principal, marked []Finished, ticked []DoneTask) (map[string]bool, error) {
	if !p.Can(api.PermissionAutomationsTasksUpdate) {
		return nil, nil //nolint:nilnil // none: every key reads as false
	}
	done := make(map[string]bool, len(ticked))
	for _, t := range ticked {
		done[t.ID] = true
	}
	var ids []string
	for _, f := range marked {
		if f.Kind == KindTask && !done[f.id(1)] {
			ids = append(ids, f.id(1))
		}
	}
	found, err := s.src.TasksByID(ctx, tx, p.UserID, ids)
	open := make(map[string]bool, len(found))
	for _, t := range found {
		open[t.ID] = true
	}
	return open, err
}

// entries is finished things with their words, and whether Put back would
// bring each back: the row is made still (rows) and it is this that hides
// it, or the task can be opened again.
func (s *Service) entries(ctx context.Context, tx pgx.Tx, p authz.Principal, now time.Time, list []Finished, rows made) ([]Entry, error) {
	r, err := s.records(ctx, tx, p, list)
	if err != nil {
		return nil, err
	}
	out := make([]Entry, len(list))
	for i, f := range list {
		e := describe(f, r, s.zone)
		switch {
		case f.How != Done || e.Gone:
		case f.Kind == KindTask && p.Can(api.PermissionAutomationsTasksUpdate):
			e.CanPutBack = true
		default:
			it, ok := rows.row(f.Key)
			m := rows.marks[f.Key]
			e.CanPutBack = ok && !rows.shows(it, now) && m.Mark == Done && m.At.Equal(f.At)
		}
		out[i] = e
	}
	return out, nil
}

// sees reports whether the user may see a kind of row, as gather asks: what
// they finished of a kind no longer theirs to see has no words.
func sees(p authz.Principal, kind string) bool {
	switch kind {
	case KindOfferEnds:
		return p.Can(api.PermissionOffersRead)
	case KindOfferApproval:
		return p.Can(api.PermissionOffersApprove) || p.Can(api.PermissionOffersRead)
	case KindClientAnswer, KindClientQuiet:
		return p.Can(api.PermissionShortlistsShare)
	case KindInterview, KindInterviewQuiet, KindFeedbackDue:
		return p.Can(api.PermissionInterviewsRead)
	case KindMention:
		return p.Can(api.PermissionNotesRead)
	case KindTask:
		return p.Can(api.PermissionAutomationsTasksRead)
	case KindAutomation:
		return p.Can(api.PermissionAutomationsApprove)
	case KindLeadFollowUp:
		return p.Can(api.PermissionLeadsRead)
	case KindPossibleMatch:
		return p.Can(api.PermissionCandidatesRead)
	}
	return p.Can(api.PermissionPipelineRead) // a new applicant, candidates with no answer
}

// records reads what the words of these things are made from, each kind of
// record at once.
func (s *Service) records(ctx context.Context, tx pgx.Tx, p authz.Principal, list []Finished) (Records, error) {
	var apps, people, jobs, tasks, notes, automations, leads ids
	for _, f := range list {
		if !sees(p, f.Kind) {
			continue
		}
		apps.add(f.ApplicationID)
		people.add(f.CandidateID)
		jobs.add(f.JobID)
		switch f.Kind {
		case KindTask:
			tasks.add(f.id(1))
		case KindMention:
			notes.add(f.id(1))
		case KindAutomation:
			automations.add(f.id(1))
		case KindLeadFollowUp:
			leads.add(f.id(1))
		}
	}
	r := Records{Tasks: map[string]Task{}, Notes: map[string]Mention{}}
	found, err := s.src.TasksByID(ctx, tx, p.UserID, tasks.list)
	if err != nil {
		return r, err
	}
	for _, t := range found {
		r.Tasks[t.ID] = t
		apps.add(t.ApplicationID)
	}
	tags, err := s.src.Tags(ctx, tx, p.UserID, notes.list)
	if err != nil {
		return r, err
	}
	for _, n := range tags {
		r.Notes[n.NoteID] = n
	}
	if r.Apps, err = s.src.Applications(ctx, tx, apps.list); err != nil {
		return r, err
	}
	if r.People, err = s.src.People(ctx, tx, people.list); err != nil {
		return r, err
	}
	if r.Jobs, err = s.src.Jobs(ctx, tx, jobs.list); err != nil {
		return r, err
	}
	if r.Automations, err = s.src.AutomationNames(ctx, tx, automations.list); err != nil {
		return r, err
	}
	r.Leads, err = s.src.LeadNames(ctx, tx, leads.list)
	return r, err
}

// from is what a nullable column holds, or "".
func from(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
