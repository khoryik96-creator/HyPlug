package leads

// Pitching candidates to companies that are hiring (1.283.0): who of a
// lead's candidates (people.go) can be pitched to its company, the email
// drafted for a person to send (pitch_rules.go), who was pitched, and one
// person told of each fresh lead with someone worth it. HyPlug itself never
// writes to a company.

import (
	"context"
	"maps"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// PitchTo is a lead's company and the candidates it could be pitched.
type PitchTo struct {
	LeadID, Company string
	CompanyID       *string
	Candidates      []string
}

// CompanyJob is a job a company has open or on hold with the agency.
type CompanyJob struct{ ID, Title string }

// PitchDesk is what pitching needs of the other modules (internal/app), in
// the caller's transaction.
type PitchDesk interface {
	// CompaniesNamed: the companies in HyPlug of these names, by the name (none: left out).
	CompaniesNamed(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error)
	// Standings: what stands against each of these pitches, by lead and candidate.
	Standings(ctx context.Context, tx pgx.Tx, to []PitchTo) (map[string]map[string]Standing, error)
	// JobsOpen: the jobs these companies have open or on hold.
	JobsOpen(ctx context.Context, tx pgx.Tx, companyIDs []string) (map[string][]CompanyJob, error)
	// LooksAfter: whom a company (nil: none in HyPlug) and these candidates belong to, the company's owner first.
	LooksAfter(ctx context.Context, tx pgx.Tx, companyID *string, candidateIDs []string) ([]string, error)
	// ActAs is a user as they sign in; false when they are no longer on the team.
	ActAs(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error)
	// Person is a candidate as the email describes them; not found when p may not see them.
	Person(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (PitchPerson, error)
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
}

// PitchWith sets what pitching needs of the other modules (nil: nobody is pitched).
func (m *Module) PitchWith(d PitchDesk) { m.service.pitch = d }

// Pitched is told, in the same transaction, that p pitched a candidate to a lead's company.
type Pitched func(ctx context.Context, tx pgx.Tx, p authz.Principal, leadID, candidateID string) error

// WhenPitched registers who is told of each candidate pitched: the Today list's Archive.
func (m *Module) WhenPitched(f Pitched) { m.service.pitched = f }

// mayPitch: who may write to companies about leads, and read the candidates.
func mayPitch(p authz.Principal) bool {
	return p.Can(api.PermissionLeadsManage) && p.Can(api.PermissionCandidatesRead)
}

// inHyPlug sets each lead's company in HyPlug where none is linked to it.
func (s *Service) inHyPlug(ctx context.Context, tx pgx.Tx, leads []store.JobLead) error {
	at := make([]*store.JobLead, len(leads))
	for i := range leads {
		at[i] = &leads[i]
	}
	return s.byName(ctx, tx, at)
}

// byName sets the company in HyPlug of each lead that has none linked to it:
// the one of its name (ads name a client without "Sdn Bhd"), unless LinkedIn
// has them as two companies. Only as read: it is not kept on the lead.
func (s *Service) byName(ctx context.Context, tx pgx.Tx, leads []*store.JobLead) error {
	var names []string
	for _, l := range leads {
		if l.CompanyID == nil && !slices.Contains(names, l.CompanyName) {
			names = append(names, l.CompanyName)
		}
	}
	if len(names) == 0 || s.pitch == nil {
		return nil
	}
	found, err := s.pitch.CompaniesNamed(ctx, tx, names)
	if err != nil || len(found) == 0 {
		return err
	}
	pages, err := s.companies.LinkedinPages(ctx, tx, slices.Collect(maps.Values(found)))
	if err != nil {
		return err
	}
	for _, l := range leads {
		if id, ok := found[l.CompanyName]; ok && l.CompanyID == nil && samePage(l.CompanyPage, pages[id]) {
			l.CompanyID = &id
		}
	}
	return nil
}

// jobOpen is the job a lead's company has open with the agency for this very
// ad (nil: none): its candidates are put on it, not pitched.
func jobOpen(l store.JobLead, open map[string][]CompanyJob) *CompanyJob {
	if l.CompanyID == nil {
		return nil
	}
	for _, j := range open[*l.CompanyID] {
		if SameJob(l.Title, j.Title) {
			return &j
		}
	}
	return nil
}

// jobsOpenAt reads the open jobs of these leads' companies.
func (s *Service) jobsOpenAt(ctx context.Context, tx pgx.Tx, leads []store.JobLead) (map[string][]CompanyJob, error) {
	var companies []string
	for _, l := range leads {
		if l.CompanyID != nil && !slices.Contains(companies, *l.CompanyID) {
			companies = append(companies, *l.CompanyID)
		}
	}
	if len(companies) == 0 {
		return map[string][]CompanyJob{}, nil
	}
	return s.pitch.JobsOpen(ctx, tx, companies)
}

func pitchTo(l store.JobLead, candidates []string) PitchTo {
	return PitchTo{LeadID: l.ID, Company: l.CompanyName, CompanyID: l.CompanyID, Candidates: candidates}
}

// withPitches adds to each lead's candidates whether they can be pitched to
// its company, those who were first (also ones no longer among those who
// fit), and the job the company has open for the ad already.
func (s *Service) withPitches(ctx context.Context, tx pgx.Tx, leads []LeadPeople) error {
	ids := make([]string, len(leads))
	for i, l := range leads {
		ids[i] = l.LeadID
	}
	q := store.New(tx)
	rows, err := q.LeadsByID(ctx, ids)
	if err != nil {
		return err
	}
	if err := s.inHyPlug(ctx, tx, rows); err != nil {
		return err
	}
	open, err := s.jobsOpenAt(ctx, tx, rows)
	if err != nil {
		return err
	}
	done, err := q.PitchedOnLeads(ctx, store.PitchedOnLeadsParams{Ids: ids, Since: pitchedLately()})
	if err != nil {
		return err
	}
	var pitched, by []string
	for _, d := range done {
		pitched = append(pitched, d.CandidateID)
		by = append(by, *d.PitchedBy)
	}
	briefs, err := s.candidates.Briefs(ctx, tx, pitched)
	if err != nil {
		return err
	}
	names, err := s.pitch.UserNames(ctx, tx, by)
	if err != nil {
		return err
	}
	byID := make(map[string]store.JobLead, len(rows))
	for _, r := range rows {
		byID[r.ID] = r
	}
	to := make([]PitchTo, 0, len(leads))
	for i := range leads {
		l := &leads[i]
		row := byID[l.LeadID]
		if j := jobOpen(row, open); j != nil {
			l.OpenJob = &JobLink{ID: j.ID, Title: j.Title}
		}
		l.People = pitchedFirst(l.LeadID, l.People, done, briefs, names)
		var others []string
		for _, p := range l.People {
			if p.Pitch == nil {
				others = append(others, p.CandidateId)
			}
		}
		if len(others) > 0 {
			to = append(to, pitchTo(row, others))
		}
	}
	standings, err := s.pitch.Standings(ctx, tx, to)
	if err != nil {
		return err
	}
	for i := range leads {
		for k := range leads[i].People {
			if p := &leads[i].People[k]; p.Pitch == nil {
				p.Pitch = &api.LeadPitch{State: PitchStateOf(standings[leads[i].LeadID][p.CandidateId], false)}
			}
		}
	}
	return nil
}

// pitchedFirst puts those pitched for a lead before its other candidates.
func pitchedFirst(leadID string, people []api.LeadPerson, done []store.PitchedOnLeadsRow, briefs map[string]PersonBrief, names map[string]string) []api.LeadPerson {
	var first []api.LeadPerson
	for _, d := range done {
		b, ok := briefs[d.CandidateID]
		if d.LeadID != leadID || !ok {
			continue
		}
		pitch := &api.LeadPitch{State: api.LeadPitchStatePitched, At: d.PitchedAt}
		if d.OtherTitle != "" {
			pitch.ForTitle = &d.OtherTitle
		}
		if n, ok := names[*d.PitchedBy]; ok {
			pitch.ByName = &n
		}
		at := slices.IndexFunc(people, func(p api.LeadPerson) bool { return p.CandidateId == d.CandidateID })
		switch {
		case at >= 0 && people[at].Pitch == nil && d.OtherTitle != "": // for another ad: where they are listed
			people[at].Pitch = pitch
		case at >= 0 && d.OtherTitle == "":
			person := people[at]
			person.Pitch = pitch
			people = slices.Delete(people, at, at+1)
			first = append(first, person)
		case at < 0 && d.OtherTitle == "" && len(first) < pitchedShown:
			person := personOf(d.CandidateID, b)
			person.Pitch = pitch
			first = append(first, person)
		}
	}
	return append(first, people...)
}

// pitchedShown is the most people pitched for one lead that are listed on it.
const pitchedShown = 10

// pitchedLately: whoever a company was pitched since then is not pitched to
// it again for another ad.
func pitchedLately() time.Time { return time.Now().AddDate(0, 0, -90) }

// PitchEmail is the email pitching a candidate, whom it is about (it does not
// name them), and the company in HyPlug it goes to (nil: not in HyPlug).
type PitchEmail struct {
	Draft
	Candidate string
	CompanyID *string
}

// PitchDraft drafts the email pitching a candidate to a lead's company.
func (s *Service) PitchDraft(ctx context.Context, p authz.Principal, leadID, candidateID string) (PitchEmail, error) {
	var out PitchEmail
	if !mayPitch(p) || s.pitch == nil {
		return out, apperr.New(api.ErrorCodeFORBIDDEN, "You cannot pitch candidates.")
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		v, err := view(ctx, q, leadID)
		if err != nil {
			return err
		}
		leads := []store.JobLead{v.Lead}
		if err := s.inHyPlug(ctx, tx, leads); err != nil {
			return err
		}
		if err := s.checkPitch(ctx, tx, leads[0], candidateID); err != nil {
			return err
		}
		person, err := s.pitch.Person(ctx, tx, p, candidateID)
		if err != nil {
			return err
		}
		names, err := s.candidates.Names(ctx, tx, []string{candidateID})
		if err != nil {
			return err
		}
		ad, err := q.LeadForPeople(ctx, leadID)
		if err != nil {
			return err
		}
		place := ""
		if ad.Location != nil {
			place = *ad.Location
		}
		out = PitchEmail{Draft: PitchDraft(ad.Title, ad.CompanyName, place, ad.Ad, person), Candidate: names[candidateID], CompanyID: leads[0].CompanyID}
		return nil
	})
	return out, err
}

// checkPitch refuses to pitch someone the caller may not see (or who
// withdrew consent), or who is not to be pitched to this company.
func (s *Service) checkPitch(ctx context.Context, tx pgx.Tx, l store.JobLead, candidateID string) error {
	briefs, err := s.candidates.Briefs(ctx, tx, []string{candidateID})
	if err != nil {
		return err
	}
	who, ok := briefs[candidateID]
	if !ok {
		return apperr.NotFound("candidate")
	}
	open, err := s.jobsOpenAt(ctx, tx, []store.JobLead{l})
	if err != nil {
		return err
	}
	if j := jobOpen(l, open); j != nil {
		return apperr.New(api.ErrorCodeJOBLEADPITCHOFF, l.CompanyName+" has this job open in HyPlug: put "+who.Name+" on it instead.").
			WithDetail("reason", "has_job").WithDetail("jobId", j.ID)
	}
	standings, err := s.pitch.Standings(ctx, tx, []PitchTo{pitchTo(l, []string{candidateID})})
	if err != nil {
		return err
	}
	state := PitchStateOf(standings[l.ID][candidateID], false)
	if state == api.LeadPitchStateOk {
		return nil
	}
	return apperr.New(api.ErrorCodeJOBLEADPITCHOFF, who.Name+" "+pitchOffWords[state]+".").WithDetail("reason", string(state))
}

var pitchOffWords = map[api.LeadPitchState]string{
	api.LeadPitchStateWorksThere: "works at this company now",
	api.LeadPitchStateOnTheirJob: "is or was on one of this company's jobs already",
	api.LeadPitchStatePlaced:     "is placed",
	api.LeadPitchStateNotLooking: "is not looking for a job",
}

// NotePitch keeps that a candidate was pitched to a lead's company. The lead
// is marked contacted when nobody had: followed up four days on, by p.
func (s *Service) NotePitch(ctx context.Context, p authz.Principal, leadID, candidateID string) (LeadView, error) {
	var out LeadView
	if !mayPitch(p) {
		return out, apperr.New(api.ErrorCodeFORBIDDEN, "You cannot pitch candidates.")
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		lead, err := q.LeadToPitch(ctx, leadID)
		if database.IsNoRows(err) {
			return apperr.NotFound("lead")
		}
		if err != nil {
			return err
		}
		names, err := s.candidates.Names(ctx, tx, []string{candidateID})
		if err != nil {
			return err
		}
		if _, ok := names[candidateID]; !ok {
			return apperr.NotFound("candidate")
		}
		if err := q.NotePitched(ctx, store.NotePitchedParams{LeadID: leadID, CandidateID: candidateID}); err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "job_lead.pitched", EntityType: "job_lead", EntityID: leadID,
			Changes: map[string]any{"candidateId": candidateID}}); err != nil {
			return err
		}
		if s.pitched != nil {
			if err := s.pitched(ctx, tx, p, leadID, candidateID); err != nil {
				return err
			}
		}
		switch lead.JobLead.Status {
		case statusContacted, statusFollowUp, statusClient: // written to before: as it stands
			if out, err = view(ctx, q, leadID); err != nil {
				return err
			}
			return s.withPages(ctx, tx, []*LeadView{&out})
		}
		contacted := statusContacted
		patch := LeadPatch{}
		patch.Status.Set, patch.Status.Value = true, contacted
		out, err = s.updateIn(ctx, tx, leadID, int(lead.JobLead.Version), patch)
		return err
	})
	return out, err
}
