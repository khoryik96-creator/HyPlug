package jobadder

// What else JobAdder has of a company (1.271.0), put into HyPlug once it is
// live: its category (a signed or VIP client), LinkedIn page, place, size
// and industry, in what is empty there only, and its files with its
// documents. Each company is given its details once (details_at) and each
// file once (placed_at), by the run that makes it live or the next one: a
// company made live before 1.271.0 is caught up by the next import (never by
// a Make live of only some others). One in HyPlug's Bin waits until it is
// restored.

import (
	"context"
	"errors"
	"fmt"
	"os"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// detailBatch is few: a company's files are read whole, one company a transaction.
const detailBatch = 50

func (im *importer) companyDetails(ctx context.Context) error {
	after := ""
	for {
		var rows []store.JobadderCompaniesToDetailRow
		var list []Category
		var files map[string][]store.JobadderRecordFilesRow
		err := im.write(ctx, func(tx pgx.Tx) error {
			q := store.New(tx)
			var err error
			if rows, err = q.JobadderCompaniesToDetail(ctx, store.JobadderCompaniesToDetailParams{AfterID: after, RowLimit: detailBatch, ChosenRun: im.chosenRun}); err != nil || len(rows) == 0 {
				return err
			}
			if list, err = im.s.deps.Clients.Categories(ctx, tx); err != nil {
				return err
			}
			ids := make([]string, len(rows))
			for i, r := range rows {
				ids[i] = r.ID
			}
			files, err = companyFilesOf(ctx, tx, ids)
			return err
		})
		if err != nil {
			return err
		}
		for _, r := range rows {
			if err := im.detailCompany(ctx, r, list, files[r.ID]); err != nil {
				return fmt.Errorf("the details of company %s: %w", r.JobadderID, err)
			}
		}
		if len(rows) < detailBatch {
			return nil
		}
		after = rows[len(rows)-1].ID
	}
}

// companyFilesOf are some companies' files, by their archive record: read
// as the import reads them, also for someone who may run it but not read
// documents (a company's category is of its files). Their names are not for
// the screen: filesToSee are.
func companyFilesOf(ctx context.Context, tx pgx.Tx, recordIDs []string) (out map[string][]store.JobadderRecordFilesRow, err error) {
	err = asSystem(ctx, tx, func(q *store.Queries) (err error) {
		out, err = filesToSee(ctx, q, recordIDs)
		return err
	})
	return out, err
}

// filesToSee are some companies' files that whoever asks may see (none for
// someone who may not read documents: row-level security).
func filesToSee(ctx context.Context, q *store.Queries, recordIDs []string) (map[string][]store.JobadderRecordFilesRow, error) {
	rows, err := q.JobadderRecordFiles(ctx, recordIDs)
	out := map[string][]store.JobadderRecordFilesRow{}
	for _, r := range rows {
		out[r.RecordID] = append(out[r.RecordID], r)
	}
	return out, err
}

// namesOf are files as the rules read them.
func namesOf(rows []store.JobadderRecordFilesRow) []CompanyFile {
	out := make([]CompanyFile, len(rows))
	for i, r := range rows {
		out[i] = CompanyFile{Name: r.FileName, Kind: ptr(FileKind([]byte(ptr(r.Meta))))}
	}
	return out
}

// newTerms says signed terms are among the files not put in HyPlug yet.
func newTerms(files []store.JobadderRecordFilesRow, names []CompanyFile) bool {
	for i, f := range files {
		if f.PlacedAt == nil && names[i].SignedTerms() {
			return true
		}
	}
	return false
}

// detailCompany gives one company its details and files, in one transaction.
func (im *importer) detailCompany(ctx context.Context, r store.JobadderCompaniesToDetailRow, list []Category, files []store.JobadderRecordFilesRow) (err error) {
	var undo []func()
	defer func() {
		if err != nil {
			for _, f := range undo {
				f()
			}
		}
	}()
	names := namesOf(files)
	var did struct{ filled, category, placed, not int }
	err = im.write(ctx, func(tx pgx.Tx) error {
		q := store.New(tx)
		said := map[string]any{"record": r.ID}
		c, in := ReadCompany([]byte(r.Record)), CompanyIn{}
		if r.DetailsAt == nil {
			in = companyIn(c, r.JobadderID)
		}
		if r.DetailsAt == nil || newTerms(files, names) { // given its details already, only signed terms sent since say anew that it is a client
			in.Category = opt(c.CategoryIn(list, names))
		}
		filled, there, err := im.s.deps.Clients.FillCompany(ctx, tx, r.CompanyID, in)
		if err != nil || !there {
			return err
		}
		if r.DetailsAt == nil {
			if err := q.SetJobadderCompanyDetailed(ctx, r.ID); err != nil {
				return err
			}
		}
		if len(filled) > 0 {
			did.filled, said["filled"] = 1, filled
		}
		for _, f := range filled {
			if f == "category" {
				did.category, said["category"] = 1, *in.Category
			}
		}
		var placed []string
		for i, f := range files {
			if f.PlacedAt != nil {
				continue
			}
			id, err := im.placeFile(ctx, q, f, &undo, func(data []byte) (string, func(), error) {
				return im.s.deps.Clients.AddCompanyFile(ctx, tx, im.opts.Tenant, r.CompanyID, names[i].Section(), f.FileName, data)
			})
			if err != nil {
				return err
			}
			if id == "" {
				did.not++
				continue
			}
			did.placed++
			placed = append(placed, id)
		}
		if len(placed) > 0 {
			said["documents"] = placed
		}
		if len(said) == 1 {
			return nil
		}
		return im.s.audit(ctx, tx, "jobadder.company_detailed", "company", r.CompanyID, said)
	})
	if err == nil {
		d := &im.counts.Detailed
		d.Filled, d.Categories, d.Files, d.FilesNotPlaced = d.Filled+did.filled, d.Categories+did.category, d.Files+did.placed, d.FilesNotPlaced+did.not
	}
	return err
}

// placeFile puts a file of the archive with its record in HyPlug (add: with
// a company's documents, or a contact's, job's or placement's files): what it
// is there ("": it could not be, and stays in the archive).
func (im *importer) placeFile(ctx context.Context, q *store.Queries, f store.JobadderRecordFilesRow, undo *[]func(),
	add func(data []byte) (string, func(), error),
) (string, error) {
	if im.opts.DryRun {
		return "(would be put there)", nil
	}
	data, err := im.s.readFile(f.StorageKey)
	if errors.Is(err, os.ErrNotExist) { // gone from the file store: nothing to put
		return "", q.SetJobadderFilePlaced(ctx, store.SetJobadderFilePlacedParams{ID: f.ID})
	}
	if err != nil {
		return "", err
	}
	id, back, err := add(data)
	if back != nil {
		*undo = append(*undo, back)
	}
	if err != nil {
		return "", err
	}
	return id, q.SetJobadderFilePlaced(ctx, store.SetJobadderFilePlacedParams{ID: f.ID, DocumentID: opt(id)})
}
