package leads

// Whom HyPlug tells of a candidate worth pitching (1.279.0): the candidates
// of every fresh lead are found by themselves (the hourly upkeep), one
// person is told once of each lead with someone worth pitching to its
// company, and their Today list shows it for two weeks.

import (
	"context"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const (
	pitchesTold = 3                   // whom a person is told of for one lead, at most
	pitchFor    = 14 * 24 * time.Hour // how long they are told of it
	pitchLeads  = 60                  // leads whose candidates are found by themselves, in an hour
	pitchRows   = 200                 // told of and still to do, looked at
	findAgain   = 20 * time.Hour      // a fresh lead's candidates are found again: someone new may fit
)

// tellOfPitch tells one person of a fresh lead's candidates worth pitching
// to its company, once: whom the company belongs to, else the best
// candidate's recruiter, else who brought the lead in, the first of them who
// may write to companies and see any of these candidates. fits are those who
// fit the ad well, best first.
func (s *Service) tellOfPitch(ctx context.Context, system authz.Principal, leadID string, fits []string) error {
	if s.pitch == nil || len(fits) == 0 {
		return nil
	}
	var worth []string
	var people []authz.Principal
	err := database.InTx(ctx, s.pool, system, func(tx pgx.Tx) error {
		lead, ok, err := s.freshToPitch(ctx, tx, leadID)
		if err != nil || !ok {
			return err
		}
		if worth, err = s.worthPitching(ctx, tx, lead, fits); err != nil || len(worth) == 0 {
			return err
		}
		people, err = s.whomToTell(ctx, tx, lead, worth)
		return err
	})
	if err != nil {
		return err
	}
	for _, p := range people {
		seen, err := s.seenBy(ctx, p, worth)
		if err != nil {
			return err
		}
		if len(seen) == 0 {
			continue
		}
		return database.InTx(ctx, s.pool, system, func(tx pgx.Tx) error {
			if _, ok, err := s.freshToPitch(ctx, tx, leadID); err != nil || !ok { // someone was told, or wrote to them, meanwhile
				return err
			}
			for i, id := range seen[:min(len(seen), pitchesTold)] {
				if err := store.New(tx).TellOfPitch(ctx, store.TellOfPitchParams{LeadID: leadID, CandidateID: id, Position: int16(i), ToldTo: p.UserID}); err != nil { //nolint:gosec // at most pitchesTold
					return err
				}
			}
			return nil
		})
	}
	return nil
}

// whomToTell is who may be told of a lead's pitches, in order.
func (s *Service) whomToTell(ctx context.Context, tx pgx.Tx, l store.JobLead, candidates []string) ([]authz.Principal, error) {
	ids, err := s.pitch.LooksAfter(ctx, tx, l.CompanyID, candidates)
	if err != nil {
		return nil, err
	}
	var out []authz.Principal
	asked := map[string]bool{}
	for _, id := range append(ids, l.CreatedBy) {
		if asked[id] {
			continue
		}
		asked[id] = true
		p, ok, err := s.pitch.ActAs(ctx, tx, id)
		if err != nil {
			return nil, err
		}
		if ok && mayPitch(p) {
			out = append(out, p)
		}
	}
	return out, nil
}

// seenBy is those of these candidates a person may see (and who did not
// withdraw consent), in the same order.
func (s *Service) seenBy(ctx context.Context, p authz.Principal, candidates []string) ([]string, error) {
	var seen map[string]PersonBrief
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) (err error) {
		seen, err = s.candidates.Briefs(ctx, tx, candidates)
		return err
	})
	return slices.DeleteFunc(slices.Clone(candidates), func(id string) bool { _, ok := seen[id]; return !ok }), err
}

// freshToPitch reads a lead, held until the transaction ends; ok: it is
// fresh and open, nobody wrote to its company, and nobody was told of it.
func (s *Service) freshToPitch(ctx context.Context, tx pgx.Tx, leadID string) (store.JobLead, bool, error) {
	r, err := store.New(tx).LeadToPitch(ctx, leadID)
	if database.IsNoRows(err) {
		return store.JobLead{}, false, nil
	}
	l := r.JobLead
	ok := err == nil && !r.Told && (l.Status == statusNew || l.Status == statusToContact) && l.ClosedAt == nil && l.JobID == nil &&
		l.FirstSeenAt.After(time.Now().Add(-InboxDays*24*time.Hour))
	return l, ok, err
}

