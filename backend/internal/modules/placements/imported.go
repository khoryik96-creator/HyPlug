package placements

// Placements imported from JobAdder (1.196.0): hp jobadder-import writes
// them as JobAdder had them, on an imported job, with their salary and fee
// in placement_money like any other (so reports and a client's billing
// count them). Their person may be only in the JobAdder archive, so they
// have no application. Nothing fires for them: no audit action webhooks or
// automations listen for (the importer audits as jobadder.*), no invoice
// email, no guarantee reminder; and they are kept as they were there, never
// changed or invoiced here.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/placements/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Archive names the JobAdder archive's people (jobadder module): who an
// imported placement is about, and the live candidate once brought in.
type Archive interface {
	People(ctx context.Context, tx pgx.Tx, ids []string) (map[string]ArchivePerson, error)
}

// ArchivePerson is one of the archive's people.
type ArchivePerson struct {
	Name        string
	CandidateID *string // brought into HyPlug as this candidate
}

// ShowArchiveWith sets who names imported placements' people. Called by
// internal/app once every module exists.
func (m *Module) ShowArchiveWith(a Archive) { m.service.archive = a }

// Imported is where a placement came from (nil for one recorded here).
type Imported struct {
	From         string  // jobadder
	SourceStatus *string // its status there, as written
	PersonID     *string // its person in the JobAdder archive
}

// ImportedPlacement is a placement as JobAdder had it, read by the importer.
type ImportedPlacement struct {
	JobID          string  // the imported job
	PersonID       *string // the archive person (nil: JobAdder gave no profile)
	CandidateName  *string // as JobAdder wrote it
	SourceStatus   *string
	Status         string // active or cancelled (HyPlug's reading of SourceStatus)
	StartDate      time.Time
	EndDate        *time.Time
	GuaranteeDays  int
	JobTitle       *string
	CompanyName    *string
	JobType        string     // permanent or contract
	CreatedAt      *time.Time // when it was made in JobAdder
	Salary         *Salary    // as written; nil when none could be kept
	FeeAmount      *string
	FeePercent     *string
	FeeCurrency    *string
	SalaryAndFeeOK bool // false: none recorded
}

// ImportPlacement writes (id "") or rewrites an imported placement and its
// salary and fee, in the importer's transaction (the system's, with every
// permission; it audits). It queues nothing and records no audit action
// anything listens for.
func (m *Module) ImportPlacement(ctx context.Context, tx pgx.Tx, id string, in ImportedPlacement) (string, error) {
	q := store.New(tx)
	if id != "" {
		n, err := q.UpdateImportedPlacement(ctx, store.UpdateImportedPlacementParams{
			ID: id, JobOrderID: in.JobID, JobadderPersonID: in.PersonID, CandidateName: in.CandidateName, SourceStatus: in.SourceStatus,
			Status: in.Status, StartDate: in.StartDate, EndDate: in.EndDate, GuaranteeDays: int32(in.GuaranteeDays), //nolint:gosec // 0..365
			JobTitle: in.JobTitle, CompanyName: in.CompanyName, JobType: in.JobType,
		})
		if err != nil {
			return "", err
		}
		if n == 0 {
			id = "" // gone since: made again
		}
	}
	if id == "" {
		var err error
		id, err = q.InsertImportedPlacement(ctx, store.InsertImportedPlacementParams{
			JobOrderID: in.JobID, JobadderPersonID: in.PersonID, CandidateName: in.CandidateName, SourceStatus: in.SourceStatus,
			Status: in.Status, StartDate: in.StartDate, EndDate: in.EndDate, GuaranteeDays: int32(in.GuaranteeDays), //nolint:gosec // 0..365
			JobTitle: in.JobTitle, CompanyName: in.CompanyName, JobType: in.JobType, CreatedAt: in.CreatedAt,
		})
		if err != nil {
			return "", err
		}
	}
	var money *Money
	if in.SalaryAndFeeOK {
		money = &Money{Salary: in.Salary, FeeAmount: in.FeeAmount, FeePercent: in.FeePercent, FeeCurrency: in.FeeCurrency}
	}
	return id, putMoney(ctx, q, id, money)
}

