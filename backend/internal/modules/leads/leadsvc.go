package leads

import (
	"context"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// LeadView is a lead as one user sees it: with their favourite mark, and the
// ad's text when it was asked for (one lead) and saved.
type LeadView struct {
	Lead     store.JobLead
	Favorite bool
	Ad       *store.JobLeadEvidence
	FoundFor []FoundFor // the candidates it was saved for that the user may see
	// CompanyLinkedin is its company's LinkedIn page in HyPlug ("" for none, or no company linked).
	CompanyLinkedin string
	// Signals and Copies (1.170.0): why it is worth a call now, and the same job's open ads on other sites (lists only).
	Signals *Signals
	Copies  []Copy
	Job     *JobLink // the job made from it (1.188.0), while it exists
}

// withPages fills in each lead's company's LinkedIn page (1.161.0), so every
// lead links to its company on LinkedIn, and the job it became (1.188.0). A
// company in HyPlug of the lead's very name is its company, linked or not
// (1.281.0): a client's lead says so, and its follow-up can go to a contact.
func (s *Service) withPages(ctx context.Context, tx pgx.Tx, views []*LeadView) error {
	if err := s.withJobs(ctx, tx, views); err != nil {
		return err
	}
	leads := make([]*store.JobLead, len(views))
	for i, v := range views {
		leads[i] = &v.Lead
	}
	if err := s.byName(ctx, tx, leads); err != nil {
		return err
	}
	var ids []string
	for _, v := range views {
		if v.Lead.CompanyID != nil {
			ids = append(ids, *v.Lead.CompanyID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	pages, err := s.companies.LinkedinPages(ctx, tx, ids)
	if err != nil {
		return err
	}
	for _, v := range views {
		if v.Lead.CompanyID != nil {
			v.CompanyLinkedin = pages[*v.Lead.CompanyID]
		}
	}
	return nil
}

// LeadFilter narrows the list of leads; Cursor is the last id of the page
// before, Limit the page's size.
type LeadFilter struct {
	Status, SourceID, Origin, Site, Q, Cursor, Folder *string
	CandidateID                                       *string // only the leads saved for this candidate
	Open                                              *bool
	Favorites                                         bool
	Limit                                             int
}

// Leads returns a page of leads, newest first, and the cursor of the next
// page (nil on the last).
func (s *Service) Leads(ctx context.Context, p authz.Principal, f LeadFilter) ([]LeadView, *string, error) {
	var rows []store.ListLeadsRow
	var found map[string][]FoundFor
	var out []LeadView
	var ids []string
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		inIDs, err := s.folderItems.IDs(ctx, tx, p, f.Folder)
		if err != nil {
			return err
		}
		rows, err = store.New(tx).ListLeads(ctx, store.ListLeadsParams{
			// One lead per open job, unless the list is of one site, folder, source or candidate (1.170.0), or
			// filtered by status, favourites or words: there the copy hidden may be the very one that matches.
			OnePerJob: f.Site == nil && f.Folder == nil && f.SourceID == nil && f.CandidateID == nil &&
				f.Status == nil && !f.Favorites && f.Q == nil,
			Status: f.Status, SourceID: f.SourceID, Origin: f.Origin, Site: f.Site, Open: f.Open, Q: f.Q, InIds: inIDs,
			Favorites: f.Favorites, CandidateID: f.CandidateID, Cursor: f.Cursor, RowLimit: int32(f.Limit + 1), //nolint:gosec // at most 501
		})
		if err != nil {
			return err
		}
		ids = make([]string, len(rows))
		for i, r := range rows {
			ids[i] = r.JobLead.ID
		}
		if found, err = s.foundFor(ctx, tx, ids); err != nil {
			return err
		}
		if len(rows) > f.Limit {
			rows = rows[:f.Limit]
		}
		out = make([]LeadView, len(rows))
		views := make([]*LeadView, len(rows))
		for i, r := range rows {
			out[i] = LeadView{Lead: r.JobLead, Favorite: r.Favorite, FoundFor: found[r.JobLead.ID]}
			views[i] = &out[i]
		}
		if err := s.withSignals(ctx, tx, views); err != nil {
			return err
		}
		return s.withPages(ctx, tx, views)
	})
	if err != nil {
		return nil, nil, err
	}
	var next *string
	if len(out) == f.Limit && len(ids) > f.Limit {
		last := out[len(out)-1].Lead.ID
		next = &last
	}
	return out, next, nil
}

// Lead returns one lead as it is now, with the ad's text.
func (s *Service) Lead(ctx context.Context, p authz.Principal, id string) (LeadView, error) {
	var out LeadView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		if out, err = view(ctx, store.New(tx), id); err != nil {
			return err
		}
		if err := s.withPages(ctx, tx, []*LeadView{&out}); err != nil {
			return err
		}
		found, err := s.foundFor(ctx, tx, []string{id})
		if err != nil {
			return err
		}
		out.FoundFor = found[id]
		ad, err := store.New(tx).GetLeadEvidence(ctx, id)
		if database.IsNoRows(err) {
			return nil
		}
		out.Ad = &ad
		return err
	})
	return out, err
}

