package matching

// A new profile checked against the open jobs (1.249.0): each waiting
// candidate is compared with the company's open jobs by meaning and by the
// jobs' distinctive words, the level and function guard pushing down jobs
// far from them; the closest jobs (at most 10 each) are sent to the AI with
// them, one AI candidate search per job (several new profiles together),
// unless the AI read that pair from the same texts already. As the app:
// who may see the readings is decided when they are shown.

import (
	"context"
	"sort"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// newProfile is a waiting candidate, as the shortlist and the AI read them.
type newProfile struct {
	scopeCandidate
	title string
	words string // their CV as WordShare compares it
}

// openJob is an open job a new profile may be checked against.
type openJob struct {
	id, text, version string
	job               Job
}

func (s *Service) checkProfiles(ctx context.Context, tx pgx.Tx, tenantID string, ai *api.AiAccess, due []string, pairs int, slots int64) error {
	if s.watcher == nil {
		return nil
	}
	p := authz.System(tenantID)
	profiles, err := s.newProfiles(ctx, tx, p, due)
	if err != nil || len(profiles) == 0 {
		return err
	}
	jobs, err := s.openJobs(ctx, tx, p)
	if err != nil || len(jobs) == 0 {
		return err
	}
	fits := map[string][]JobFit{} // per candidate
	for _, j := range jobs {
		left, err := s.leftOut(ctx, tx, j.id)
		if err != nil {
			return err
		}
		var among []string
		for id := range profiles {
			if !left[id] {
				among = append(among, id)
			}
		}
		if len(among) == 0 {
			continue
		}
		sort.Strings(among)
		found := MeaningFound{NotMatched: map[string]bool{}}
		if s.deps.Meaning != nil {
			if found, err = s.deps.Meaning.ForJobAmong(ctx, tx, p, j.job.Title, JobMeaningText(j.job), among); err != nil {
				return err
			}
		}
		meaning := map[string]float64{}
		for _, m := range found.Matches {
			meaning[m.CandidateID] = m.Score
		}
		terms := SearchTerms(j.job)
		for _, id := range among {
			if found.NotMatched[id] {
				continue // meaning read them and turned the job down
			}
			c := profiles[id]
			g, _ := Guard(j.job.Title, c.title)
			m, byMeaning := meaning[id]
			fits[id] = append(fits[id], JobFit{JobID: j.id, Score: ShortlistScore(m, byMeaning, WordShare(terms, c.words), g)})
		}
	}
	// Each job's batch: the candidates it is among the closest jobs of, not yet read from the same texts.
	byJob := map[string][]scopeCandidate{}
	best := map[string]float64{}
	text, version := map[string]string{}, map[string]string{}
	for _, j := range jobs {
		text[j.id], version[j.id] = j.text, j.version
	}
	q := store.New(tx)
	for id, f := range fits {
		for _, jf := range Shortlist(f) {
			rows, err := q.PairChecksForJob(ctx, store.PairChecksForJobParams{JobID: jf.JobID, CandidateIds: []string{id}})
			if err != nil {
				return err
			}
			versions := make([]PairCheck, len(rows))
			for i, r := range rows {
				versions[i] = PairCheck{JobHash: r.JobHash, CVHash: r.CvHash}
			}
			if Checked(versions, version[jf.JobID], profiles[id].cvHash) {
				continue
			}
			byJob[jf.JobID] = append(byJob[jf.JobID], profiles[id].scopeCandidate)
			best[jf.JobID] = max(best[jf.JobID], jf.Score)
		}
	}
	order := make([]string, 0, len(byJob))
	for id := range byJob {
		order = append(order, id)
	}
	sort.Slice(order, func(a, b int) bool {
		if best[order[a]] != best[order[b]] {
			return best[order[a]] > best[order[b]]
		}
		return order[a] < order[b]
	})
	sent, batches := 0, 0
	for _, jobID := range order {
		batch := byJob[jobID]
		sort.Slice(batch, func(a, b int) bool { return batch[a].id < batch[b].id })
		for len(batch) > 0 && pairs > 0 && int64(batches) < slots {
			n := min(len(batch), scopeBatch, pairs)
			if err := s.sendScope(ctx, tx, tenantID, ai, jobID, text[jobID], version[jobID], batch[:n], n, true); err != nil {
				return err
			}
			batch, pairs, sent, batches = batch[n:], pairs-n, sent+n, batches+1
		}
	}
	// Counts only: never what a CV or a job says.
	return audit.Record(ctx, tx, audit.Entry{Action: "matching.auto_checked", EntityType: "tenant", EntityID: tenantID,
		Changes: map[string]any{"profiles": len(profiles), "openJobs": len(jobs), "pairs": sent, "jobs": batches}})
}

// newProfiles gathers what the AI and the shortlist read of the waiting
// candidates: those gone, without a CV with text or who withdrew consent
// are left out.
func (s *Service) newProfiles(ctx context.Context, tx pgx.Tx, p authz.Principal, due []string) (map[string]newProfile, error) {
	briefs, err := s.deps.Candidates.Briefs(ctx, tx, due)
	if err != nil {
		return nil, err
	}
	out := map[string]newProfile{}
	for _, id := range due {
		b, ok := briefs[id]
		if !ok {
			continue
		}
		c, ok, err := s.scopeCandidate(ctx, tx, p, id, b.Title)
		if err != nil {
			if err := skipIfExpected(err); err != nil {
				return nil, err
			}
			continue
		}
		if !ok || c.cv == "" {
			continue
		}
		out[id] = newProfile{scopeCandidate: c, title: trimmed(b.Title), words: wordsOf(c.full)}
	}
	return out, nil
}

// openJobs is the company's open jobs (not on hold) with a description or an ad.
func (s *Service) openJobs(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]openJob, error) {
	watched, err := s.watcher.Watched(ctx, tx, autoOpenJobs)
	if err != nil {
		return nil, err
	}
	var out []openJob
	for _, w := range watched {
		if w.Status != "open" {
			continue
		}
		j, err := s.deps.Jobs.ForMatching(ctx, tx, p, w.ID)
		if err != nil {
			if err := skipIfExpected(err); err != nil {
				return nil, err
			}
			continue
		}
		if text, ok := JobText(j); ok {
			out = append(out, openJob{id: w.ID, text: text, version: JobVersion(j), job: j})
		}
	}
	return out, nil
}
