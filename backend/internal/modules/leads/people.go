package leads

// The candidates who fit each lead's ad (1.171.0): found in the background
// as the app (the matching module: meaning and the ad's words) and kept, so
// every lead shows them at once; found again a week later, or when the ad's
// text changes. Each person sees only those they may see.

import (
	"context"
	"encoding/json"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

const (
	peopleKept   = 10 // kept per lead: some may be ones a viewer may not see
	peopleShown  = 5  // shown per lead
	peopleBatch  = 20 // leads per job
	peopleRounds = 40 // asked again while meaning reads an ad: 40 x 15 s
	peopleWait   = 15 * time.Second
	snippetMax   = 1000
)

// PeopleAd is a lead's ad as candidates are found for it.
type PeopleAd struct {
	Title, Text, CompanyName, Location string
}

func peopleAd(title, text, company string, place *string) PeopleAd {
	ad := PeopleAd{Title: title, Text: text, CompanyName: company}
	if place != nil {
		ad.Location = *place
	}
	return ad
}

// PeopleMatch is a candidate who fits an ad: why meaning found them (nil:
// by the ad's words only) and where their CV has the ad's words.
type PeopleMatch struct {
	CandidateID string
	Why         *api.MeaningWhy
	Snippet     string
	Fits        bool // a strong or good match by meaning, at the ad's level: worth telling someone of (pitches.go)
}

// AdsFit is which of some ads one candidate fits well.
type AdsFit struct {
	Fits    []int // by their place among the ads, where they fit best first
	Reading int   // ads meaning is still reading: ask again in a moment
	Unread  bool  // nothing could be compared: meaning has not read the candidate yet, or cannot read now
}

// People finds the candidates who fit an ad (matching module), best first,
// in the caller's transaction, as p may see them; reading: meaning is still
// reading the ad (ask again in a moment).
type People interface {
	ForAd(ctx context.Context, tx pgx.Tx, p authz.Principal, ad PeopleAd, limit int) (found []PeopleMatch, reading bool, err error)
	// AdsFor says which of these ads one candidate fits well, whoever fits them better.
	AdsFor(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, ads []PeopleAd) (AdsFit, error)
}

// PersonBrief is how a candidate is shown on a lead.
type PersonBrief struct {
	Name  string
	Title *string
}

// FindPeopleWith sets who finds the candidates for leads' ads (nil: none are found).
func (m *Module) FindPeopleWith(p People) { m.service.people = p }

// LeadPeople is a lead's candidates as a viewer sees them.
type LeadPeople struct {
	LeadID  string
	Finding bool
	FoundAt *time.Time
	People  []api.LeadPerson
	OpenJob *JobLink // the company has this very job open with the agency (pitches.go)
}

// People returns the candidates who fit each of these leads, as the user may
// see them, and queues finding them for leads where it is due.
func (s *Service) People(ctx context.Context, p authz.Principal, leadIDs []string) ([]LeadPeople, error) {
	out := []LeadPeople{}
	if !p.Can(api.PermissionCandidatesRead) {
		return out, nil
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		states, err := q.LeadsPeopleState(ctx, leadIDs)
		if err != nil {
			return err
		}
		var queue []string
		for _, st := range states {
			if st.Due && !st.Asked && s.people != nil {
				queue = append(queue, st.ID)
			}
		}
		if err := s.queuePeople(ctx, tx, p.TenantID, queue, 0); err != nil {
			return err
		}
		rows, err := q.LeadPeople(ctx, leadIDs)
		if err != nil {
			return err
		}
		ids := make([]string, 0, len(rows))
		for _, r := range rows {
			ids = append(ids, r.CandidateID)
		}
		briefs, err := s.candidates.Briefs(ctx, tx, ids)
		if err != nil {
			return err
		}
		byLead := shownPeople(rows, briefs, p.Can(api.PermissionDocumentsRead))
		for _, st := range states {
			out = append(out, LeadPeople{LeadID: st.ID, Finding: st.Due && s.people != nil, FoundAt: st.PeopleAt, People: byLead[st.ID]})
		}
		if s.pitch == nil || !mayPitch(p) || len(out) == 0 {
			return nil
		}
		return s.withPitches(ctx, tx, out)
	})
	return out, err
}

// queueDuePeople queues finding the candidates for those of these leads
// whose finding is due and not asked already (nothing when none are found).
func (s *Service) queueDuePeople(ctx context.Context, tx pgx.Tx, tenantID string, leadIDs []string) error {
	if s.people == nil || len(leadIDs) == 0 {
		return nil
	}
	states, err := store.New(tx).LeadsPeopleState(ctx, leadIDs)
	if err != nil {
		return err
	}
	var queue []string
	for _, st := range states {
		if st.Due && !st.Asked {
			queue = append(queue, st.ID)
		}
	}
	return s.queuePeople(ctx, tx, tenantID, queue, 0)
}

// queuePeople queues finding the candidates for these leads, peopleBatch a job.
func (s *Service) queuePeople(ctx context.Context, tx pgx.Tx, tenantID string, ids []string, round int) error {
	if len(ids) == 0 {
		return nil
	}
	if err := store.New(tx).MarkLeadPeopleAsked(ctx, ids); err != nil {
		return err
	}
	at := time.Time{}
	if round > 0 {
		at = time.Now().Add(peopleWait)
	}
	for start := 0; start < len(ids); start += peopleBatch {
		batch := ids[start:min(start+peopleBatch, len(ids))]
		payload := api.LeadPeopleFindJob{LeadIds: batch}
		if round > 0 {
			payload.Round = &round
		}
		if _, err := jobqueue.EnqueueAt(ctx, tx, tenantID, api.JobKindLeadPeopleFind, payload, at); err != nil {
			return err
		}
	}
	return nil
}

