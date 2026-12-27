package jobadder

import (
	"context"
	"encoding/json"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

// Service holds the archive's use cases.
type Service struct {
	pool        *pgxpool.Pool
	files       Files
	deps        Deps
	salaryViews salaryview.Recorder
	bringAll    BringAllLimits // how Bring in all goes about it (bring_all_job.go)
}

// audit records a change (ids, counts and field names only: never a value
// of a record, a note's text or pay).
func (s *Service) audit(ctx context.Context, tx pgx.Tx, action, entityType, entityID string, changes map[string]any) error {
	return audit.Record(ctx, tx, audit.Entry{Action: action, EntityType: entityType, EntityID: entityID, Changes: changes})
}

// Found is an archive person a search found.
type Found struct {
	ID, JobadderID, FullName string
	Email, Phone             *string // their mobile, else their phone
	Title, Employer          *string
	LastActive               *time.Time
	JobAdderName             *string // JobAdder's own name, when their résumé's replaced it (FullName)
	CandidateID              *string // brought in as this candidate (found by JobAdder's name)
}

// Detail is an archive person's page: what the reader may see of it.
type Detail struct {
	Row                    store.JobadderPerson
	Fields                 []Field
	Compensation           []Field // nil without the permission, or none kept
	CompensationRestricted bool
	Notes                  []store.JobadderPersonNotesRow
	NotesRestricted        bool
	Files                  []store.JobadderPersonFilesRow
	FilesRestricted        bool
	Applications           []store.JobadderPersonApplicationsRow
	ApplicationsRestricted bool
	LiveJobs, OnJobs       map[string]bool // of their applications' HyPlug jobs: those still live, and those they are on now
	InHyPlug               *Match          // who they already are in HyPlug (nil once brought in, or no one)
	Alike                  []Alike         // their other JobAdder records
}

// Get is an archive person's page: their fields as extracted, their pay
// (only with candidates.compensation:read; the database refuses it to
// anyone else too), notes (notes:read), files (documents:read) and the jobs
// they were on (pipeline:read).
func (s *Service) Get(ctx context.Context, p authz.Principal, id string) (Detail, error) {
	d := Detail{
		CompensationRestricted: !p.Can(api.PermissionCandidatesCompensationRead),
		NotesRestricted:        !p.Can(api.PermissionNotesRead),
		FilesRestricted:        !p.Can(api.PermissionDocumentsRead),
		ApplicationsRestricted: !p.Can(api.PermissionPipelineRead),
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetJobadderPerson(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("JobAdder record")
		}
		if err != nil {
			return err
		}
		kept, late, err := SplitPay([]byte(row.Record)) // late: pay by a word known only since they were imported
		if err != nil {
			return err
		}
		d.Row, d.Row.Record = row, string(kept)
		if d.Fields, err = Fields(kept); err != nil {
			return err
		}
		if err := s.whoElse(ctx, tx, &d); err != nil {
			return err
		}
		if !d.CompensationRestricted {
			if d.Compensation, err = s.pay(ctx, q, id); err != nil {
				return err
			}
			more, err := PayFields(late)
			if err != nil {
				return err
			}
			d.Compensation = append(d.Compensation, more...)
			if len(d.Compensation) > 0 { // their pay leaves the server for this person
				if err := salaryview.In(ctx, tx, s.salaryViews, salaryview.JobAdder, id); err != nil {
					return err
				}
			}
		}
		if !d.NotesRestricted {
			if d.Notes, err = q.JobadderPersonNotes(ctx, id); err != nil {
				return err
			}
		}
		if !d.FilesRestricted {
			if d.Files, err = q.JobadderPersonFiles(ctx, id); err != nil {
				return err
			}
		}
		if !d.ApplicationsRestricted {
			return s.applicationsOf(ctx, tx, q, row.JobadderID, row.CandidateID, &d)
		}
		return nil
	})
	return d, err
}

// pay is a person's pay fields, listed through (nil when none were kept).
func (s *Service) pay(ctx context.Context, q *store.Queries, id string) ([]Field, error) {
	raw, err := q.GetJobadderCompensation(ctx, id)
	if database.IsNoRows(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var pay []PayField
	if err := json.Unmarshal([]byte(raw), &pay); err != nil {
		return nil, err
	}
	return PayFields(pay)
}

// File opens one of an archive person's files (theirs, or a note's about
// them) to download: its name, the file and its size.
func (s *Service) File(ctx context.Context, p authz.Principal, personID, fileID string) (string, *os.File, int64, error) {
	var file store.JobadderFile
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, err := q.GetJobadderPerson(ctx, personID); database.IsNoRows(err) {
			return apperr.NotFound("JobAdder record")
		} else if err != nil {
			return err
		}
		var err error
		file, err = q.GetJobadderFile(ctx, store.GetJobadderFileParams{ID: fileID, PersonID: personID})
		if database.IsNoRows(err) {
			return apperr.NotFound("file")
		}
		return err
	})
	if err != nil {
		return "", nil, 0, err
	}
	f, err := s.files.Open(file.StorageKey)
	if err != nil {
		return "", nil, 0, err
	}
	return file.FileName, f, file.SizeBytes, nil
}

// peopleNamed names archive people for imported placements (their name as
// shown, and the candidate once brought in).
func (s *Service) peopleNamed(ctx context.Context, tx pgx.Tx, ids []string) (map[string]PersonName, error) {
	rows, err := store.New(tx).JobadderPeopleByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[string]PersonName, len(rows))
	for _, r := range rows {
		out[r.ID] = PersonName{Name: Person{FirstName: r.FirstName, LastName: r.LastName}.FullName(r.JobadderID), CandidateID: r.CandidateID}
	}
	return out, nil
}

// whoElse is who an archive person already is in HyPlug (until brought
// in), and their other JobAdder records.
func (s *Service) whoElse(ctx context.Context, tx pgx.Tx, d *Detail) error {
	k := keyedRow(d.Row)
	people := []keyed{k}
	if err := s.withCV(ctx, tx, people); err != nil {
		return err
	}
	k = people[0]
	alike, err := s.alike(ctx, tx, people)
	if err != nil {
		return err
	}
	d.Alike = alike[k.id]
	if d.Row.CandidateID != nil {
		return nil
	}
	matches, err := s.deps.Candidates.InHyPlug(ctx, tx, []Looking{k.looking()})
	if err == nil && len(matches) == 1 && matches[0].CandidateID != "" {
		d.InHyPlug = &matches[0]
	}
	return err
}
