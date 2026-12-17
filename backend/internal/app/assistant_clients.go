package app

// Bola's client history (1.216.0): every job of any status (the newest
// clientHistoryJobs), by client, with its placements, and how far the
// candidates got on the jobs of the clients a question names, from the
// jobs, companies and pipeline modules, in the caller's transaction (as the
// user: row-level security leaves out what they may not see). Days to fill
// are reports' own (reports.TimeToFill), so Bola and the report agree.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/reports"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// clientHistoryJobs is how many jobs Bola reads for the client history.
const clientHistoryJobs = 2000

type assistantClients struct{ m *Modules }

func (a assistantClients) Clients(ctx context.Context, tx pgx.Tx, p authz.Principal, question string) (assistant.ClientHistory, error) {
	var h assistant.ClientHistory
	if !p.Can(api.PermissionJobsRead) {
		h.NotRead = true
		return h, nil
	}
	list, err := a.m.Jobs.History(ctx, tx, clientHistoryJobs+1)
	if err != nil {
		return h, err
	}
	if len(list) > clientHistoryJobs {
		list, h.More = list[:clientHistoryJobs], true
	}
	if len(list) == 0 {
		return h, nil
	}
	since := list[len(list)-1].CreatedAt
	h.Since = &since
	ids, companyIDs := make([]string, len(list)), make([]string, len(list))
	for i, j := range list {
		ids[i], companyIDs[i] = j.ID, j.CompanyID
	}
	names, err := a.m.Companies.Names(ctx, tx, companyIDs)
	if err != nil {
		return h, err
	}
	index := map[string]int{} // company -> its place in h.Clients
	at := map[string]int{}    // job -> its place in its client's jobs
	for _, j := range list {  // newest first
		i, ok := index[j.CompanyID]
		if !ok {
			i = len(h.Clients)
			index[j.CompanyID] = i
			h.Clients = append(h.Clients, assistant.ClientRecord{ID: j.CompanyID, Name: names[j.CompanyID]})
		}
		at[j.ID] = len(h.Clients[i].Jobs)
		h.Clients[i].Jobs = append(h.Clients[i].Jobs, assistant.ClientJob{Title: j.Title, Status: j.Status, Opened: j.CreatedAt, Openings: j.Openings})
	}
	h.Partial = p.Scope().Users != nil // row-level security counts only the candidates they see
	if h.NoFunnel = !p.Can(api.PermissionPipelineRead); h.NoFunnel {
		return h, nil
	}
	// Every job's placements (only the moves to placed: quick), and how far
	// the candidates got only on the jobs of the clients the question names.
	reach, err := a.m.Pipeline.PlacedOf(ctx, tx, ids)
	if err != nil {
		return h, err
	}
	var namedJobs []string
	named := assistant.NamedClients(question, h.Clients)
	for _, j := range list {
		if slices.Contains(named, j.CompanyID) {
			namedJobs = append(namedJobs, j.ID)
		}
	}
	full, err := a.m.Pipeline.ReachOf(ctx, tx, namedJobs)
	if err != nil {
		return h, err
	}
	reach = append(reach, full...) // a named job's full reach after its placements: it wins
	byID := make(map[string]jobs.HistoryJob, len(list))
	for _, j := range list {
		byID[j.ID] = j
	}
	first := map[string]time.Time{} // job -> its first placement
	for _, r := range reach {
		j := byID[r.JobID]
		job := &h.Clients[index[j.CompanyID]].Jobs[at[r.JobID]]
		job.Added, job.Submitted, job.Interviewed, job.Offered, job.Placed = r.Added, r.Submitted, r.Interviewed, r.Offered, r.Placed
		if r.FirstPlaced != nil {
			first[r.JobID] = *r.FirstPlaced
		}
	}
	fills := map[string][]reports.Fill{} // by company
	for id, placedAt := range first {
		j := byID[id]
		fills[j.CompanyID] = append(fills[j.CompanyID], reports.Fill{JobID: id, JobOpened: j.CreatedAt, AppCreated: j.CreatedAt, PlacedAt: placedAt})
	}
	for companyID, f := range fills {
		c := &h.Clients[index[companyID]]
		times := reports.TimeToFill(f)
		c.MedianDaysToFill = times.MedianDaysToFill
		for _, jf := range times.Jobs {
			d := jf.DaysToFill
			c.Jobs[at[jf.JobID]].DaysToFill = &d
		}
	}
	return h, nil
}
