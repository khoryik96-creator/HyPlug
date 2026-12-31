package matching

// The nightly learning from the AI's scores (learned.go): the worker's
// hourly upkeep queues it for each company once it is due; every candidate
// the AI scored for the company's latest jobs is compared with the job
// again, as possible candidates are now, and what comes of it is saved: a
// few numbers, in use only when they beat the fixed rules on jobs left out,
// and what is remembered from job to job (learned_memory.go). It runs as
// the company's system user and reads no team decision.

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

const (
	learnJobs   = 120       // jobs learned from, those the AI read last first
	learnPerJob = 150       // AI scores of each, from its best to its lowest
	learnHour   = 2         // learned again each night, from this hour of the agency's
	learnSoon   = time.Hour // some jobs are still being read by meaning
	learnWaits  = 6         // then it learns from what is read
)

// tonight is when the next night's learning is due.
func (s *Service) tonight() time.Time {
	zone := s.deps.Zone
	if zone == nil {
		zone = time.UTC
	}
	now := s.now().In(zone)
	at := time.Date(now.Year(), now.Month(), now.Day(), learnHour, 0, 0, 0, zone)
	if !at.After(now) {
		at = at.AddDate(0, 0, 1)
	}
	return at
}

// Learning is what possible candidates learned from the AI's scores, as people see it.
type Learning struct {
	Active            bool
	Readings, Jobs    int
	Agreement, Before float64
	OffBy             float64
	LearnedAt         *time.Time
}

// learnedOf is what was learned and the meaning model its numbers came from.
type learnedOf struct {
	Learned
	Space string
}

func (s *Service) learning(ctx context.Context, tx pgx.Tx) (Learning, error) {
	rows, err := store.New(tx).GetLearning(ctx)
	if err != nil || len(rows) == 0 {
		return Learning{}, err
	}
	r := rows[0]
	return Learning{Active: r.Active, Readings: int(r.Readings), Jobs: int(r.Jobs), Agreement: float64(r.Agreement), Before: float64(r.Before),
		OffBy: float64(r.OffBy), LearnedAt: r.LearnedAt}, nil
}

// learnedNow is what the company's possible candidates are ordered by; false: by the fixed rules.
func (s *Service) learnedNow(ctx context.Context, tx pgx.Tx) (learnedOf, bool, error) {
	rows, err := store.New(tx).GetLearning(ctx)
	if err != nil || len(rows) == 0 || !rows[0].Active {
		return learnedOf{}, false, err
	}
	out := learnedOf{Space: rows[0].Space}
	if err := json.Unmarshal(rows[0].Learned, &out.Learned); err != nil {
		return out, false, err
	}
	out.Learned = out.grown()
	return out, out.usable(), nil
}

// ScheduleLearning queues a company's learning when it is due, unless one
// is waiting or running. Called by the worker's hourly upkeep.
func (m *Module) ScheduleLearning(ctx context.Context, tenantID string) (bool, error) {
	s := m.service
	queued := false
	err := database.InTx(ctx, s.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		rows, err := store.New(tx).GetLearning(ctx)
		if err != nil || (len(rows) > 0 && rows[0].DueAt.After(s.now())) {
			return err
		}
		active, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindMatchLearn}, "learn", string(api.MatchLearnJobLearnScores))
		if err != nil || active {
			return err
		}
		_, err = jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindMatchLearn, api.MatchLearnJob{Learn: api.MatchLearnJobLearnScores})
		queued = err == nil
		return err
	})
	return queued, err
}

// learn learns from the AI's scores, however long that takes: the job stays
// this worker's until it is done.
func (s *Service) learn(ctx context.Context, job jobqueue.Job) error {
	if s.deps.Meaning == nil {
		return nil
	}
	ctx, stop := jobqueue.KeepLease(ctx, s.pool, job)
	defer stop()
	err := s.learnScores(ctx, authz.System(job.TenantID))
	if ctx.Err() != nil { // stopped, not failed: the job's next try learns
		return context.Cause(ctx)
	}
	return err
}

