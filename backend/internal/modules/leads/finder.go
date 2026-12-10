package leads

// Lead finder's use cases: start a run for a candidate from one of their
// CVs, read runs and their results, and save or ignore results for the
// candidate. The search itself is a job (finder_jobs.go).

import (
	"context"
	"encoding/json"
	"slices"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// RunView is a Lead finder run as one user sees it: with its candidate's
// name and, when asked for (one run), its results.
type RunView struct {
	Run           store.LeadRun
	Input         api.LeadRunInput
	CandidateName string
	Results       []ResultView // nil: not asked for
	WebResults    []store.LeadWebResult
}

// ResultView is one result of a run.
type ResultView struct {
	Lead      LeadView
	Relevance int
	Why       []string
	Saved     bool
	Ignored   bool
}

// FoundFor is a candidate a lead was saved for.
type FoundFor struct{ CandidateID, Name string }

const oneRunGoing = "lead_run_one_going_idx"

func runBusy(id string) error {
	err := apperr.New(api.ErrorCodeLEADRUNBUSY, "Your Lead finder search is still going; wait for it to finish.")
	if id != "" {
		err = err.WithDetail("runId", id)
	}
	return err
}

func cvNotReadable(why string) error {
	return apperr.New(api.ErrorCodeLEADCVNOTREADABLE, why)
}

// readableCV says why a CV cannot be read for Lead finder ("" when it can).
func readableCV(cv FinderCV) string {
	switch {
	case cv.Source == "formatted":
		return "Choose a CV the candidate sent: a formatted CV is the team's own copy."
	case cv.Binned:
		return "This CV is in the bin."
	case cv.Status != "extracted":
		return "This CV has not been read yet (or could not be read)."
	case strings.TrimSpace(cv.Text) == "":
		return "This CV has no text to read."
	}
	return ""
}

// cleanInput tidies what was asked: words squeezed, each country once, notes
// without amounts of money (they only help work out the role).
func cleanInput(in api.LeadRunInput) (api.LeadRunInput, error) {
	var errs apperr.FieldErrors
	var countries []string
	for _, c := range in.Countries {
		if c = squeeze(c); c != "" && !containsFold(countries, c) {
			countries = append(countries, c)
		}
	}
	if len(countries) == 0 {
		errs.Add("countries", "choose at least one country or region")
	}
	in.Countries = countries
	in.Portals = slices.Compact(in.Portals)
	for _, p := range in.Portals {
		if !slices.Contains(FinderPortals, string(p)) {
			errs.Add("portals", "is not one of Lead finder's sites")
		}
	}
	tidy := func(s *string) *string {
		if s == nil || squeeze(*s) == "" {
			return nil
		}
		t := squeeze(*s)
		return &t
	}
	in.TargetRole, in.Industry = tidy(in.TargetRole), tidy(in.Industry)
	if in.Context != nil {
		ctx := strings.TrimSpace(redact.WithoutMoney(*in.Context))
		in.Context = &ctx
		if ctx == "" {
			in.Context = nil
		}
	}
	if in.Depth == nil {
		d := api.LeadFinderDepth(DepthStandard)
		in.Depth = &d
	}
	if f := in.Filters; f != nil {
		f.MustHave, f.Exclude, f.IncludeCompanies, f.ExcludeCompanies = tidy(f.MustHave), tidy(f.Exclude), tidy(f.IncludeCompanies), tidy(f.ExcludeCompanies)
	}
	return in, errs.Err()
}

// CreateRun starts a Lead finder run for a candidate from one of their CVs.
func (s *Service) CreateRun(ctx context.Context, p authz.Principal, in api.LeadRunInput) (RunView, error) {
	if !p.Can(api.PermissionCandidatesRead) || !p.Can(api.PermissionDocumentsRead) {
		return RunView{}, apperr.New(api.ErrorCodeFORBIDDEN, "Lead finder needs permission to see candidates and their CVs.")
	}
	in, err := cleanInput(in)
	if err != nil {
		return RunView{}, err
	}
	input, err := json.Marshal(in)
	if err != nil {
		return RunView{}, err
	}
	var out RunView
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.LockGoing(ctx); err != nil { // one run or search at a time, even started at once
			return err
		}
		if going, err := q.GoingRun(ctx); err == nil {
			return runBusy(going)
		} else if !database.IsNoRows(err) {
			return err
		}
		if going, err := q.GoingSearch(ctx); err == nil { // one search of the internet at a time
			return searchBusy("searchId", going)
		} else if !database.IsNoRows(err) {
			return err
		}
		names, err := s.candidates.Names(ctx, tx, []string{in.CandidateId})
		if err != nil {
			return err
		}
		if _, ok := names[in.CandidateId]; !ok {
			return apperr.NotFound("candidate")
		}
		cv, err := s.cvs.CVForLeads(ctx, tx, in.DocumentId)
		if database.IsNoRows(err) || (err == nil && cv.CandidateID != in.CandidateId) {
			return apperr.NotFound("CV") // another candidate's CV is not this one's
		}
		if err != nil {
			return err
		}
		if why := readableCV(cv); why != "" {
			return cvNotReadable(why)
		}
		run, err := q.InsertRun(ctx, store.InsertRunParams{CandidateID: in.CandidateId, DocumentID: in.DocumentId, Input: input})
		if database.IsUniqueViolation(err, oneRunGoing) {
			return runBusy("")
		}
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindLeadRunSearch, api.LeadRunSearchJob{RunId: run.ID}); err != nil {
			return err
		}
		out = RunView{Run: run, Input: in, CandidateName: names[in.CandidateId]}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_run.created", EntityType: "lead_run", EntityID: run.ID, Changes: map[string]any{
			"candidateId": in.CandidateId, "documentId": in.DocumentId, "countries": in.Countries, "portals": in.Portals,
		}})
	})
	return out, err
}

