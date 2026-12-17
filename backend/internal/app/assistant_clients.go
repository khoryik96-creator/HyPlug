package app

// Bola's client history (1.216.0): every job of any status (the newest
// clientHistoryJobs), by client, with how far its candidates got, from the
// jobs, companies and pipeline modules, in the caller's transaction (as the
// user: row-level security leaves out what they may not see). Days to fill
// are reports' own (reports.TimeToFill), so Bola and the report agree.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/reports"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// clientHistoryJobs is how many jobs Bola reads for the client history.
const clientHistoryJobs = 2000

type assistantClients struct{ m *Modules }

func (a assistantClients) Clients(ctx context.Context, tx pgx.Tx, p authz.Principal) (assistant.ClientHistory, error) {
	var h assistant.ClientHistory
	if !p.Can(api.PermissionJobsRead) {
		h.NotRead = true
		return h, nil
	}
	jobs, err := a.m.Jobs.History(ctx, tx, clientHistoryJobs+1)
	if err != nil {
		return h, err
	}
	if len(jobs) > clientHistoryJobs {
		jobs, h.More = jobs[:clientHistoryJobs], true
	}
	if len(jobs) == 0 {
		return h, nil
	}
	since := jobs[len(jobs)-1].CreatedAt
	h.Since = &since
	ids, companyIDs := make([]string, len(jobs)), make([]string, len(jobs))
	for i, j := range jobs {
		ids[i], companyIDs[i] = j.ID, j.CompanyID
	}
	names, err := a.m.Companies.Names(ctx, tx, companyIDs)
	if err != nil {
		return h, err
	}
	reach := map[string]pipeline.JobReach{}
	if h.NoFunnel = !p.Can(api.PermissionPipelineRead); !h.NoFunnel {
		rows, err := a.m.Pipeline.ReachOf(ctx, tx, ids)
		if err != nil {
			return h, err
		}
		for _, r := range rows {
			reach[r.JobID] = r
		}
	}
	index := map[string]int{}            // company -> its place in h.Clients
	at := map[string]int{}               // job -> its place in its client's jobs
	fills := map[string][]reports.Fill{} // by company
	for _, j := range jobs {             // newest first
		i, ok := index[j.CompanyID]
		if !ok {
			i = len(h.Clients)
			index[j.CompanyID] = i
			h.Clients = append(h.Clients, assistant.ClientRecord{ID: j.CompanyID, Name: names[j.CompanyID]})
		}
		r := reach[j.ID]
		at[j.ID] = len(h.Clients[i].Jobs)
		h.Clients[i].Jobs = append(h.Clients[i].Jobs, assistant.ClientJob{Title: j.Title, Status: j.Status, Opened: j.CreatedAt, Openings: j.Openings,
			Added: r.Added, Submitted: r.Submitted, Interviewed: r.Interviewed, Offered: r.Offered, Placed: r.Placed})
		if r.FirstPlaced != nil {
			fills[j.CompanyID] = append(fills[j.CompanyID], reports.Fill{JobID: j.ID, JobOpened: j.CreatedAt, AppCreated: j.CreatedAt, PlacedAt: *r.FirstPlaced})
		}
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
