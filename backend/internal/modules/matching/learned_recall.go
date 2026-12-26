package matching

// The memory of what the AI said on other jobs (learned_memory.go), saved
// at each learning and read back for a job's possible candidates.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// recall is what is remembered for a job, with what the AI has said for the
// job itself so far (st), and how far along that each of these candidates
// lies. Nothing while the job is being read by meaning.
func (s *Service) recall(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, st scopeState, l learnedOf, among []string) (known recalled, along map[string]float64, err error) {
	if l.Memory <= 0 {
		return known, nil, nil
	}
	rows, err := store.New(tx).JobMemories(ctx)
	if err != nil {
		return known, nil, err
	}
	past := make(memory, len(rows))
	for i, r := range rows {
		past[i] = jobMemory{Job: r.JobID, Whole: r.Whole, Taste: r.Taste, People: make(map[string]remembered, len(r.People))}
		for k, id := range r.People {
			past[i].People[id] = remembered{Points: float64(r.Points[k]), Above: float64(r.Above[k])}
		}
	}
	whole, _, err := s.deps.Meaning.Vectors(ctx, tx, p, j.Title, JobMeaningText(j), nil)
	if err != nil || len(whole) == 0 {
		return known, nil, err
	}
	known = past.forJob(whole, j.ID)
	if len(st.results) > 1 { // one score says nothing of who is better
		here, err := s.readings(ctx, tx, p, j, st)
		if err != nil {
			return known, nil, err
		}
		if here.space == l.Space {
			known.andHere(l.Learned, here.scores)
		}
	}
	along, err = s.deps.Meaning.Along(ctx, tx, l.Space, known.toward, among)
	return known, along, err
}

// saveMemory replaces what is remembered (empty: nothing is any more).
func saveMemory(ctx context.Context, tx pgx.Tx, m memory) error {
	q := store.New(tx)
	if err := q.ForgetJobMemories(ctx); err != nil {
		return err
	}
	for _, job := range m {
		row := store.SaveJobMemoryParams{JobID: job.Job, Whole: job.Whole, Taste: job.Taste, People: []string{}, Points: []float32{}, Above: []float32{}}
		for id, r := range job.People {
			row.People, row.Points, row.Above = append(row.People, id), append(row.Points, float32(r.Points)), append(row.Above, float32(r.Above))
		}
		if err := q.SaveJobMemory(ctx, row); err != nil {
			return err
		}
	}
	return nil
}