// runViews names the runs' candidates (a run whose candidate the caller may
// not see is not among the rows: row-level security). A run whose candidate
// is in the Bin is left out too, as foundFor leaves them out: no run for a
// nameless candidate with a link to nowhere.
func (s *Service) runViews(ctx context.Context, tx pgx.Tx, runs []store.LeadRun) ([]RunView, error) {
	ids := make([]string, 0, len(runs))
	for _, r := range runs {
		ids = append(ids, r.CandidateID)
	}
	names, err := s.candidates.Names(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]RunView, 0, len(runs))
	for _, r := range runs {
		var in api.LeadRunInput
		if err := json.Unmarshal(r.Input, &in); err != nil {
			return nil, err
		}
		name, ok := names[r.CandidateID]
		if !ok {
			continue
		}
		out = append(out, RunView{Run: r, Input: in, CandidateName: name})
	}
	return out, nil
}

// Runs returns Lead finder runs, newest first (of one candidate, when given).
func (s *Service) Runs(ctx context.Context, p authz.Principal, candidateID *string, limit int) ([]RunView, error) {
	var out []RunView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		runs, err := store.New(tx).ListRuns(ctx, store.ListRunsParams{CandidateID: candidateID, RowLimit: int32(limit)}) //nolint:gosec // at most 50
		if err != nil {
			return err
		}
		out, err = s.runViews(ctx, tx, runs)
		return err
	})
	return out, err
}

// Run returns one run with its results.
func (s *Service) Run(ctx context.Context, p authz.Principal, id string) (RunView, error) {
	var out RunView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = s.runIn(ctx, tx, id)
		return err
	})
	return out, err
}

func (s *Service) runIn(ctx context.Context, tx pgx.Tx, id string) (RunView, error) {
	q := store.New(tx)
	run, err := q.GetRun(ctx, id)
	if database.IsNoRows(err) {
		return RunView{}, apperr.NotFound("Lead finder run")
	}
	if err != nil {
		return RunView{}, err
	}
	views, err := s.runViews(ctx, tx, []store.LeadRun{run})
	if err != nil {
		return RunView{}, err
	}
	if len(views) == 0 { // its candidate is in the Bin
		return RunView{}, apperr.NotFound("Lead finder run")
	}
	out := views[0]
	rows, err := q.RunMatches(ctx, id)
	if err != nil {
		return RunView{}, err
	}
	out.Results = make([]ResultView, len(rows))
	leadIDs := make([]string, len(rows))
	for i, r := range rows {
		leadIDs[i] = r.JobLead.ID
		out.Results[i] = ResultView{Lead: LeadView{Lead: r.JobLead, Favorite: r.Favorite}, Relevance: int(r.Relevance), Why: r.Why,
			Saved: r.SavedAt != nil, Ignored: r.Ignored}
	}
	found, err := s.foundFor(ctx, tx, leadIDs)
	if err != nil {
		return RunView{}, err
	}
	pages := make([]*LeadView, len(out.Results))
	for i := range out.Results {
		out.Results[i].Lead.FoundFor = found[leadIDs[i]]
		pages[i] = &out.Results[i].Lead
	}
	if err := s.withPages(ctx, tx, pages); err != nil {
		return RunView{}, err
	}
	out.WebResults, err = webResults(ctx, tx, &id, nil)
	return out, err
}