// view reads a lead and the caller's favourite mark on it.
func view(ctx context.Context, q *store.Queries, id string) (LeadView, error) {
	row, err := q.GetLead(ctx, id)
	if database.IsNoRows(err) {
		return LeadView{}, apperr.NotFound("lead")
	}
	if err != nil {
		return LeadView{}, err
	}
	favorite, err := q.LeadFavorite(ctx, id)
	return LeadView{Lead: row, Favorite: favorite}, err
}

// ManualLead is a job ad saved by hand.
type ManualLead struct {
	CompanyName, Title           string
	Location, URL, Notes, AdText *string
	CompanyID                    *string
	PostedAt                     *time.Time
}

func trimmed(s *string) *string {
	if s == nil || strings.TrimSpace(*s) == "" {
		return nil
	}
	t := strings.TrimSpace(*s)
	return &t
}

// adAddressKey checks an ad's address and returns it as kept (a LinkedIn
// job as its plain address) with its key.
func adAddressKey(address *string, errs *apperr.FieldErrors) (*string, *string) {
	if address == nil {
		return nil, nil
	}
	u, err := url.Parse(*address)
	key := URLKey(*address)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || key == "" {
		errs.Add("url", "must be the ad's address, e.g. https://...")
		return address, nil
	}
	if plain := LinkedInJob(key); plain != "" {
		address = &plain
	}
	return address, &key
}

func leadExists(id string) error {
	return apperr.New(api.ErrorCodeJOBLEADEXISTS, "This ad is saved already.").WithDetail("existingLeadId", id)
}

// CreateLead saves a job ad found by hand. An ad saved already (the same
// address, see URLKey) is refused with JOB_LEAD_EXISTS, naming its lead.
func (s *Service) CreateLead(ctx context.Context, p authz.Principal, in ManualLead) (LeadView, error) {
	var errs apperr.FieldErrors
	in.CompanyName, in.Title = strings.Join(strings.Fields(in.CompanyName), " "), strings.Join(strings.Fields(in.Title), " ")
	in.Location, in.URL, in.Notes = trimmed(in.Location), trimmed(in.URL), trimmed(in.Notes)
	if in.CompanyName == "" {
		errs.Add("companyName", "is required")
	}
	if in.Title == "" {
		errs.Add("title", "is required")
	}
	link, key := adAddressKey(in.URL, &errs)
	if err := errs.Err(); err != nil {
		return LeadView{}, err
	}
	var out LeadView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		if err := s.checkCompany(ctx, tx, in.CompanyID); err != nil {
			return err
		}
		q := store.New(tx)
		row, err := q.InsertLead(ctx, store.InsertLeadParams{
			CompanyName: in.CompanyName, CompanyID: in.CompanyID, Title: in.Title, Location: in.Location, Url: link, UrlKey: key,
			Origin: OriginManual, PostedAt: in.PostedAt, Notes: in.Notes,
		})
		if database.IsNoRows(err) {
			saved, err := q.LeadByURLKey(ctx, key)
			if err != nil {
				return err
			}
			return leadExists(saved.ID)
		}
		if err != nil {
			return err
		}
		out = LeadView{Lead: row}
		if err := s.withPages(ctx, tx, []*LeadView{&out}); err != nil {
			return err
		}
		if err := saveAdText(ctx, q, row.ID, in.AdText, false, true); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "job_lead.created", EntityType: "job_lead", EntityID: row.ID,
			Changes: map[string]any{"companyName": in.CompanyName, "title": in.Title, "origin": OriginManual}})
	})
	return out, err
}

