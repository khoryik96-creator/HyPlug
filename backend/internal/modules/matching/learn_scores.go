package matching

// The weekly learning from the AI's scores (learned.go): the worker's
// hourly upkeep queues it for each company once it is due; every candidate
// the AI scored for the company's latest jobs is compared with the job
// again, as possible candidates are now, and what comes of it is saved: a
// few numbers, in use only when they beat the fixed rules on jobs left out.
// It runs as the company's system user and reads no team decision.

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
	learnJobs     = 120 // jobs learned from, those the AI read last first
	learnPerJob   = 150 // AI scores of each, from its best to its lowest
	learnAgain    = 7 * 24 * time.Hour
	learnTomorrow = 24 * time.Hour // not in use yet: more scores may have come
	learnSoon     = time.Hour      // some jobs are still being read by meaning
	learnWaits    = 6              // then it learns from what is read
)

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
	space, waiting := "", 0
	for _, id := range jobs {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		err := database.InTx(ctx, s.pool, as, func(tx pgx.Tx) error {
			got, in, reading, err := s.scoredFor(ctx, tx, as, id)
			if err != nil {
				return err
			}
			if reading {
				waiting++
			}
			if in != "" && in != space { // the meaning model changed meanwhile: only what it compared
				space, scores = in, nil
			}
			scores = append(scores, got...)
			return nil
		})
		var ae *apperr.Error
		if err != nil && (!errors.As(err, &ae) || ae.Code != api.ErrorCodeNOTFOUND) { // not found: the job is gone
			return err
		}
	}
	if waiting > 0 && (waits < learnWaits || space == "") { // nothing compared (the meaning model is away): what was learned stays
		again := learnSoon
		if waits >= learnWaits {
			again = learnTomorrow
		}
		return database.InTx(ctx, s.pool, as, func(tx pgx.Tx) error { return store.New(tx).WaitToLearn(ctx, s.now().Add(again)) })
	}
	lesson := learnFrom(scores)
	return database.InTx(ctx, s.pool, as, func(tx pgx.Tx) error { return s.saveLesson(ctx, tx, as.TenantID, lesson, space) })
}

// scoredFor is a job's AI scores to learn from, each with the numbers its
// candidate is compared by now, and the meaning model that compared them.
// reading: the job, or what the AI praised, is still being read by meaning.
// Who withdrew consent, is in the Bin or has not been read by meaning is
// left out.
func (s *Service) scoredFor(ctx context.Context, tx pgx.Tx, p authz.Principal, jobID string) (out []aiScore, space string, reading bool, err error) {
	j, err := s.deps.Jobs.ForMatching(ctx, tx, p, jobID)
	if err != nil {
		return nil, "", false, err
	}
	if _, ok := JobText(j); !ok {
		return nil, "", false, nil
	}
	st, err := s.scopeOf(ctx, tx, jobID)
	if err != nil {
		return nil, "", false, err
	}
	var ids []string
	for _, id := range spread(st.results, learnPerJob) {
		if no, err := s.consentWithdrawn(ctx, tx, id); err != nil {
			return nil, "", false, err
		} else if !no {
			ids = append(ids, id)
		}
	}
	briefs, err := s.deps.Candidates.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, "", false, err
	}
	words, err := s.deps.CVs.WordRanks(ctx, tx, SearchTerms(j), ids)
	if err != nil {
		return nil, "", false, err
	}
	hits := make([]CVHit, 0, len(words))
	for _, id := range ids {
		if w, ok := words[id]; ok {
			hits = append(hits, CVHit{CandidateID: id, Rank: w})
		}
	}
	praise, reading, err := s.praisedByTheOthers(ctx, tx, p, st.results, ids) // first: read together with the job
	if err != nil {
		return nil, "", false, err
	}
	found, err := s.deps.Meaning.Compare(ctx, tx, p, j.Title, JobMeaningText(j), hits, ids)
	if err != nil || found.Outcome.Status != api.MeaningOutcomeStatusReady {
		return nil, "", true, err // being read, or no meaning model for now
	}
	updated, titles := profilesOf(briefs)
	today := scoreSuggestions(ids, found, hits, updated, s.now(), guardsFor(j.Title, titles))
	x := compared(j, found, briefs, words, praise)
	for _, id := range ids {
		if _, ok := briefs[id]; !ok {
			continue
		}
		if numbers, ok := x[id]; ok {
			out = append(out, aiScore{Job: jobID, X: numbers, Fit: float64(st.results[id].Fit), Today: today[id]})
		}
	}
	return out, found.Space, reading, nil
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
	next := learnTomorrow
	if l.Active {
		next = learnAgain
	}
	var learned []byte
	if l.Learned.usable() {
		var err error
		if learned, err = json.Marshal(l.Learned); err != nil {
			return err
		}
	}
	if err := store.New(tx).SaveLearning(ctx, store.SaveLearningParams{
		Active: l.Active, Readings: int32(l.Readings), Jobs: int32(l.Jobs), //nolint:gosec // at most learnJobs times learnPerJob
		Agreement: float32(l.Agreement), Before: float32(l.Before), OffBy: float32(l.OffBy), Space: space, Learned: learned, DueAt: s.now().Add(next),
	}); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "matching.learned", EntityType: "tenant", EntityID: tenantID,
		Changes: map[string]any{"inUse": l.Active, "scores": l.Readings, "jobs": l.Jobs}})
}