// findPeople handles lead_people.find: each lead's candidates found as the
// app and kept, one transaction a lead (a lead is never held while the
// others are ranked); leads whose ads meaning is still reading are asked
// again in a moment (those found by the words kept meanwhile). Safe to run
// again: each lead's list is replaced.
func (s *Service) findPeople(ctx context.Context, job jobqueue.Job) error {
	var payload api.LeadPeopleFindJob
	if err := job.Decode(&payload); err != nil {
		return err
	}
	if s.people == nil {
		return nil
	}
	system := authz.System(job.TenantID)
	var again []string
	for _, id := range payload.LeadIds {
		var fits []string
		err := database.InTx(ctx, s.pool, system, func(tx pgx.Tx) error {
			found, reading, err := s.findFor(ctx, tx, system, id)
			if reading {
				again = append(again, id)
			} else {
				fits = found
			}
			return err
		})
		if err != nil {
			return err
		}
		if err := s.tellOfPitch(ctx, system, id, fits); err != nil {
			return err
		}
	}
	round := 0
	if payload.Round != nil {
		round = *payload.Round
	}
	if len(again) == 0 || round >= peopleRounds {
		return nil
	}
	return database.InTx(ctx, s.pool, system, func(tx pgx.Tx) error {
		return s.queuePeople(ctx, tx, job.TenantID, again, round+1)
	})
}

// findFor finds and keeps one lead's candidates, and returns those who fit
// it well, best first; reading: meaning is still reading its ad (found again
// in a moment). A lead deleted since is skipped.
func (s *Service) findFor(ctx context.Context, tx pgx.Tx, system authz.Principal, id string) (fits []string, reading bool, err error) {
	q := store.New(tx)
	lead, err := q.LeadForPeople(ctx, id)
	if database.IsNoRows(err) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	found, reading, err := s.people.ForAd(ctx, tx, system, peopleAd(lead.Title, lead.Ad, lead.CompanyName, lead.Location), peopleKept)
	if err != nil {
		return nil, false, err
	}
	if err := keepPeople(ctx, q, id, found); err != nil {
		return nil, false, err
	}
	if reading {
		return nil, true, nil
	}
	for _, f := range found {
		if f.Fits {
			fits = append(fits, f.CandidateID)
		}
	}
	return fits, false, q.LeadPeopleFound(ctx, id)
}

// keepPeople replaces a lead's kept candidates.
func keepPeople(ctx context.Context, q *store.Queries, leadID string, found []PeopleMatch) error {
	if err := q.ClearLeadPeople(ctx, leadID); err != nil {
		return err
	}
	for i, f := range found {
		params := store.InsertLeadPersonParams{LeadID: leadID, CandidateID: f.CandidateID, Position: int16(i)} //nolint:gosec // at most peopleKept
		if f.Why != nil {
			why, err := json.Marshal(f.Why)
			if err != nil {
				return err
			}
			params.Why = why
		}
		if snip := cutRunes(f.Snippet, snippetMax); snip != "" {
			params.Snippet = &snip
		}
		if err := q.InsertLeadPerson(ctx, params); err != nil {
			return err
		}
	}
	return nil
}

func cutRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

// shownPeople is each lead's candidates as a viewer sees them: those they
// may see (briefs: the others are missing), in order, at most peopleShown;
// the part of a CV that matched only for those who may read CVs.
func shownPeople(rows []store.LeadPeopleRow, briefs map[string]PersonBrief, mayReadCVs bool) map[string][]api.LeadPerson {
	out := map[string][]api.LeadPerson{}
	for _, r := range rows {
		b, ok := briefs[r.CandidateID]
		if !ok || len(out[r.LeadID]) == peopleShown {
			continue
		}
		person := personOf(r.CandidateID, b)
		var why api.MeaningWhy
		if len(r.Why) > 0 && json.Unmarshal(r.Why, &why) == nil {
			if !mayReadCVs {
				why.Passage = nil
			}
			person.Why = &why
		}
		if mayReadCVs && r.Snippet != nil {
			person.Snippet = r.Snippet
		}
		out[r.LeadID] = append(out[r.LeadID], person)
	}
	return out
}

func personOf(id string, b PersonBrief) api.LeadPerson {
	return api.LeadPerson{CandidateId: id, Name: b.Name, CurrentTitle: apiconv.OrNull(b.Title)}
}

// ListLeadPeople handles POST /v1/job-leads/people.
func (h *HTTP) ListLeadPeople(ctx context.Context, req api.ListLeadPeopleRequestObject) (api.ListLeadPeopleResponseObject, error) {
	got, err := h.svc.People(ctx, authz.MustFromContext(ctx), req.Body.LeadIds)
	if err != nil {
		return nil, err
	}
	items := make([]api.LeadPeople, len(got))
	for i, g := range got {
		people := g.People
		if people == nil {
			people = []api.LeadPerson{}
		}
		items[i] = api.LeadPeople{LeadId: g.LeadID, Finding: g.Finding, FoundAt: g.FoundAt, People: people}
		if g.OpenJob != nil {
			items[i].OpenJob = &api.JobLeadJob{Id: g.OpenJob.ID, Title: g.OpenJob.Title}
		}
	}
	return api.ListLeadPeople200JSONResponse{Items: items}, nil
}
