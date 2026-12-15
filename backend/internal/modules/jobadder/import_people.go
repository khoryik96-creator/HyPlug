package jobadder

// The importer's people: each candidate's whole profile (its own request,
// else its item in a page of candidates; a candidate a note or a file merely
// mentions has no profile there), kept exactly as extracted.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// peopleQuery is each candidate's newest whole profile.
const peopleQuery = `
SELECT DISTINCT ON (r.source_id) r.source_id, r.blob_id, r.pointer, o.part, o.sha256, o.bytes
FROM ja_record r
JOIN ja_fetch f ON f.blob_id = r.blob_id
JOIN ja_task t ON t.id = f.task_id
JOIN ja_object o ON o.blob_id = r.blob_id
WHERE r.entity = 'candidates'
  AND ((t.route = '` + routeCandidate + `' AND r.pointer = '')
    OR (t.route = '` + routeCandidates + `' AND r.pointer ~ '^/items/[0-9]+$'))
ORDER BY r.source_id, (t.route = '` + routeCandidate + `') DESC, f.id DESC`

// located is a record (or a file) and where its object is.
type located struct {
	sourceID, blobID, pointer string
	part                      int
	sha                       string
	size                      int64
}

// read is the record's JSON as extracted (byte for byte).
func (im *importer) read(l located) ([]byte, error) {
	data, err := im.blob(l.blobID, l.part, l.sha, l.size)
	if err != nil {
		return nil, err
	}
	raw, err := RawAt(data, l.pointer)
	if err != nil {
		return nil, fmt.Errorf("record %s of object %s: %w", l.pointer, l.blobID, err)
	}
	return raw, nil
}

func scanLocated(rows pgx.Rows) ([]located, error) {
	defer rows.Close()
	var out []located
	for rows.Next() {
		var l located
		if err := rows.Scan(&l.sourceID, &l.blobID, &l.pointer, &l.part, &l.sha, &l.size); err != nil {
			return nil, err
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// eachBatch runs a staging query of records and hands its rows over a
// batch at a time.
func (im *importer) eachBatch(ctx context.Context, name, query string, each func([]located) error) error {
	return batches(ctx, im.stage, name, query, batchSize, scanLocated, each)
}

// batches runs a staging query and hands its rows over n at a time.
func batches[T any](ctx context.Context, s *stage, name, query string, n int, scan func(pgx.Rows) ([]T, error), each func([]T) error) error {
	c, err := s.cursor(ctx, name, query)
	if err != nil {
		return err
	}
	defer c.close(ctx)
	for {
		rows, err := c.fetch(ctx, n)
		if err != nil {
			return err
		}
		batch, err := scan(rows)
		if err != nil || len(batch) == 0 {
			return err
		}
		if err := each(batch); err != nil {
			return err
		}
	}
}

// person is one profile read for writing.
type person struct {
	jobadderID string
	record     []byte // pay taken out
	sha        string // of the whole record
	pay        []PayField
	original   []byte // the whole record, when pay was taken out
	read       Person
}

func (im *importer) people(ctx context.Context) error {
	if err := im.eachBatch(ctx, "ja_people", peopleQuery, func(batch []located) error {
		people := make([]person, 0, len(batch))
		for _, l := range batch {
			raw, err := im.read(l)
			if err != nil {
				return err
			}
			kept, pay, err := SplitPay(raw)
			if err != nil {
				return fmt.Errorf("candidate %s: %w", l.sourceID, err)
			}
			sum := sha256.Sum256(raw)
			p := person{jobadderID: l.sourceID, record: kept, sha: hex.EncodeToString(sum[:]), pay: pay, read: ReadPerson(raw)}
			if len(pay) > 0 {
				p.original = raw
			}
			people = append(people, p)
		}
		return im.write(ctx, func(tx pgx.Tx) error { return im.writePeople(ctx, tx, people) })
	}); err != nil {
		return err
	}
	var all int
	if err := im.stage.db.QueryRow(ctx, `SELECT count(DISTINCT source_id) FROM ja_record WHERE entity = 'candidates'`).Scan(&all); err != nil {
		return err
	}
	c := &im.counts.People
	im.counts.People.NoProfile = all - (c.Added + c.Updated + c.Unchanged + c.Kept + c.Erased)
	return nil
}

func (im *importer) writePeople(ctx context.Context, tx pgx.Tx, people []person) error {
	q := store.New(tx)
	ids := make([]string, len(people))
	for i, p := range people {
		ids[i] = p.jobadderID
	}
	rows, err := q.JobadderPeopleByJobadderIDs(ctx, ids)
	if err != nil {
		return err
	}
	have := make(map[string]store.JobadderPeopleByJobadderIDsRow, len(rows))
	for _, r := range rows {
		have[r.JobadderID] = r
	}
	var added, updated []string
	c := &im.counts.People
	for _, p := range people {
		old, found := have[p.jobadderID]
		if found && old.ErasedAt != nil {
			c.Erased++ // deleted for good in HyPlug: never brought back (nor their pay kept)
			continue
		}
		if len(p.pay) > 0 {
			c.WithPay++
		}
		switch {
		case found && old.RecordSha256 == p.sha:
			c.Unchanged++
			continue
		case found && old.CandidateID != nil:
			c.Kept++ // brought into HyPlug: the archive row stays as they saw it
			continue
		case found:
			c.Updated++
		default:
			c.Added++
		}
		if im.opts.DryRun {
			continue
		}
		id := old.ID
		if found {
			n, err := q.UpdateJobadderPerson(ctx, store.UpdateJobadderPersonParams{ID: id, Record: string(p.record), RecordSha256: p.sha,
				FirstName: p.read.FirstName, LastName: p.read.LastName, Email: p.read.Email, Phone: p.read.Phone, Mobile: p.read.Mobile,
				CurrentTitle: p.read.Title, CurrentEmployer: p.read.Employer, LastActiveAt: p.read.LastActive, ImportID: im.run})
			if err != nil {
				return err
			}
			if n == 0 { // brought in meanwhile
				c.Updated--
				c.Kept++
				continue
			}
			updated = append(updated, id)
		} else {
			id, err = q.InsertJobadderPerson(ctx, store.InsertJobadderPersonParams{JobadderID: p.jobadderID, Record: string(p.record),
				RecordSha256: p.sha, FirstName: p.read.FirstName, LastName: p.read.LastName, Email: p.read.Email, Phone: p.read.Phone,
				Mobile: p.read.Mobile, CurrentTitle: p.read.Title, CurrentEmployer: p.read.Employer, LastActiveAt: p.read.LastActive,
				ImportID: im.run})
			if err != nil {
				return fmt.Errorf("keeping candidate %s: %w", p.jobadderID, err)
			}
			added = append(added, id)
		}
		if err := im.writePay(ctx, q, id, p); err != nil {
			return err
		}
	}
	if len(added)+len(updated) == 0 {
		return nil
	}
	if err := im.s.resortCVChecks(ctx, q, updated); err != nil { // their fields changed: what their résumé said, sorted again
		return err
	}
	return im.s.audit(ctx, tx, "jobadder.people_imported", "jobadder_import", im.run,
		map[string]any{"added": added, "updated": updated})
}

// writePay keeps a person's pay fields in their own table (or clears them
// when a newer extraction has none).
func (im *importer) writePay(ctx context.Context, q *store.Queries, id string, p person) error {
	if len(p.pay) == 0 {
		return q.DeleteJobadderCompensation(ctx, id)
	}
	return q.SetJobadderCompensation(ctx, store.SetJobadderCompensationParams{PersonID: id, Fields: string(PayJSON(p.pay)), Original: string(p.original)})
}