// ImportedOnJobs counts the imported placements on some jobs, whatever the
// user may see (row-level security shows them only to roles that see every
// candidate): the Bin keeps a company whose jobs have one, as it keeps one
// with a placement recorded here (deleting its jobs would delete them).
func (m *Module) ImportedOnJobs(ctx context.Context, tx pgx.Tx, tenantID string, jobIDs []string) (int, error) {
	if len(jobIDs) == 0 {
		return 0, nil
	}
	var n int32
	err := database.AsSystem(ctx, tx, tenantID, func() error {
		var err error
		n, err = store.New(tx).ImportedPlacementsOnJobs(ctx, jobIDs)
		return err
	})
	return int(n), err
}

// appID is a placement's application ("" for an imported one: none).
func appID(r store.Placement) string {
	if r.ApplicationID == nil {
		return ""
	}
	return *r.ApplicationID
}

// importedOf says where a placement came from (nil: recorded here); its
// archive person is left out once gone.
func importedOf(r store.Placement, personGone bool) *Imported {
	if r.ImportedFrom == nil {
		return nil
	}
	im := &Imported{From: *r.ImportedFrom, SourceStatus: r.SourceStatus, PersonID: r.JobadderPersonID}
	if personGone {
		im.PersonID = nil
	}
	return im
}

func errImported() error {
	return notAllowed("This placement came from JobAdder: it is kept as it was there, and its invoice stayed there.")
}

// importedApps is what the views show of imported placements' jobs and
// people: the job (its title and company, when JobAdder's sheet left them
// out) from the jobs module, the person from the archive (the live
// candidate once brought in), else the name JobAdder gave. gone are the
// placements whose archive person is no longer kept (deleted for good in
// HyPlug): there is no record of them to open.
func (s *Service) importedApps(ctx context.Context, tx pgx.Tx, rows []store.Placement) (out map[string]Application, gone map[string]bool, err error) {
	jobIDs, people := []string{}, []string{}
	for _, r := range rows {
		if r.ImportedFrom == nil || r.JobOrderID == nil {
			continue
		}
		jobIDs = append(jobIDs, *r.JobOrderID)
		if r.JobadderPersonID != nil {
			people = append(people, *r.JobadderPersonID)
		}
	}
	out, gone = map[string]Application{}, map[string]bool{}
	if len(jobIDs) == 0 {
		return out, gone, nil
	}
	jobs, err := s.applications.OnJobs(ctx, tx, jobIDs)
	if err != nil {
		return nil, nil, err
	}
	named := map[string]ArchivePerson{}
	if len(people) > 0 && s.archive != nil {
		if named, err = s.archive.People(ctx, tx, people); err != nil {
			return nil, nil, err
		}
	}
	for _, r := range rows {
		if r.ImportedFrom == nil || r.JobOrderID == nil {
			continue
		}
		a := jobs[*r.JobOrderID]
		a.Stage, a.JobID = "placed", *r.JobOrderID
		if r.CandidateName != nil {
			a.CandidateName = *r.CandidateName
		}
		if r.JobadderPersonID != nil {
			if person, ok := named[*r.JobadderPersonID]; ok {
				a.CandidateName = person.Name
				if person.CandidateID != nil {
					a.CandidateID = *person.CandidateID
				}
			} else if s.archive != nil {
				gone[r.ID] = true
			}
		}
		out[r.ID] = a
	}
	return out, gone, nil
}

