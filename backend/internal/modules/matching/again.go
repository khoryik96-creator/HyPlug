package matching

// Who is worth a call again for a job (1.278.0): people HyPlug knows (from
// the JobAdder data too) who fit it and may be ready to move, though nobody
// has been in touch with them for a while. No AI is asked: they are found by
// meaning, and the rest is read from their profile, notes and emails.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const (
	sameRoleYears = 2   // in the same role this long, people often look around
	quietMonths   = 6   // nobody in touch this long
	againReach    = 150 // how many of the job's best matches are looked at for them
	againShown    = 10  // shown beyond the list itself, and told of on Today at once, for a job
	againFor      = 14 * 24 * time.Hour
)

// Past is what HyPlug knows of a candidate's work now, and of who last dealt
// with them.
type Past struct {
	Availability string     // looking, passive, not_looking or placed ("": not set)
	Company      string     // where they work now ("": not known)
	Since        string     // when their present role began: 2021 or 2021-03 ("": not known)
	OffLimits    bool       // they work for the job's client, or still where the agency placed them
	LastContact  *time.Time // the last note, call, meeting or email with them (nil: none)
	Touched      *time.Time // the last time anybody dealt with them: that, put or moved on a job, added, a CV sent
	CVFrom       *time.Time // when their newest CV came in (nil: none, or not known)
}

// CallAgain is why someone is worth a call again.
type CallAgain struct {
	Company, Since string
	Looking        bool // marked Looking out
	LastContact    *time.Time
	CVFrom         *time.Time
}

// WorthACall says whether someone who fits a job is worth a call again, and
// why (nil: not): in the same role for sameRoleYears or marked Looking out,
// and nobody in touch for quietMonths. Never someone placed, not looking, or
// off limits for the job.
func WorthACall(p Past, now time.Time) *CallAgain {
	looking := p.Availability == "looking"
	switch {
	case p.OffLimits || p.Availability == "placed" || p.Availability == "not_looking",
		p.Touched != nil && p.Touched.After(now.AddDate(0, -quietMonths, 0)),
		!looking && !longInRole(p.Since, now):
		return nil
	}
	return &CallAgain{Company: p.Company, Since: p.Since, Looking: looking, LastContact: p.LastContact, CVFrom: p.CVFrom}
}

// longInRole says whether a role begun then has surely lasted sameRoleYears:
// a year alone counts from its last month.
func longInRole(since string, now time.Time) bool {
	begun, err := time.Parse("2006-01", since)
	if err != nil {
		year, err := time.Parse("2006", since)
		if err != nil {
			return false
		}
		begun = year.AddDate(0, 11, 0)
	}
	return !begun.AddDate(sameRoleYears, 0, 0).After(now)
}

// toldOf is whom a job's owner was ever told of, each once: as worth a call
// again, and when, or as a new possible candidate (nil).
type toldOf map[string]*time.Time

// lately reports someone told of in the last days as worth a call again:
// still on the owner's Today list.
func (t toldOf) lately(id string, now time.Time) bool {
	at := t[id]
	return at != nil && at.After(now.Add(-againFor))
}

// callAgain marks those of a job's possible candidates who are worth a call
// again, and finds more of them further down its best matches (exclude: on
// the job or not for it): those the job's owner was just told of first, so
// that everyone Today names is there, then the best. The hourly check (anew)
// finds only those not told of before.
func (s *Service) callAgain(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, exclude []string, list rankedList, items []Suggestion, anew bool) (
	more []Suggestion, told toldOf, err error,
) {
	if s.deps.Past == nil || !mayReadPast(p) {
		return nil, nil, nil
	}
	rows, err := store.New(tx).ToldOfForJob(ctx, j.ID)
	if err != nil {
		return nil, nil, err
	}
	told = make(toldOf, len(rows))
	for _, r := range rows {
		told[r.CandidateID] = r.AgainAt
	}
	for _, m := range list.further {
		if _, ok := list.why[m.CandidateID]; !ok {
			list.why[m.CandidateID] = m
			list.ids = append(list.ids, m.CandidateID)
		}
	}
	fits := Alertable(items)
	further, err := s.further(ctx, tx, j, exclude, list, items, told, anew)
	if err != nil {
		return nil, nil, err
	}
	past, err := s.deps.Past.Of(ctx, tx, j.CompanyName, append(append([]string{}, fits...), further...))
	if err != nil {
		return nil, nil, err
	}
	now := s.now()
	in := make(map[string]bool, len(fits))
	for _, id := range fits {
		in[id] = true
	}
	for i := range items {
		if known, ok := past[items[i].CandidateID]; ok && in[items[i].CandidateID] {
			items[i].Again = WorthACall(known, now)
		}
	}
	for _, id := range further {
		if len(more) == againShown {
			break
		}
		known, ok := past[id]
		if !ok {
			continue
		}
		again := WorthACall(known, now)
		if again == nil {
			continue
		}
		if no, err := s.consentWithdrawn(ctx, tx, id); err != nil {
			return nil, nil, err
		} else if no {
			continue
		}
		sug := list.suggestion(j, id, nil)
		sug.Again = again
		more = append(more, sug)
	}
	return more, told, nil
}