// learnScores compares again everyone the AI scored for the latest jobs, each
// job in a transaction of its own, and saves what that teaches.
func (s *Service) learnScores(ctx context.Context, as authz.Principal) error {
	var jobs []string
	waits := 0
	err := database.InTx(ctx, s.pool, as, func(tx pgx.Tx) error {
		q := store.New(tx)
		rows, err := q.GetLearning(ctx)
		if err != nil {
			return err
		}
		if len(rows) > 0 {
			waits = int(rows[0].Waits)
		}
		jobs, err = q.JobsWithScores(ctx, learnJobs)
		return err
	})
	if err != nil {
		return err
	}
	var scores []aiScore
	people := map[string][]float32{} // each person's vector once, however many jobs they were scored for
	space, waiting := "", 0
	for _, id := range jobs {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		err := database.InTx(ctx, s.pool, as, func(tx pgx.Tx) error {
			j, err := s.deps.Jobs.ForMatching(ctx, tx, as, id)
			if err != nil {
				return err
			}
			if _, ok := JobText(j); !ok {
				return nil
			}
			st, err := s.scopeOf(ctx, tx, id, JobVersion(j))
			if err != nil {
				return err
			}
			got, err := s.readings(ctx, tx, as, j, st)
			if err != nil {
				return err
			}
			if got.waiting {
				waiting++
			}
			if got.space != "" && got.space != space { // the meaning model changed meanwhile: only what it compared
				space, scores = got.space, nil
				clear(people)
			}
			for _, one := range got.scores {
				if vec, ok := people[one.Person]; ok {
					one.Vec = vec
				}
				people[one.Person] = one.Vec
				scores = append(scores, one)
			}
			return nil
		})
		var ae *apperr.Error
		if err != nil && (!errors.As(err, &ae) || ae.Code != api.ErrorCodeNOTFOUND) { // not found: the job is gone
			return err
		}
	}
	if waiting > 0 && (waits < learnWaits || space == "") { // nothing compared (the meaning model is away): what was learned stays
		again := s.now().Add(learnSoon)
		if waits >= learnWaits {
			again = s.tonight()
		}
		return database.InTx(ctx, s.pool, as, func(tx pgx.Tx) error { return store.New(tx).WaitToLearn(ctx, again) })
	}
	lesson := learnFrom(scores)
	return database.InTx(ctx, s.pool, as, func(tx pgx.Tx) error { return s.saveLesson(ctx, tx, as.TenantID, lesson, space) })
}

// jobReadings is a job's AI scores to learn from, each with the numbers its
// candidate is compared by now, and the meaning model that compared them.
// waiting: the job, its key requirements or what the AI praised is still
// being read by meaning.
type jobReadings struct {
	scores  []aiScore
	space   string
	waiting bool
}

