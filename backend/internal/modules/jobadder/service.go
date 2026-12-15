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

// Search finds archive people not brought in yet: every word in their name
// (JobAdder's, or the one their résumé fixed) or email, or (a phone number)
// the number's digits; and people brought in whose name their résumé
// fixed, by JobAdder's.
func (s *Service) Search(ctx context.Context, p authz.Principal, q string, limit int) ([]Found, bool, error) {
	words, digits := SearchTerms(q)
	if len(words) == 0 && digits == "" {
		return []Found{}, false, nil
	}
	out := []Found{}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).SearchJobadderPeople(ctx, store.SearchJobadderPeopleParams{Words: words, Digits: digits, RowLimit: int32(limit + 1)}) //nolint:gosec // limit is 1..50 per the contract
		if err != nil {
			return err
		}
		for _, r := range rows {
			person := Person{FirstName: r.FirstName, LastName: r.LastName}
			phone := r.Mobile
			if phone == nil {
				phone = r.Phone
			}
			found := Found{ID: r.ID, JobadderID: r.JobadderID, FullName: person.FullName(r.JobadderID), Email: r.Email, Phone: phone,
				Title: r.CurrentTitle, Employer: r.CurrentEmployer, LastActive: r.LastActiveAt, CandidateID: r.CandidateID}
			if r.CvName != nil && *r.CvName != found.FullName {
				jobAdders := found.FullName
				found.FullName, found.JobAdderName = *r.CvName, &jobAdders
			}
			out = append(out, found)
		}
		return nil
	})
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	return out, more, err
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
}

// Get is an archive person's page: their fields as extracted, their pay
// (only with candidates.compensation:read; the database refuses it to
// anyone else too), notes (notes:read) and files (documents:read).
func (s *Service) Get(ctx context.Context, p authz.Principal, id string) (Detail, error) {
	d := Detail{
		CompensationRestricted: !p.Can(api.PermissionCandidatesCompensationRead),
		NotesRestricted:        !p.Can(api.PermissionNotesRead),
		FilesRestricted:        !p.Can(api.PermissionDocumentsRead),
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
		d.Row = row
		if d.Fields, err = Fields([]byte(row.Record)); err != nil {
			return err
		}
		if !d.CompensationRestricted {
			if d.Compensation, err = s.pay(ctx, q, id); err != nil {
				return err
			}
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
