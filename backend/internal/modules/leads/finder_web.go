package leads

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// webRankFrom puts a run's saved internet results after its own leads.
const webRankFrom = 1000

// SaveRunWebResults saves internet results of a finished run for its
// candidate: each picked ad becomes a lead (origin "web"), unless it is one
// already, and is found for them. Results not picked are never kept as leads.
func (s *Service) SaveRunWebResults(ctx context.Context, p authz.Principal, runID string, resultIDs []string) (RunView, error) {
	return s.changeResults(ctx, p, runID, func(tx pgx.Tx, q *store.Queries, run store.LeadRun) error {
		picked, err := q.WebResultsByID(ctx, store.WebResultsByIDParams{Ids: resultIDs, RunID: &runID})
		if err != nil {
			return err
		}
		var saved []string
		for _, r := range picked {
			if r.SavedAt != nil {
				continue
			}
			leadID, created, err := leadOfWebResult(ctx, q, r)
			if err != nil {
				return err
			}
			if err := q.SaveWebResult(ctx, store.SaveWebResultParams{ID: r.ID, LeadID: &leadID}); err != nil {
				return err
			}
			if created {
				if err := audit.Record(ctx, tx, audit.Entry{Action: "job_lead.created", EntityType: "job_lead", EntityID: leadID,
					Changes: map[string]any{"companyName": r.CompanyName, "title": r.Title, "origin": OriginWeb, "runId": runID}}); err != nil {
					return err
				}
			}
			n, err := q.InsertSavedMatch(ctx, store.InsertSavedMatchParams{RunID: runID, LeadID: leadID, CandidateID: run.CandidateID,
				Rank: webRankFrom + r.Rank, Relevance: r.Relevance, Why: r.Why})
			if err != nil {
				return err
			}
			if n > 0 {
				saved = append(saved, leadID)
			}
		}
		if err := q.UnignoreForCandidate(ctx, store.UnignoreForCandidateParams{CandidateID: run.CandidateID, LeadIds: saved}); err != nil {
			return err
		}
		for _, id := range saved {
			if err := audit.Record(ctx, tx, audit.Entry{Action: "job_lead.found_for", EntityType: "job_lead", EntityID: id,
				Changes: map[string]any{"candidateId": run.CandidateID, "runId": runID}}); err != nil {
				return err
			}
		}
		return nil
	})
}

// webResultToAPI is an internet result as the API shows it.
func webResultToAPI(r store.LeadWebResult) api.LeadWebResult {
	why := r.Why
	if why == nil {
		why = []string{}
	}
	url := r.Url
	portal := Portal(&url, nil)
	if portal == PortalOther && FinderPortal(&url, nil) == PortalCompanyCareers {
		portal = "company_site" // a careers page of the company's own
	}
	return api.LeadWebResult{
		Id: r.ID, Title: r.Title, CompanyName: r.CompanyName, Location: c.OrNull(r.Location), Url: r.Url,
		Portal: api.LeadPortal(portal), Snippet: c.OrNull(r.Snippet), PostedAt: c.OrNull(r.PostedAt),
		Relevance: int(r.Relevance), Why: why, LeadId: c.OrNull(r.LeadID), AlreadyLead: r.AlreadyLead, Saved: r.SavedAt != nil,
	}
}

func webResultsToAPI(rows []store.LeadWebResult) []api.LeadWebResult {
	out := make([]api.LeadWebResult, len(rows))
	for i, r := range rows {
		out[i] = webResultToAPI(r)
	}
	return out
}