// foundFor are the candidates each lead was saved for (only those the
// caller may see: row-level security on the results, and their names).
func (s *Service) foundFor(ctx context.Context, tx pgx.Tx, leadIDs []string) (map[string][]FoundFor, error) {
	out := map[string][]FoundFor{}
	if len(leadIDs) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).LeadsFoundFor(ctx, leadIDs)
	if err != nil || len(rows) == 0 {
		return out, err
	}
	var ids []string
	for _, r := range rows {
		if !slices.Contains(ids, r.CandidateID) {
			ids = append(ids, r.CandidateID)
		}
	}
	names, err := s.candidates.Names(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		if name, ok := names[r.CandidateID]; ok {
			out[r.LeadID] = append(out[r.LeadID], FoundFor{CandidateID: r.CandidateID, Name: name})
		}
	}
	return out, nil
}

// SaveResults saves results of a finished run for its candidate: each lead
// is then found for them. A result is one of the company's leads, so no
// second copy of an ad is made; saving one again changes nothing.
func (s *Service) SaveResults(ctx context.Context, p authz.Principal, runID string, leadIDs []string) (RunView, error) {
	return s.changeResults(ctx, p, runID, func(tx pgx.Tx, q *store.Queries, run store.LeadRun) error {
		saved, err := q.SaveMatches(ctx, store.SaveMatchesParams{RunID: runID, LeadIds: leadIDs})
		if err != nil {
			return err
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

// IgnoreResults ignores results for the run's candidate (later runs for them
// leave those leads out, and each of their runs shows them ignored), or takes
// that back in all their runs. Ignoring a result saved for
// them unsaves it: the lead is no longer found for them.
func (s *Service) IgnoreResults(ctx context.Context, p authz.Principal, runID string, leadIDs []string, ignored bool) (RunView, error) {
	return s.changeResults(ctx, p, runID, func(tx pgx.Tx, q *store.Queries, run store.LeadRun) error {
		var changed []string
		var err error
		if ignored {
			changed, err = q.IgnoreMatches(ctx, store.IgnoreMatchesParams{RunID: runID, LeadIds: leadIDs})
		} else { // in all the candidate's runs: an ignore left in one would keep the lead out of later runs
			changed, err = q.UnignoreMatches(ctx, store.UnignoreMatchesParams{CandidateID: run.CandidateID, RunID: runID, LeadIds: leadIDs})
		}
		if err != nil || len(changed) == 0 {
			return err
		}
		if ignored {
			unsaved, err := q.UnsaveForCandidate(ctx, store.UnsaveForCandidateParams{CandidateID: run.CandidateID, LeadIds: changed})
			if err != nil {
				return err
			}
			for _, id := range unsaved {
				if err := audit.Record(ctx, tx, audit.Entry{Action: "job_lead.found_for_removed", EntityType: "job_lead", EntityID: id,
					Changes: map[string]any{"candidateId": run.CandidateID, "runId": runID}}); err != nil {
					return err
				}
			}
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_run.results_ignored", EntityType: "lead_run", EntityID: runID,
			Changes: map[string]any{"candidateId": run.CandidateID, "leadIds": changed, "ignored": ignored}})
	})
}

func (s *Service) changeResults(ctx context.Context, p authz.Principal, runID string, change func(pgx.Tx, *store.Queries, store.LeadRun) error) (RunView, error) {
	var out RunView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		run, err := q.GetRun(ctx, runID)
		if database.IsNoRows(err) {
			return apperr.NotFound("Lead finder run")
		}
		if err != nil {
			return err
		}
		if err := change(tx, q, run); err != nil {
			return err
		}
		out, err = s.runIn(ctx, tx, runID)
		return err
	})
	return out, err
}