// worthPitching is those of a lead's candidates who can be pitched to its
// company: none when it is another agency, or has that very job open with
// this one already.
func (s *Service) worthPitching(ctx context.Context, tx pgx.Tx, l store.JobLead, candidates []string) ([]string, error) {
	open, err := s.jobsOpenAt(ctx, tx, []store.JobLead{l})
	if err != nil || jobOpen(l, open) != nil || IsAgency(l.CompanyName) {
		return nil, err
	}
	done, err := store.New(tx).PitchedOnLeads(ctx, store.PitchedOnLeadsParams{Ids: []string{l.ID}, Since: pitchedLately()})
	if err != nil {
		return nil, err
	}
	standings, err := s.pitch.Standings(ctx, tx, []PitchTo{pitchTo(l, candidates)})
	return slices.DeleteFunc(slices.Clone(candidates), func(id string) bool {
		pitched := slices.ContainsFunc(done, func(d store.PitchedOnLeadsRow) bool { return d.CandidateID == id })
		return PitchStateOf(standings[l.ID][id], pitched) != api.LeadPitchStateOk
	}), err
}

// FindForFreshLeads queues finding the candidates of every agency's fresh
// leads, those never found and those found a day ago, so that someone is
// told of the ones worth pitching without anybody opening Leads (the
// worker's hourly upkeep). It returns how many leads were queued.
func (m *Module) FindForFreshLeads(ctx context.Context) (int, error) {
	s := m.service
	if s.people == nil || s.pitch == nil {
		return 0, nil
	}
	now := time.Now()
	since := now.Add(-InboxDays * 24 * time.Hour)
	tenants, err := store.New(s.pool).FreshLeadTenants(ctx, since)
	if err != nil {
		return 0, err
	}
	queued := 0
	for _, tenant := range tenants {
		err := database.InTx(ctx, s.pool, authz.System(tenant), func(tx pgx.Tx) error {
			found := now.Add(-findAgain)
			ids, err := store.New(tx).LeadsToFindPeopleFor(ctx, store.LeadsToFindPeopleForParams{Since: since, FoundBefore: &found, RowLimit: pitchLeads})
			if err != nil {
				return err
			}
			queued += len(ids)
			return s.queuePeople(ctx, tx, tenant, ids, 0)
		})
		if err != nil {
			return queued, err
		}
	}
	return queued, nil
}

// PitchTold is a fresh lead the user was told of, and who of its candidates
// can be pitched to its company as things stand now, best first.
type PitchTold struct {
	LeadID, Title, CompanyName string
	CompanyID                  *string
	Client                     bool // the agency counts the company as a client
	OpenDays                   *int
	ToldAt                     time.Time
	People                     []Pitched
}

// Pitched is a candidate named.
type Pitched struct{ ID, Name string }

// PitchesFor returns the leads the user was told of in the last two weeks
// and is still to do, clients first, then the newest, one per company at a
// time, in the caller's transaction (the dashboard's Today list). None while
// the company was written to in the last days: the follow-up comes first.
func (m *Module) PitchesFor(ctx context.Context, tx pgx.Tx, p authz.Principal) ([]PitchTold, error) {
	s := m.service
	if s.pitch == nil || !mayPitch(p) {
		return nil, nil
	}
	now := time.Now()
	rows, err := store.New(tx).PitchesToldOf(ctx, store.PitchesToldOfParams{Since: now.Add(-pitchFor), ContactedSince: now.AddDate(0, 0, -FollowUpDays), RowLimit: pitchRows})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	var views []*LeadView
	told := map[string]*PitchTo{}
	at := map[string]time.Time{}
	companies := map[string]bool{}
	for _, r := range rows {
		l := r.JobLead
		if to, ok := told[l.ID]; ok {
			to.Candidates = append(to.Candidates, r.CandidateID)
			continue
		}
		if l.CompanyKey != nil {
			if companies[*l.CompanyKey] {
				continue
			}
			companies[*l.CompanyKey] = true
		}
		to := pitchTo(l, []string{r.CandidateID})
		told[l.ID], at[l.ID] = &to, *r.ToldAt
		views = append(views, &LeadView{Lead: l})
	}
	if err := s.withSignals(ctx, tx, views); err != nil {
		return nil, err
	}
	out := make([]PitchTold, 0, len(views))
	for _, v := range views {
		l := v.Lead
		worth, err := s.worthPitching(ctx, tx, l, told[l.ID].Candidates)
		if err != nil {
			return nil, err
		}
		briefs, err := s.candidates.Briefs(ctx, tx, worth)
		if err != nil {
			return nil, err
		}
		t := PitchTold{LeadID: l.ID, Title: l.Title, CompanyName: l.CompanyName, CompanyID: l.CompanyID, ToldAt: at[l.ID]}
		if v.Signals != nil {
			t.Client, t.OpenDays = v.Signals.Client, v.Signals.OpenDays
		}
		for _, id := range worth {
			if b, ok := briefs[id]; ok {
				t.People = append(t.People, Pitched{ID: id, Name: b.Name})
			}
		}
		if len(t.People) > 0 {
			out = append(out, t)
		}
	}
	slices.SortStableFunc(out, func(a, b PitchTold) int {
		switch {
		case a.Client == b.Client:
			return 0
		case a.Client:
			return -1
		}
		return 1
	})
	return out, nil
}
