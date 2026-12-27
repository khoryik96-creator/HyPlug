package leads

// Whom HyPlug tells of a candidate worth pitching (1.281.0): the candidates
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
		leads := []store.JobLead{lead}
		if err := s.inHyPlug(ctx, tx, leads); err != nil {
			return err
		}
		able, err := s.worthPitching(ctx, tx, leads, map[string][]string{leadID: fits})
		if worth = able[leadID]; err != nil || len(worth) == 0 {
			return err
		}
		people, err = s.whomToTell(ctx, tx, leads[0], worth)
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

// worthPitching is, by lead, those of its candidates who can be pitched to
// its company: none when it is another agency, or has that very job open
// with this one already.
func (s *Service) worthPitching(ctx context.Context, tx pgx.Tx, leads []store.JobLead, candidates map[string][]string) (map[string][]string, error) {
	open, err := s.jobsOpenAt(ctx, tx, leads)
	if err != nil {
		return nil, err
	}
	var to []PitchTo
	var ids []string
	for _, l := range leads {
		if len(candidates[l.ID]) > 0 && jobOpen(l, open) == nil && !IsAgency(l.CompanyName) {
			to = append(to, pitchTo(l, candidates[l.ID]))
			ids = append(ids, l.ID)
		}
	}
	if len(to) == 0 {
		return map[string][]string{}, nil
	}
	done, err := store.New(tx).PitchedOnLeads(ctx, store.PitchedOnLeadsParams{Ids: ids, Since: pitchedLately()})
	if err != nil {
		return nil, err
	}
	pitched := make(map[[2]string]bool, len(done))
	for _, d := range done {
		pitched[[2]string{d.LeadID, d.CandidateID}] = true
	}
	standings, err := s.pitch.Standings(ctx, tx, to)
	if err != nil {
		return nil, err
	}
	out := make(map[string][]string, len(to))
	for _, t := range to {
		for _, id := range t.Candidates {
			if PitchStateOf(standings[t.LeadID][id], pitched[[2]string{t.LeadID, id}]) == api.LeadPitchStateOk {
				out[t.LeadID] = append(out[t.LeadID], id)
			}
		}
	}
	return out, nil
}

// FreshTenants are the agencies with a fresh lead nobody contacted yet
// (the worker's hourly upkeep: no one is signed in).
func (m *Module) FreshTenants(ctx context.Context) ([]string, error) {
	if m.service.people == nil || m.service.pitch == nil {
		return nil, nil
	}
	return store.New(m.service.pool).FreshLeadTenants(ctx, time.Now().Add(-InboxDays*24*time.Hour))
}

// FindForFresh queues finding the candidates of an agency's fresh leads,
// those never found and those found a day ago, so that someone is told of
// the ones worth pitching without anybody opening Leads. It returns how many
// leads were queued.
func (m *Module) FindForFresh(ctx context.Context, tenantID string) (int, error) {
	s := m.service
	now := time.Now()
	found := now.Add(-findAgain)
	var ids []string
	err := database.InTx(ctx, s.pool, authz.System(tenantID), func(tx pgx.Tx) (err error) {
		ids, err = store.New(tx).LeadsToFindPeopleFor(ctx, store.LeadsToFindPeopleForParams{Since: now.Add(-InboxDays * 24 * time.Hour), FoundBefore: &found, RowLimit: pitchLeads})
		if err != nil {
			return err
		}
		return s.queuePeople(ctx, tx, tenantID, ids, 0)
	})
	return len(ids), err
}

// PitchTold is a fresh lead the user was told of, and who of its candidates
// can be pitched to its company as things stand now, best first.
type PitchTold struct {
	LeadID, Title, CompanyName string
	Of                         string // the company, however its ads write its name ("": the ad names none)
	CompanyID                  *string
	Client                     bool // the agency counts the company as a client
	PostedDays                 *int // how many days ago its ad was posted; nil: the ad does not say
	ToldAt                     time.Time
	People                     []ToPitch
}

// ToPitch is a candidate named.
type ToPitch struct{ ID, Name string }

// PitchesFor returns the leads the user was told of in the last two weeks
// and is still to do, with who can still be pitched for each: clients first,
// then the newest, in the caller's transaction (the dashboard's Today list,
// which shows one of a company at a time). None while the company was written
// to in the last days: the follow-up comes first.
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
	var leads []store.JobLead
	told, at := map[string][]string{}, map[string]time.Time{}
	for _, r := range rows {
		l := r.JobLead
		if _, ok := told[l.ID]; !ok {
			at[l.ID] = *r.ToldAt
			leads = append(leads, l)
		}
		told[l.ID] = append(told[l.ID], r.CandidateID)
	}
	if err := s.inHyPlug(ctx, tx, leads); err != nil {
		return nil, err
	}
	worth, err := s.worthPitching(ctx, tx, leads, told)
	if err != nil {
		return nil, err
	}
	var ids []string
	for _, w := range worth {
		ids = append(ids, w...)
	}
	briefs, err := s.candidates.Briefs(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	people := map[string][]ToPitch{}
	var views []*LeadView
	for _, l := range leads {
		for _, id := range worth[l.ID] {
			if b, ok := briefs[id]; ok {
				people[l.ID] = append(people[l.ID], ToPitch{ID: id, Name: b.Name})
			}
		}
		if len(people[l.ID]) > 0 {
			views = append(views, &LeadView{Lead: l})
		}
	}
	if err := s.withSignals(ctx, tx, views); err != nil {
		return nil, err
	}
	out := make([]PitchTold, len(views))
	for i, v := range views {
		l := v.Lead
		t := PitchTold{LeadID: l.ID, Title: l.Title, CompanyName: l.CompanyName, CompanyID: l.CompanyID, ToldAt: at[l.ID], People: people[l.ID]}
		if l.CompanyKey != nil {
			t.Of = *l.CompanyKey
		}
		if v.Signals != nil {
			t.Client = v.Signals.Client
			if l.PostedAt != nil {
				t.PostedDays = v.Signals.OpenDays
			}
		}
		out[i] = t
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
