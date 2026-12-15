package jobadder

// Part 2's invoices. HyPlug has no invoices of its own to put JobAdder's in
// (a placement here carries its invoice's number, date and status), so each
// of a job's JobAdder invoices is kept as extracted in jobadder_invoice, on
// the job it was raised for, with its number, date, amount and currency as
// written: fee data, seen only with placements.fees:read. Never sent.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// invoicesQuery is every saved answer about a job's invoices: details
// first, the newest first (the first seen of an invoice is the one kept).
const invoicesQuery = `
SELECT t.route, t.path, f.blob_id, o.part, o.sha256, o.bytes
FROM ja_task t JOIN ja_fetch f ON f.task_id = t.id JOIN ja_object o ON o.blob_id = f.blob_id
WHERE t.route IN ('` + routeJobInvoice + `', '` + routeJobInvoices + `')
ORDER BY (t.route = '` + routeJobInvoice + `') DESC, f.id DESC`

// answer is a saved answer and the request it answered.
type answer struct {
	route, path string
	at          located
}

func scanAnswers(rows pgx.Rows) ([]answer, error) {
	defer rows.Close()
	var out []answer
	for rows.Next() {
		var a answer
		if err := rows.Scan(&a.route, &a.path, &a.at.blobID, &a.at.part, &a.at.sha, &a.at.size); err != nil {
			return nil, err
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

// invoice is one invoice read for writing.
type invoice struct {
	key, jobID string // key: <job id>/<invoice id>
	raw        []byte
	read       Invoice
}

func (im *importer) invoices(ctx context.Context) error {
	seen := map[string]bool{}
	var pending []invoice
	flush := func() error {
		if len(pending) == 0 {
			return nil
		}
		batch := pending
		pending = nil
		return im.write(ctx, func(tx pgx.Tx) error { return im.writeInvoices(ctx, tx, batch) })
	}
	err := batches(ctx, im.stage, "ja_invoices", invoicesQuery, fileBatch, scanAnswers, func(list []answer) error {
		for _, a := range list {
			detail := a.route == routeJobInvoice
			ids, ok := PathIDs(a.route, a.path)
			if !ok {
				continue
			}
			body, err := im.read(a.at)
			if err != nil {
				return err
			}
			for _, item := range InvoiceItems(body, detail) {
				inv := ReadInvoice(item)
				if inv.ID == "" && detail {
					inv.ID = ids["invoiceId"]
				}
				key := ids["jobId"] + "/" + inv.ID
				if inv.ID == "" || seen[key] || len(key) > 260 || len(ids["jobId"]) > 128 {
					continue
				}
				seen[key] = true
				pending = append(pending, invoice{key: key, jobID: ids["jobId"], raw: item, read: inv})
				if len(pending) >= batchSize {
					if err := flush(); err != nil {
						return err
					}
				}
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	return flush()
}

func (im *importer) writeInvoices(ctx context.Context, tx pgx.Tx, batch []invoice) error {
	q := store.New(tx)
	keys, jobIDs := make([]string, len(batch)), make([]string, len(batch))
	for i, inv := range batch {
		keys[i], jobIDs[i] = inv.key, inv.jobID
		y := im.counts.year(inv.read.On)
		y.Invoices++
		if a, cur := inv.read.Amount, inv.read.Currency; a != nil && cur != nil && Exact(*a) {
			add(y.Invoiced, *cur, *a)
		} else {
			im.counts.Invoices.AmountsUnread++
		}
	}
	rows, err := q.JobadderInvoicesByJobadderIDs(ctx, keys)
	if err != nil {
		return err
	}
	have := make(map[string]store.JobadderInvoicesByJobadderIDsRow, len(rows))
	for _, r := range rows {
		have[r.JobadderID] = r
	}
	jobs, jobInBin, err := im.targets(ctx, tx, q, "jobs", jobIDs)
	if err != nil {
		return err
	}
	var added, updated []string
	c := &im.counts.Invoices
	for _, inv := range batch {
		sha := sha256Hex(inv.raw)
		old, found := have[inv.key]
		jobID := opt(jobs[inv.jobID])
		if found && old.RecordSha256 == sha && (old.JobOrderID != nil || jobID == nil) { // one of no job is put on it once it is made
			c.Unchanged++
			continue
		}
		switch {
		case jobID == nil && im.hold: // on its job once released
			c.Held++
		case jobID == nil && jobInBin[inv.jobID]: // on its job once that is back from HyPlug's Bin
			c.InBin++
		case jobID == nil:
			c.NoJob++
		}
		r := inv.read
		on := pgtype.Date{}
		if r.On != nil {
			on = pgtype.Date{Time: time.Date(r.On.Year(), r.On.Month(), r.On.Day(), 0, 0, 0, 0, time.UTC), Valid: true}
		}
		number, amount, cur, status := within(r.Number, 200), within(r.Amount, 60), within(r.Currency, 20), within(r.Status, 200)
		if found {
			if err := q.UpdateJobadderInvoice(ctx, store.UpdateJobadderInvoiceParams{ID: old.ID, JobOrderID: jobID, Record: string(inv.raw),
				RecordSha256: sha, InvoiceNumber: number, InvoicedOn: on, Amount: amount, Currency: cur, Status: status, ImportID: im.run}); err != nil {
				return err
			}
			updated = append(updated, old.ID)
			c.Updated++
			continue
		}
		id, err := q.InsertJobadderInvoice(ctx, store.InsertJobadderInvoiceParams{JobadderID: inv.key, JobJobadderID: inv.jobID, JobOrderID: jobID,
			Record: string(inv.raw), RecordSha256: sha, InvoiceNumber: number, InvoicedOn: on, Amount: amount, Currency: cur, Status: status,
			ImportID: im.run})
		if err != nil {
			return err
		}
		added = append(added, id)
		c.Added++
	}
	return im.audited(ctx, tx, "jobadder.invoices_imported", map[string][]string{"added": added, "updated": updated})
}

// within is s when it is at most n characters (else nil: not cut).
func within(s *string, n int) *string {
	if s == nil || len([]rune(*s)) > n {
		return nil
	}
	return s
}