// readings compares again those the AI scored for a job (st). Who withdrew
// consent, is in the Bin or has not been read by meaning is left out.
func (s *Service) readings(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, st scopeState) (out jobReadings, err error) {
	var ids []string
	for _, id := range spread(st.results, learnPerJob) {
		if no, err := s.consentWithdrawn(ctx, tx, id); err != nil {
			return out, err
		} else if !no {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return out, nil
	}
	briefs, err := s.deps.Candidates.Briefs(ctx, tx, ids)
	if err != nil {
		return out, err
	}
	words, err := s.deps.CVs.WordRanks(ctx, tx, SearchTerms(j), ids)
	if err != nil {
		return out, err
	}
	hits := make([]CVHit, 0, len(words))
	for _, id := range ids {
		if w, ok := words[id]; ok {
			hits = append(hits, CVHit{CandidateID: id, Rank: w})
		}
	}
	found, err := s.deps.Meaning.Compare(ctx, tx, p, j.Title, JobMeaningText(j), hits, ids)
	if err != nil {
		return out, err
	}
	// Asked for after the job, as wherever a job is ranked, and while it is being read too: both are read together.
	praise, waiting, err := s.praisedByTheOthers(ctx, tx, p, st.results, ids)
	if err != nil {
		return out, err
	}
	key, reading, err := s.keyIn(ctx, tx, p, j, ids)
	if err != nil {
		return out, err
	}
	if found.Outcome.Status != api.MeaningOutcomeStatusReady {
		return jobReadings{waiting: true}, nil // being read, or no meaning model for now
	}
	out.space, out.waiting = found.Space, waiting || reading
	said, err := s.linesSaid(ctx, tx, found.Lines, ids)
	if err != nil {
		return out, err
	}
	whole, vecs, err := s.deps.Meaning.Vectors(ctx, tx, p, j.Title, JobMeaningText(j), ids)
	if err != nil {
		return out, err
	}
	below := map[string]bool{}
	for _, m := range found.Matches {
		below[m.CandidateID] = m.Below
	}
	updated, titles := profilesOf(briefs)
	today := scoreSuggestions(ids, found, hits, updated, s.now(), guardsFor(j.Title, titles))
	x := compared(j, found, briefs, inCVs{words: words, said: said, key: key}, praise)
	for _, id := range ids {
		if _, ok := briefs[id]; !ok {
			continue
		}
		if numbers, ok := x[id]; ok {
			_, byWords := words[id]
			out.scores = append(out.scores, aiScore{
				Job: j.ID, Keyed: len(key.list) > 0, X: numbers, Fit: float64(st.results[id].Fit), Today: today[id],
				Unlisted: below[id] && (!byWords || found.NotMatched[id]), Person: id, Whole: whole, Vec: vecs[id],
			})
		}
	}
	return out, nil
}

// praisedByTheOthers is how near each of these scored candidates is to what
// the AI praised in the others: every second one with the rest's, so nobody
// is compared with what it said of them.
func (s *Service) praisedByTheOthers(ctx context.Context, tx pgx.Tx, p authz.Principal, results map[string]ScopeResult, ids []string) (near map[string]float64, reading bool, err error) {
	var half [2][]string
	for i, id := range ids { // best first
		half[i%2] = append(half[i%2], id)
	}
	near = make(map[string]float64, len(ids))
	for i := range half {
		got, wait, err := s.likeThePraised(ctx, tx, p, results, half[1-i], half[i])
		if err != nil {
			return nil, false, err
		}
		reading = reading || wait
		for id, v := range got {
			near[id] = v
		}
	}
	return near, reading, nil
}

// spread is at most n of a job's scored candidates, evenly from its best
// score to its lowest.
func spread(results map[string]ScopeResult, n int) []string {
	ids := make([]string, 0, len(results))
	for id := range results {
		ids = append(ids, id)
	}
	bestFit(results, ids)
	if len(ids) <= n {
		return ids
	}
	out := make([]string, n)
	for i := range out {
		out[i] = ids[i*(len(ids)-1)/(n-1)]
	}
	return out
}

func (s *Service) saveLesson(ctx context.Context, tx pgx.Tx, tenantID string, l Lesson, space string) error {
	var learned []byte
	if l.Learned.usable() {
		var err error
		if learned, err = json.Marshal(l.Learned); err != nil {
			return err
		}
	}
	if err := store.New(tx).SaveLearning(ctx, store.SaveLearningParams{
		Active: l.Active, Readings: int32(l.Readings), Jobs: int32(l.Jobs), //nolint:gosec // at most learnJobs times learnPerJob
		Agreement: float32(l.Agreement), Before: float32(l.Before), OffBy: float32(l.OffBy), Space: space, Learned: learned, DueAt: s.tonight(),
	}); err != nil {
		return err
	}
	if !l.Active {
		l.Memory = nil
	}
	if err := saveMemory(ctx, tx, l.Memory); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "matching.learned", EntityType: "tenant", EntityID: tenantID,
		Changes: map[string]any{"inUse": l.Active, "scores": l.Readings, "jobs": l.Jobs}})
}
