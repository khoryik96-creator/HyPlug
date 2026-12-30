package jobadder

// The files JobAdder keeps of a contact, a job or a placement (1.304.0): put
// with it in HyPlug (the attachments module) once it is live, each once
// (placed_at), by the run that makes it live or the next one. So those made
// live before 1.304.0 get theirs by the next import, of the export HyPlug has
// already. One in HyPlug's Bin waits until it is restored; one deleted for
// good takes its files along, the archive's too. A placement's
// files show pay: only those who may see its salary and fee see them.

import (
	"context"
	"fmt"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Attachments keeps files with contacts, jobs and placements in HyPlug
// (subjectType contact, job or placement; the attachments module), in the
// caller's transaction. Has: the record is there (not gone, nor in the Bin).
// AddFile keeps one, marked as from JobAdder (kind: its type there; "": it
// could not be kept; undo removes the stored file). DeleteFor deletes the
// files of some records: the stored files to remove.
type Attachments interface {
	Has(ctx context.Context, tx pgx.Tx, subjectType, id string) (bool, error)
	AddFile(ctx context.Context, tx pgx.Tx, tenantID, subjectType, id string, f RecordFile) (attachmentID string, undo func(), err error)
	DeleteFor(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) ([]string, error)
}

// RecordFile is a JobAdder file of a contact, a job or a placement: what it
// was there, in words, and when it was added there (nil: not said).
type RecordFile struct {
	Name    string
	Kind    *string
	AddedAt *time.Time
	Data    []byte
}

// subjects are the records whose files are put with them, as the
// attachments module names them.
var subjects = map[string]string{"contacts": "contact", "jobs": "job", "placements": "placement"}

func (im *importer) giveRecordsFiles(ctx context.Context) error {
	after := ""
	for {
		var rows []store.JobadderRecordsToGiveFilesRow
		err := im.write(ctx, func(tx pgx.Tx) (err error) {
			rows, err = store.New(tx).JobadderRecordsToGiveFiles(ctx, store.JobadderRecordsToGiveFilesParams{AfterID: after, RowLimit: batchSize, ChosenRun: im.chosenRun})
			return err
		})
		if err != nil {
			return err
		}
		for _, r := range rows {
			if err := im.giveFiles(ctx, r); err != nil {
				return fmt.Errorf("the files of %s/%s: %w", r.Entity, r.JobadderID, err)
			}
		}
		if len(rows) < batchSize {
			return nil
		}
		after = rows[len(rows)-1].ID
	}
}

// giveFiles puts one record's files with it, in one transaction.
func (im *importer) giveFiles(ctx context.Context, r store.JobadderRecordsToGiveFilesRow) (err error) {
	var undo []func()
	defer func() {
		if err != nil {
			for _, f := range undo {
				f()
			}
		}
	}()
	subject, placed, not := subjects[r.Entity], []string{}, 0
	err = im.write(ctx, func(tx pgx.Tx) error {
		q := store.New(tx)
		// Not while it is deleted for good or merged in HyPlug: what is given here goes along with it, or to the one kept.
		if err := im.keepStill(ctx, q, []string{r.ID}); err != nil {
			return err
		}
		target, err := q.JobadderRecordTarget(ctx, r.ID)
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		if there, err := im.s.deps.Attachments.Has(ctx, tx, subject, target); err != nil || !there {
			return err
		}
		files, err := q.JobadderRecordFiles(ctx, []string{r.ID})
		if err != nil {
			return err
		}
		for _, f := range files {
			if f.PlacedAt != nil {
				continue
			}
			id, err := im.placeFile(ctx, q, f, &undo, func(data []byte) (string, func(), error) {
				meta := []byte(ptr(f.Meta))
				return im.s.deps.Attachments.AddFile(ctx, tx, im.opts.Tenant, subject, target,
					RecordFile{Name: f.FileName, Kind: KindInWords(FileKind(meta)), AddedAt: FileDate(meta), Data: data})
			})
			if err != nil {
				return err
			}
			if id == "" {
				not++
				continue
			}
			placed = append(placed, id)
		}
		if len(placed) == 0 {
			return nil
		}
		return im.s.audit(ctx, tx, "jobadder."+subject+"_files", subject, target, map[string]any{"record": r.ID, "attachments": placed})
	})
	if err != nil {
		return err
	}
	c := &im.counts.Given
	c.NotPlaced += not
	switch r.Entity {
	case "contacts":
		c.Contacts += len(placed)
	case "jobs":
		c.Jobs += len(placed)
	case "placements":
		c.Placements += len(placed)
	}
	return nil
}

// keepStill keeps records as they are until the transaction ends (not on a dry
// run, one long transaction that would keep people waiting).
func (im *importer) keepStill(ctx context.Context, q *store.Queries, recordIDs []string) error {
	if im.opts.DryRun || len(recordIDs) == 0 {
		return nil
	}
	return q.HoldJobadderRecords(ctx, recordIDs)
}

// KindInWords is a file's type in JobAdder as shown beside it
// ("JobDescription": "Job description"); nil when it says nothing (Other).
func KindInWords(kind *string) *string {
	if kind == nil || strings.EqualFold(strings.TrimSpace(*kind), "other") {
		return nil
	}
	var out []rune
	was := ' '
	for _, r := range squeeze(*kind) {
		if unicode.IsUpper(r) && unicode.IsLower(was) {
			out = append(out, ' ')
			r = unicode.ToLower(r)
		}
		out, was = append(out, r), r
	}
	return opt(cut(string(out), 60))
}

// recordEntity names a kind of record of HyPlug as JobAdder does.
var recordEntity = map[string]string{"company": "companies", "contact": "contacts", "job": "jobs"}

// ForgetRecordFiles deletes the archive's files of companies, contacts or
// jobs deleted for good, in the Bin's transaction: the stored files to
// remove. A later import leaves them out (files_gone_at).
func (m *Module) ForgetRecordFiles(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) (keys []string, err error) {
	if len(ids) == 0 {
		return nil, nil
	}
	err = asSystem(ctx, tx, func(q *store.Queries) error {
		records, err := q.LoseJobadderFilesOf(ctx, store.LoseJobadderFilesOfParams{Entity: recordEntity[subjectType], TargetIds: ids})
		if err != nil || len(records) == 0 {
			return err
		}
		keys, err = q.DeleteJobadderFilesOfRecords(ctx, records)
		return err
	})
	return keys, err
}

// forgetPlacementFiles deletes the files of the placements of people deleted
// for good, in the archive and in HyPlug (an offer letter is about them): the
// stored files to remove. A later import leaves them out (files_gone_at).
func (s *Service) forgetPlacementFiles(ctx context.Context, tx pgx.Tx, q *store.Queries, personIDs []string) ([]string, error) {
	rows, err := q.LoseJobadderFilesOfPlacementsOf(ctx, personIDs)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	var records, live []string
	for _, r := range rows {
		records = append(records, r.ID)
		if r.TargetID != nil {
			live = append(live, *r.TargetID)
		}
	}
	keys, err := q.DeleteJobadderFilesOfRecords(ctx, records)
	if err != nil {
		return nil, err
	}
	kept, err := s.deps.Attachments.DeleteFor(ctx, tx, "placement", live)
	return append(keys, kept...), err
}

// ownFiles is where a contact's, job's or placement's file goes: with it.
const ownFiles = "files"

// recordFilesAround puts their files on a page's contacts, jobs and
// placements: those whoever asks may see (row-level security).
func recordFilesAround(ctx context.Context, q *store.Queries, items []Waiting) error {
	at := map[string]int{}
	var ids []string
	for i, w := range items {
		if subjects[w.Entity] != "" {
			at[w.ID], ids = i, append(ids, w.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	files, err := q.JobadderRecordFiles(ctx, ids)
	for _, f := range files {
		w := &items[at[f.RecordID]]
		w.Files = append(w.Files, WaitingFile{Name: f.FileName, Section: ownFiles, Size: f.SizeBytes})
	}
	return err
}
