package jobadder

// The CV check, step 3 (1.206.0): the review. Owners and admins see how
// far the reading is and what it sorted, in groups with counts (one field,
// one sort, one state), each group's people with JobAdder's value beside
// the CV's, and accept or skip them a person at a time or a whole group at
// once. Only people still in the archive change: an accepted fix is undone
// (skipped) while they are there; once brought in, what was used stays.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// decisionsAudited is how many people one audit entry of a decision names.
const decisionsAudited = 500

// CheckGroup is one group of the check: a field, its sort and state, and
// how many people are in it.
type CheckGroup struct {
	Field, Kind, State string
	Count              int
}

// CheckSummary is how far the check is, of the people still in the archive.
type CheckSummary struct {
	People, WithResume, Read, Reading, Failed int
	Groups                                    []CheckGroup
}

// CheckSummary counts the check.
func (s *Service) CheckSummary(ctx context.Context, p authz.Principal) (CheckSummary, error) {
	var out CheckSummary
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		c, err := q.JobadderCvCounts(ctx, s.cvLimit())
		if err != nil {
			return err
		}
		out = CheckSummary{People: int(c.People), WithResume: int(c.WithResume), Read: int(c.Read), Reading: int(c.Reading),
			Failed: int(c.Failed), Groups: []CheckGroup{}}
		groups, err := q.JobadderCvGroups(ctx)
		for _, g := range groups {
			out.Groups = append(out.Groups, CheckGroup{Field: g.Field, Kind: g.Kind, State: g.State, Count: int(g.People)})
		}
		return err
	})
	return out, err
}

// Fix is one person's field as sorted.
type Fix struct {
	PersonID, JobAdderName         string
	Field, Kind, Reason, CV, State string
	JobAdder                       *string
	DecidedAt                      *time.Time
}

// Fixes is a page of one group's people (after the person after).
func (s *Service) Fixes(ctx context.Context, p authz.Principal, field, kind, state, after string, limit int) ([]Fix, bool, error) {
	out := []Fix{}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).JobadderCvFixRows(ctx, store.JobadderCvFixRowsParams{Field: field, Kind: kind, State: state,
			After: after, RowLimit: int32(limit + 1)}) //nolint:gosec // limit is 1..200 per the contract
		for _, r := range rows {
			out = append(out, Fix{PersonID: r.PersonID, JobAdderName: Person{FirstName: r.FirstName, LastName: r.LastName}.FullName(r.JobadderID),
				Field: r.Field, Kind: r.Kind, Reason: r.Reason, JobAdder: r.JobadderValue, CV: r.CvValue, State: r.State, DecidedAt: r.DecidedAt})
		}
		return err
	})
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	return out, more, err
}

// Decision accepts (or skips) the CV's value for some people of a group
// (PersonIDs; nil: the whole group).
type Decision struct {
	Field, Kind, State string
	Accept             bool
	PersonIDs          []string
}

// Decide accepts or skips, as p, and says how many changed. A conflict
// accepted is a person's choice; a fix skipped is undone. Audited by field
// with the people's ids, a few hundred an entry.
func (s *Service) Decide(ctx context.Context, p authz.Principal, d Decision) (int, error) {
	to := StateSkipped
	if d.Accept {
		to = StateAccepted
	}
	if d.State == StatePending && d.Kind == KindFix {
		return 0, apperr.Validation(apperr.FieldErrors{{Field: "state", Message: "a fix is accepted or skipped, never pending"}})
	}
	var changed []string
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		by := p.UserID
		var err error
		changed, err = store.New(tx).DecideJobadderCvFixes(ctx, store.DecideJobadderCvFixesParams{ToState: to, DecidedBy: &by,
			Field: d.Field, Kind: d.Kind, State: d.State, PersonIds: d.PersonIDs})
		if err != nil {
			return err
		}
		for start := 0; start < len(changed); start += decisionsAudited {
			part := changed[start:min(start+decisionsAudited, len(changed))]
			if err := s.audit(ctx, tx, "jobadder.cv_fixes_decided", "jobadder_cv_check", p.TenantID, map[string]any{
				"field": d.Field, "kind": d.Kind, "from": d.State, "to": to, "people": part, "count": len(changed),
			}); err != nil {
				return err
			}
		}
		return nil
	})
	return len(changed), err
}

// PersonCheck is what reading one archive person's résumé found.
type PersonCheck struct {
	Status                  string // not_read, extracting, reading, read or failed
	FileName, Error, Reader *string
	ReadAt                  *time.Time
	Fixes                   []Fix
}

// PersonCheck is an archive person's reading and sorted fields (for those
// who open their files: documents:read, by the contract).
func (s *Service) PersonCheck(ctx context.Context, p authz.Principal, id string) (PersonCheck, error) {
	out := PersonCheck{Status: "not_read", Fixes: []Fix{}}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetJobadderPerson(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("JobAdder record")
		}
		if err != nil {
			return err
		}
		name := Person{FirstName: row.FirstName, LastName: row.LastName}.FullName(row.JobadderID)
		reading, err := q.GetJobadderCvReading(ctx, id)
		switch {
		case err == nil:
			out.Status, out.FileName, out.Reader, out.ReadAt = reading.Status, &reading.FileName, reading.Reader, reading.ReadAt
			out.Error = reading.Error
		case !database.IsNoRows(err):
			return err
		}
		fixes, err := q.JobadderCvFixesOf(ctx, id)
		for _, f := range fixes {
			out.Fixes = append(out.Fixes, Fix{PersonID: id, JobAdderName: name, Field: f.Field, Kind: f.Kind, Reason: f.Reason,
				JobAdder: f.JobadderValue, CV: f.CvValue, State: f.State, DecidedAt: f.DecidedAt})
		}
		return err
	})
	return out, err
}

// accepted are the fixes Bring into HyPlug uses for a person.
func accepted(ctx context.Context, q *store.Queries, personID string) (Accepted, error) {
	rows, err := q.AcceptedJobadderCvFixes(ctx, personID)
	out := Accepted{}
	for _, r := range rows {
		out[r.Field] = r.CvValue
	}
	return out, err
}

// resortCVChecks sorts again what was read of people whose fields a newer
// extraction changed, against their new fields (a person's decision on the
// very same values stays; their résumé is not read again unless it changed).
func (s *Service) resortCVChecks(ctx context.Context, q *store.Queries, ids []string) error {
	if len(ids) == 0 || s.deps.Reader == nil {
		return nil
	}
	rows, err := q.JobadderCvReadingsOf(ctx, ids)
	if err != nil {
		return err
	}
	for _, r := range rows {
		var profile api.ParsedProfile
		if err := json.Unmarshal(r.Profile, &profile); err != nil {
			continue // unreadable: read again at the next run
		}
		var meta json.RawMessage
		if r.Meta != nil {
			meta = json.RawMessage(*r.Meta)
		}
		if _, err := s.sortPerson(ctx, q, r.PersonID, s.deps.Reader.Values(profile), FileDate(meta)); err != nil {
			return err
		}
	}
	return nil
}

func textSHA(text string) string {
	sum := sha256.Sum256([]byte(text))
	return hex.EncodeToString(sum[:])
}