// mayReadPast: who was in touch is read from the notes and emails.
func mayReadPast(p authz.Principal) bool {
	return p.Can(api.PermissionNotesRead) && p.Can(api.PermissionEmailsRead)
}

// further is who else fits a job as well as those alerted about do, beyond
// the list shown: those just told of first, then the best. Their profiles
// are added to the list's.
func (s *Service) further(ctx context.Context, tx pgx.Tx, j Job, exclude []string, list rankedList, items []Suggestion, told toldOf, anew bool) ([]string, error) {
	skip := make(map[string]bool, len(exclude)+len(items))
	for _, id := range exclude {
		skip[id] = true
	}
	for _, it := range items {
		skip[it.CandidateID] = true
	}
	now := s.now()
	var first, best []string
	for _, id := range list.ids {
		why, ok := list.why[id]
		if !ok || why.Below || skip[id] {
			continue
		}
		skip[id] = true
		_, known := told[id]
		switch {
		case anew && known: // the owner knows
		case told.lately(id, now):
			first = append(first, id)
		case len(best) < againReach && goodFit(why.Why):
			best = append(best, id)
		}
	}
	ids := append(first, best...)
	briefs, err := s.deps.Candidates.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	for id, b := range briefs {
		list.briefs[id] = b
	}
	turned, err := s.turnedDown(ctx, tx, j, ids)
	if err != nil {
		return nil, err
	}
	out := ids[:0]
	for _, id := range ids {
		b, ok := briefs[id]
		if _, no := turned[id]; !ok || no {
			continue
		}
		if f, _ := Guard(j.Title, trimmed(b.Title)); farDown(f) {
			continue
		}
		out = append(out, id)
	}
	return out, nil
}

// goodFit is a strong or good match by meaning.
func goodFit(w api.MeaningWhy) bool {
	return w.Strength == api.MeaningWhyStrengthStrong || w.Strength == api.MeaningWhyStrengthGood
}

// noteCallAgain notes, for the owner's Today list, who the hourly check found
// worth a call again for an open job, once each: known are those of the list
// who were there all along (someone new to HyPlug is told of as a new
// possible candidate), possible.Again those further down. At most againShown
// at a time, so that the next ones come when their time is over.
func (s *Service) noteCallAgain(ctx context.Context, tx pgx.Tx, jobID string, known []string, possible Possible) error {
	was := make(map[string]bool, len(known))
	for _, id := range known {
		was[id] = true
	}
	room, now := againShown, s.now()
	for id := range possible.told {
		if possible.told.lately(id, now) {
			room--
		}
	}
	var ids []string
	for _, it := range possible.Items {
		if _, told := possible.told[it.CandidateID]; it.Again != nil && was[it.CandidateID] && !told {
			ids = append(ids, it.CandidateID)
		}
	}
	for _, it := range possible.Again {
		ids = append(ids, it.CandidateID)
	}
	if ids = ids[:max(0, min(len(ids), room))]; len(ids) == 0 {
		return nil
	}
	q := store.New(tx)
	if _, err := q.AddMatchAlerts(ctx, store.AddMatchAlertsParams{JobID: jobID, CandidateIds: ids, Baseline: true}); err != nil {
		return err
	}
	_, err := q.MarkCallAgain(ctx, store.MarkCallAgainParams{JobID: jobID, CandidateIds: ids})
	return err
}

// CallAgainFor returns, for these jobs, who the hourly check noted as worth a
// call again in the last days and still is (called since, moved on a job, or
// marked not looking: no longer), in the caller's transaction, as the user
// may see them. As NewMatches: without those on the job or not for it, the
// newest first, and nobody without notes:read and emails:read.
func (m *Module) CallAgainFor(ctx context.Context, tx pgx.Tx, p authz.Principal, jobIDs []string) ([]JobMatches, error) {
	return m.service.callAgainFor(ctx, tx, p, jobIDs)
}

func (s *Service) callAgainFor(ctx context.Context, tx pgx.Tx, p authz.Principal, jobIDs []string) ([]JobMatches, error) {
	if s.deps.Past == nil || !mayReadPast(p) || len(jobIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).CallAgainMarked(ctx, store.CallAgainMarkedParams{JobIds: jobIDs, Since: s.now().Add(-againFor)})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	noted := make([]notedFor, len(rows))
	everyone := make([]string, len(rows))
	for i, r := range rows {
		noted[i] = notedFor{JobID: r.JobID, CandidateID: r.CandidateID, At: r.AgainAt}
		everyone[i] = r.CandidateID
	}
	past, err := s.deps.Past.Of(ctx, tx, "", everyone)
	if err != nil {
		return nil, err
	}
	now := s.now()
	return s.byJob(ctx, tx, noted, func(id string) bool {
		known, ok := past[id]
		return ok && WorthACall(known, now) != nil
	})
}