// LeadPatch is a partial change of a lead.
type LeadPatch struct {
	Status     apiconv.Change[string]
	Notes      apiconv.Change[*string]
	CompanyID  apiconv.Change[*string]
	FollowUpOn apiconv.Change[*time.Time]
}

func day(t *time.Time) any {
	if t == nil {
		return nil
	}
	return t.Format(time.DateOnly)
}

// UpdateLead changes a lead's status, follow-up date, notes or company.
func (s *Service) UpdateLead(ctx context.Context, p authz.Principal, id string, version int, patch LeadPatch) (LeadView, error) {
	var out LeadView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) (err error) {
		out, err = s.updateIn(ctx, tx, id, version, patch)
		return err
	})
	return out, err
}

// updateIn is UpdateLead in the caller's transaction (a pitch marks its lead contacted).
func (s *Service) updateIn(ctx context.Context, tx pgx.Tx, id string, version int, patch LeadPatch) (LeadView, error) {
	q := store.New(tx)
	before, err := view(ctx, q, id)
	if err != nil {
		return LeadView{}, err
	}
	row := before.Lead
	if int(row.Version) != version {
		return LeadView{}, apperr.StaleVersion("lead")
	}
	status, notes, companyID, followUp := row.Status, row.Notes, row.CompanyID, row.FollowUpOn
	apiconv.Apply(&status, patch.Status)
	apiconv.Apply(&notes, patch.Notes)
	apiconv.Apply(&companyID, patch.CompanyID)
	apiconv.Apply(&followUp, patch.FollowUpOn)
	// Marked contacted: followed up four days on, unless a day was chosen (1.180.0).
	followUp = FirstFollowUp(row.Status, status, patch.FollowUpOn.Set, followUp, s.today(time.Now()))
	notes = trimmed(notes)
	if patch.CompanyID.Set {
		if err := s.checkCompany(ctx, tx, companyID); err != nil {
			return LeadView{}, err
		}
	}
	saved, err := q.UpdateLead(ctx, store.UpdateLeadParams{ID: id, ExpectedVersion: int32(version), Status: status, Notes: notes, CompanyID: companyID, FollowUpOn: followUp}) //nolint:gosec // versions are small
	if database.IsNoRows(err) {
		return LeadView{}, apperr.StaleVersion("lead")
	}
	if err != nil {
		return LeadView{}, err
	}
	out := LeadView{Lead: saved, Favorite: before.Favorite}
	if err := s.withPages(ctx, tx, []*LeadView{&out}); err != nil {
		return LeadView{}, err
	}
	return out, audit.Record(ctx, tx, audit.Entry{Action: "job_lead.updated", EntityType: "job_lead", EntityID: id,
		Changes: audit.Diff(
			map[string]any{"status": row.Status, "notes": row.Notes, "companyId": row.CompanyID, "followUpOn": day(row.FollowUpOn)},
			map[string]any{"status": status, "notes": notes, "companyId": companyID, "followUpOn": day(followUp)})})
}

// SetFavorite adds a lead to the caller's favourites, or takes it out.
func (s *Service) SetFavorite(ctx context.Context, p authz.Principal, id string, favorite bool) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := q.GetLead(ctx, id); database.IsNoRows(err) {
			return apperr.NotFound("lead")
		} else if err != nil {
			return err
		}
		var changed int64
		var err error
		if favorite {
			changed, err = q.AddLeadFavorite(ctx, id)
		} else {
			changed, err = q.RemoveLeadFavorite(ctx, id)
		}
		if err != nil || changed == 0 {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "job_lead.favorite_changed", EntityType: "job_lead", EntityID: id,
			Changes: map[string]any{"favorite": favorite}})
	})
}
