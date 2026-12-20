package app

// Bola matches a candidate to open jobs (1.225.0): the jobs they are on
// (pipeline module), the jobs the hourly check noted them for (matching
// module) and the recruiter's own open jobs (jobs module), each read as the
// user may see it and never with its salary, in the caller's transaction.

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type assistantJobsFor struct{ m *Modules }

func (a assistantJobsFor) JobsFor(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (assistant.JobsFor, error) {
	jf := assistant.JobsFor{CandidateID: candidateID}
	if !p.Can(api.PermissionJobsRead) {
		jf.NotRead = true
		return jf, nil
	}
	jobs := assistantJobs{a.m.Jobs}
	// read is a job as the user may see it (ok false: removed, or one they may not see).
	read := func(id string) (assistant.Job, bool, error) {
		j, err := jobs.ForAssistant(ctx, tx, p, id)
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
			return j, false, nil
		}
		return j, err == nil, err
	}
	var on []string // the jobs they are on: never suggested again
	if p.Can(api.PermissionPipelineRead) {
		apps, err := a.m.Pipeline.OpenOfCandidate(ctx, tx, candidateID)
		if err != nil {
			return jf, err
		}
		for _, onJob := range apps {
			on = append(on, onJob.JobID)
			j, ok, err := read(onJob.JobID)
			if err != nil {
				return jf, err
			}
			if ok {
				jf.On = append(jf.On, assistant.JobOn{ID: j.ID, Title: j.Title, Company: j.CompanyName, Stage: onJob.Stage})
			}
		}
	}
	noted, err := a.m.Matching.JobsNoting(ctx, tx, candidateID)
	if err != nil {
		return jf, err
	}
	own, err := a.m.Jobs.Open(ctx, tx, deskJobs, []string{p.UserID})
	if err == nil && len(own) == 0 {
		own, err = a.m.Jobs.Open(ctx, tx, deskJobs, nil) // they own none: the agency's
	}
	if err != nil {
		return jf, err
	}
	ids := slices.Clone(noted)
	for _, j := range own {
		ids = append(ids, j.ID)
	}
	seen := map[string]bool{}
	for _, id := range ids {
		if len(jf.Jobs) == assistant.JobsToMatch {
			break
		}
		if seen[id] || slices.Contains(on, id) {
			continue
		}
		seen[id] = true
		if !slices.Contains(noted, id) { // the noted ones are checked already
			// one of theirs they are on (rejected or withdrawn too), or were marked not for: never suggested
			left, err := a.m.Matching.LeftOutOf(ctx, tx, id, candidateID)
			if err != nil {
				return jf, err
			}
			if left {
				continue
			}
		}
		j, ok, err := read(id)
		if err != nil {
			return jf, err
		}
		if ok && (j.Status == "open" || j.Status == "on_hold") {
			jf.Jobs = append(jf.Jobs, assistant.JobToMatch{Job: j, Noted: slices.Contains(noted, id)})
		}
	}
	return jf, nil
}
