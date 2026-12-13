package placements

// Placements imported from JobAdder (1.193.0): hp jobadder-import writes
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
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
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

// ArchivePlacements are an archive person's placements in JobAdder, as the
// user may see them (their page).
func (m *Module) ArchivePlacements(ctx context.Context, tx pgx.Tx, p authz.Principal, personID string) ([]View, error) {
	rows, err := store.New(tx).PlacementsOfArchivePerson(ctx, personID)
	if err != nil || len(rows) == 0 {
		return []View{}, err
	}
	views, err := m.service.views(ctx, tx, p, rows)
	if err == nil {
		withoutSalaries(views) // the fee only: the archive page shows no salary
	}
	return views, err
}

// appID is a placement's application ("" for an imported one: none).
func appID(r store.Placement) string {
	if r.ApplicationID == nil {
		return ""
	}
	return *r.ApplicationID
}

// importedOf says where a placement came from (nil: recorded here).
func importedOf(r store.Placement) *Imported {
	if r.ImportedFrom == nil {
		return nil
	}
	return &Imported{From: *r.ImportedFrom, SourceStatus: r.SourceStatus, PersonID: r.JobadderPersonID}
}

func errImported() error {
	return notAllowed("This placement came from JobAdder: it is kept as it was there, and its invoice stayed there.")
}

// importedApps is what the views show of imported placements' jobs and
// people: the job from the jobs module, the person from the archive (the
// live candidate once brought in), else the name JobAdder gave.
func (s *Service) importedApps(ctx context.Context, tx pgx.Tx, rows []store.Placement) (map[string]Application, error) {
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
	out := map[string]Application{}
	if len(jobIDs) == 0 {
		return out, nil
	}
	companies, err := s.applications.JobCompanies(ctx, tx, jobIDs)
	if err != nil {
		return nil, err
	}
	named := map[string]ArchivePerson{}
	if len(people) > 0 && s.archive != nil {
		if named, err = s.archive.People(ctx, tx, people); err != nil {
			return nil, err
		}
	}
	for _, r := range rows {
		if r.ImportedFrom == nil || r.JobOrderID == nil {
			continue
		}
		a := Application{Stage: "placed", JobID: *r.JobOrderID, CompanyID: companies[*r.JobOrderID]}
		if r.CandidateName != nil {
			a.CandidateName = *r.CandidateName
		}
		if r.JobadderPersonID != nil {
			if person, ok := named[*r.JobadderPersonID]; ok {
				a.CandidateName = person.Name
				if person.CandidateID != nil {
					a.CandidateID = *person.CandidateID
				}
			}
		}
		out[r.ID] = a
	}
	return out, nil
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