// importedOn are the imported placements that stand of some applications,
// by application: the one on its job whose archive person is its candidate
// now (applications come over from JobAdder on their own, 1.285.0).
func (s *Service) importedOn(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]store.Placement, error) {
	out := map[string]store.Placement{}
	if len(applicationIDs) == 0 || s.archive == nil {
		return out, nil
	}
	apps, err := s.applications.Briefs(ctx, tx, applicationIDs)
	if err != nil {
		return nil, err
	}
	type place struct{ job, candidate string }
	of, jobIDs := make(map[place]string, len(apps)), make([]string, 0, len(apps))
	for id, a := range apps {
		of[place{a.JobID, a.CandidateID}] = id
		jobIDs = append(jobIDs, a.JobID)
	}
	rows, err := store.New(tx).ImportedPlacementsStanding(ctx, jobIDs)
	if err != nil || len(rows) == 0 {
		return out, err
	}
	ids := make([]string, len(rows))
	for i, r := range rows {
		ids[i] = *r.JobadderPersonID
	}
	people, err := s.archive.People(ctx, tx, ids)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		if c := people[*r.JobadderPersonID].CandidateID; c != nil {
			if id, ok := of[place{*r.JobOrderID, *c}]; ok && out[id].ID == "" {
				out[id] = r
			}
		}
	}
	return out, nil
}

// importedAnyway is importedOn whatever the user may see: row-level security
// shows imported placements only to roles that see every candidate.
func (s *Service) importedAnyway(ctx context.Context, tx pgx.Tx, applicationIDs []string) (out map[string]store.Placement, err error) {
	if len(applicationIDs) == 0 {
		return map[string]store.Placement{}, nil
	}
	tenantID, err := store.New(tx).CurrentTenant(ctx)
	if err != nil {
		return nil, err
	}
	err = database.AsSystem(ctx, tx, tenantID, func() (err error) {
		out, err = s.importedOn(ctx, tx, applicationIDs)
		return err
	})
	return out, err
}

// notInJobAdder refuses a placement for an application JobAdder has one of:
// that one stands, and its fee is counted.
func (s *Service) notInJobAdder(ctx context.Context, tx pgx.Tx, applicationID string) error {
	there, err := s.importedAnyway(ctx, tx, []string{applicationID})
	if err == nil && len(there) > 0 {
		return notAllowed("This placement came over from JobAdder already, with its fee: it is on the Placements page.")
	}
	return err
}

// Recorded reports which of some applications have their placement recorded
// already, here or in JobAdder (its fee is counted), in the caller's
// transaction (the revenue forecast).
func (m *Module) Recorded(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]bool, error) {
	out, err := m.OnApplications(ctx, tx, applicationIDs)
	if err != nil {
		return nil, err
	}
	imported, err := m.service.importedAnyway(ctx, tx, applicationIDs)
	for id := range imported {
		out[id] = true
	}
	return out, err
}

// importedFeeLines are the fees of the imported placements on some jobs (a
// client's) that stood, from a day on (or all).
func importedFeeLines(ctx context.Context, q *store.Queries, jobIDs []string, from, to *time.Time) ([]FeeLine, error) {
	if len(jobIDs) == 0 {
		return nil, nil
	}
	sums, err := q.ImportedFeeTotals(ctx, store.ImportedFeeTotalsParams{JobIds: jobIDs, StartFrom: from, StartTo: to})
	if err != nil {
		return nil, err
	}
	out := make([]FeeLine, len(sums))
	for i, r := range sums {
		out[i] = FeeLine{Status: Active, InvoiceStatus: r.InvoiceStatus, Amount: r.Total, Currency: r.Currency}
	}
	return out, nil
}

// ArchivePeopleInUse are the JobAdder archive people imported placements
// name, in the caller's transaction (hp jobadder-clear keeps them).
func (m *Module) ArchivePeopleInUse(ctx context.Context, tx pgx.Tx) ([]string, error) {
	return store.New(tx).ImportedPlacementPeople(ctx)
}

// ImportedAt returns the clients the JobAdder placements that stand put
// these archive people at (none: left out), in the caller's transaction
// (who is worth a call again, 1.278.0).
func (m *Module) ImportedAt(ctx context.Context, tx pgx.Tx, archivePeople []string) (map[string][]string, error) {
	rows, err := store.New(tx).ImportedPlacedAt(ctx, archivePeople)
	out := make(map[string][]string, len(rows))
	for _, r := range rows {
		out[r.PersonID] = append(out[r.PersonID], r.CompanyName)
	}
	return out, err
}
