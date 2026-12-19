package jobadder

// Part 2's records (companies, contacts, jobs, placements): each one's
// newest whole representation (its own request, else its item in a page of
// them, else its item in a listing of another's: a company's jobs), kept as
// extracted in jobadder_record (pay fields apart) with the HyPlug record it
// is. A record unchanged since the last run is left as it is.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// recordsQuery is each record of an entity at its best: its detail, else
// an item of its own listing, else an item of another listing; the newest.
func recordsQuery(entity, detail string, lists ...string) string {
	quoted := make([]string, len(lists))
	for i, l := range lists {
		quoted[i] = "'" + l + "'"
	}
	return fmt.Sprintf(`
SELECT DISTINCT ON (r.source_id) r.source_id, r.blob_id, r.pointer, o.part, o.sha256, o.bytes
FROM ja_record r
JOIN ja_fetch f ON f.blob_id = r.blob_id
JOIN ja_task t ON t.id = f.task_id
JOIN ja_object o ON o.blob_id = r.blob_id
WHERE r.entity = '%s'
  AND ((t.route = '%s' AND r.pointer = '') OR (t.route IN (%s) AND r.pointer ~ '^/items/[0-9]+$'))
ORDER BY r.source_id, (t.route = '%s') DESC, (t.route = '%s') DESC, f.id DESC`,
		entity, detail, strings.Join(quoted, ", "), detail, lists[0])
}

// rec is one record read for writing.
type rec struct {
	jobadderID string
	raw        []byte // the whole record, to read
	kept       []byte // pay taken out, to keep
	pay        []PayField
	sha        string
	old        *store.JobadderRecordsByJobadderIDsRow // as kept by an earlier run
	again      bool                                   // written again though unchanged: a job given its contact made live since (1.226.1)
}

// outcome is the HyPlug record a JobAdder one is (or why it is not).
type outcome struct {
	target    *string
	version   *int32
	matchedBy string
	leftOut   string
}

func sha256Hex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func opt(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// eachRecord reads an entity's records a batch at a time, with what an
// earlier run kept of them, and hands each batch to f in one write
// transaction.
func (im *importer) eachRecord(ctx context.Context, entity, query string, f func(ctx context.Context, tx pgx.Tx, batch []rec) error) error {
	return im.eachBatch(ctx, "ja_"+entity, query, func(batch []located) error {
		recs := make([]rec, 0, len(batch))
		ids := make([]string, 0, len(batch))
		for _, l := range batch {
			raw, err := im.read(l)
			if err != nil {
				return err
			}
			kept, pay, err := SplitPay(raw)
			if err != nil {
				return fmt.Errorf("%s %s: %w", entity, l.sourceID, err)
			}
			recs = append(recs, rec{jobadderID: l.sourceID, raw: raw, kept: kept, pay: pay, sha: sha256Hex(raw)})
			ids = append(ids, l.sourceID)
		}
		return im.write(ctx, func(tx pgx.Tx) error {
			rows, err := store.New(tx).JobadderRecordsByJobadderIDs(ctx, store.JobadderRecordsByJobadderIDsParams{Entity: entity, JobadderIds: ids})
			if err != nil {
				return err
			}
			have := make(map[string]*store.JobadderRecordsByJobadderIDsRow, len(rows))
			for i := range rows {
				have[rows[i].JobadderID] = &rows[i]
			}
			for i := range recs {
				recs[i].old = have[recs[i].jobadderID]
			}
			return f(ctx, tx, recs)
		})
	})
}

// keep writes the record as extracted, the HyPlug record it is, and its
// pay fields apart (returning the jobadder_record id).
func (im *importer) keep(ctx context.Context, q *store.Queries, entity string, r rec, out outcome) (string, error) {
	id := ""
	if r.old != nil {
		id = r.old.ID
		if err := q.UpdateJobadderRecord(ctx, store.UpdateJobadderRecordParams{ID: id, Record: string(r.kept), RecordSha256: r.sha,
			TargetID: out.target, TargetVersion: out.version, MatchedBy: opt(out.matchedBy), LeftOut: opt(out.leftOut), ImportID: im.run}); err != nil {
			return "", err
		}
	} else {
		var err error
		id, err = q.InsertJobadderRecord(ctx, store.InsertJobadderRecordParams{Entity: entity, JobadderID: r.jobadderID, Record: string(r.kept),
			RecordSha256: r.sha, TargetID: out.target, TargetVersion: out.version, MatchedBy: opt(out.matchedBy), LeftOut: opt(out.leftOut),
			ImportID: im.run})
		if err != nil {
			return "", fmt.Errorf("keeping %s %s: %w", entity, r.jobadderID, err)
		}
	}
	if len(r.pay) == 0 {
		return id, q.DeleteJobadderRecordPay(ctx, id)
	}
	return id, q.SetJobadderRecordPay(ctx, store.SetJobadderRecordPayParams{RecordID: id, Fields: string(PayJSON(r.pay)), Original: string(r.raw)})
}

// unchanged reports a record kept by an earlier run as it is now, whose
// HyPlug record was made or found then.
func (r rec) unchanged() bool {
	return !r.again && r.old != nil && r.old.RecordSha256 == r.sha && r.old.LeftOut == nil
}

// targets are the HyPlug records of some JobAdder ids of an entity, and
// which are in HyPlug's Bin or hang off one there (only in the archive as
// such this run, or brought over by an earlier run and binned since):
// nothing is put on those.
func (im *importer) targets(ctx context.Context, tx pgx.Tx, q *store.Queries, entity string, ids []string) (map[string]string, map[string]bool, error) {
	found, inBin := map[string]string{}, map[string]bool{}
	if len(ids) == 0 {
		return found, inBin, nil
	}
	rows, err := q.JobadderTargets(ctx, store.JobadderTargetsParams{Entity: entity, JobadderIds: ids})
	if err != nil {
		return nil, nil, err
	}
	var made []string
	for _, r := range rows {
		if r.TargetID == nil {
			inBin[r.JobadderID] = true
			continue
		}
		found[r.JobadderID] = *r.TargetID
		made = append(made, *r.TargetID)
	}
	binned, err := im.s.deps.Bin.InBin(ctx, tx, made)
	if err != nil {
		return nil, nil, err
	}
	for jobadderID, id := range found {
		if binned[id] {
			delete(found, jobadderID)
			inBin[jobadderID] = true
		}
	}
	return found, inBin, nil
}

// audited records what a batch made or changed (ids only).
func (im *importer) audited(ctx context.Context, tx pgx.Tx, action string, changes map[string][]string) error {
	out := map[string]any{}
	for k, v := range changes {
		if len(v) > 0 {
			out[k] = v
		}
	}
	if len(out) == 0 {
		return nil
	}
	return im.s.audit(ctx, tx, action, "jobadder_import", im.run, out)
}
