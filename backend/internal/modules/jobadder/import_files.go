package jobadder

// The importer's files: each file JobAdder served of a person, of a note
// about them, or of a company (1.271.0), a contact, a job or a placement
// (1.304.0), its bytes as served, kept in HyPlug's file store (checked for
// viruses as an upload is) with its listing as extracted. Keyed by where
// JobAdder served it, so a file is kept once; files are only added.

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/export"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// filesQuery is each file's newest download, of some routes: people's and
// notes', then (once those are in the archive) companies', contacts', jobs'
// and placements'.
const filesQuery = `
SELECT DISTINCT ON (split_part(t.path, '?', 1)) t.path, t.route, f.blob_id, f.content_type, f.disposition, o.part, o.sha256, o.bytes
FROM ja_fetch f
JOIN ja_task t ON t.id = f.task_id
JOIN ja_object o ON o.blob_id = f.blob_id
WHERE f.native AND t.route IN (%s)
ORDER BY split_part(t.path, '?', 1), f.id DESC`

// fileBatch is fewer than a batch of records: each is read whole.
const fileBatch = 20

// served is one file as JobAdder served it.
type served struct {
	path, route, contentType, disposition string
	obj                                   located
	// read from the path and the listing: whose it is (entity "companies", ownerID "5"), its id there
	key, entity, ownerID, attachment string
	listed                           []byte
}

// of is whose the file is, as owners names them.
func (f served) of() string { return f.entity + "/" + f.ownerID }

// ofRecord says the file is of a record (a company, contact, job or
// placement), not of a person or a note.
func (f served) ofRecord() bool { return f.entity != "candidates" && f.entity != "notes" }

// attached are the routes files listed with their owner are served by: whose
// they are, the id in the path and the listing.
var attached = map[string]struct{ entity, param, listing string }{
	routeCandidateFile: {"candidates", "candidateId", routeCandidateFiles},
	routeCompanyFile:   {"companies", "companyId", routeCompanyFiles},
	routeContactFile:   {"contacts", "contactId", routeContactFiles},
	routeJobFile:       {"jobs", "jobId", routeJobFiles},
	routePlacementFile: {"placements", "placementId", routePlacementFiles},
}

func scanServed(rows pgx.Rows) ([]served, error) {
	defer rows.Close()
	var out []served
	for rows.Next() {
		var f served
		if err := rows.Scan(&f.path, &f.route, &f.obj.blobID, &f.contentType, &f.disposition, &f.obj.part, &f.obj.sha, &f.obj.size); err != nil {
			return nil, err
		}
		out = append(out, f)
	}
	return out, rows.Err()
}

func (im *importer) files(ctx context.Context) error {
	return im.filesOf(ctx, "ja_files", &im.counts.Files, "'"+routeCandidateFile+"', '"+routeNoteFile+"'")
}

func (im *importer) companyFiles(ctx context.Context) error {
	return im.filesOf(ctx, "ja_company_files", &im.counts.CompanyFiles, "'"+routeCompanyFile+"'")
}

func (im *importer) recordFiles(ctx context.Context) error {
	return im.filesOf(ctx, "ja_record_files", &im.counts.RecordFiles, "'"+routeContactFile+"', '"+routeJobFile+"', '"+routePlacementFile+"'")
}

// filesOf keeps the files served of some routes, counted apart.
func (im *importer) filesOf(ctx context.Context, cursor string, c *FileCounts, routes string) error {
	return batches(ctx, im.stage, cursor, fmt.Sprintf(filesQuery, routes), fileBatch, scanServed, func(batch []served) error {
		for i := range batch {
			if err := im.describe(ctx, &batch[i]); err != nil {
				return err
			}
		}
		var put []string
		err := im.write(ctx, func(tx pgx.Tx) error { return im.writeFiles(ctx, tx, batch, c, &put) })
		if err != nil {
			for _, key := range put {
				_ = im.s.files.Delete(key)
			}
		}
		return err
	})
}

// describe reads whose a file is and its listing as extracted.
func (im *importer) describe(ctx context.Context, f *served) error {
	f.key = SourceKey(f.path)
	ids, _ := PathIDs(f.route, f.path)
	if f.route == routeNoteFile {
		f.entity, f.ownerID, f.attachment = "notes", ids["noteId"], ids["attachmentId"]
		l, ok, err := im.noteRecordAt(ctx, f.ownerID)
		if err != nil || !ok {
			return err
		}
		raw, err := im.read(l)
		if err != nil {
			return err
		}
		if att, ok := object(raw)["attachments"]; ok {
			f.listed = Listed(att, f.attachment)
		}
		return nil
	}
	r := attached[f.route]
	f.entity, f.ownerID, f.attachment = r.entity, ids[r.param], ids["attach"]
	listings, err := im.listings(ctx, r.listing, "/"+f.of()+"/attachments")
	if err != nil {
		return err
	}
	for _, l := range listings {
		raw, err := im.blob(l.blobID, l.part, l.sha, l.size)
		if err != nil {
			return err
		}
		if it := Listed(raw, f.attachment); it != nil {
			f.listed = it
			return nil
		}
	}
	return nil
}

// listings are a person's or record's attachment listings, newest first.
func (im *importer) listings(ctx context.Context, route, base string) ([]located, error) {
	like := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(base) + `?%`
	rows, err := im.stage.db.Query(ctx, `
		SELECT '', f.blob_id, '', o.part, o.sha256, o.bytes
		FROM ja_task t JOIN ja_fetch f ON f.task_id = t.id JOIN ja_object o ON o.blob_id = f.blob_id
		WHERE t.route = $1 AND (t.path = $2 OR t.path LIKE $3)
		ORDER BY f.id DESC LIMIT 20`, route, base, like)
	if err != nil {
		return nil, err
	}
	return scanLocated(rows)
}

// noteRecordAt is where a note's record is.
func (im *importer) noteRecordAt(ctx context.Context, noteID string) (located, bool, error) {
	rows, err := im.stage.db.Query(ctx, `
		SELECT r.source_id, r.blob_id, r.pointer, o.part, o.sha256, o.bytes
		FROM ja_record r JOIN ja_fetch f ON f.blob_id = r.blob_id JOIN ja_task t ON t.id = f.task_id JOIN ja_object o ON o.blob_id = r.blob_id
		WHERE r.entity = 'notes' AND r.source_id = $1
		  AND ((t.route = $2 AND r.pointer = '') OR (t.route IN ($3, $4) AND r.pointer ~ '^/items/[0-9]+$'))
		ORDER BY (t.route = $2) DESC, f.id DESC LIMIT 1`, noteID, routeNote, routeNotes, routeCandidateNotes)
	if err != nil {
		return located{}, false, err
	}
	found, err := scanLocated(rows)
	if err != nil || len(found) == 0 {
		return located{}, false, err
	}
	return found[0], true, nil
}

func (im *importer) writeFiles(ctx context.Context, tx pgx.Tx, batch []served, c *FileCounts, put *[]string) error {
	q := store.New(tx)
	var keys, candidates, notes, records []string
	for _, f := range batch {
		keys = append(keys, f.key)
	}
	have, err := q.JobadderFilesBySourceKeys(ctx, keys)
	if err != nil {
		return err
	}
	kept := make(map[string]bool, len(have))
	for _, h := range have {
		kept[h.SourceKey] = true
	}
	for _, f := range batch {
		if kept[f.key] {
			continue
		}
		switch f.entity {
		case "candidates":
			candidates = append(candidates, f.ownerID)
		case "notes":
			notes = append(notes, f.ownerID)
		default:
			records = append(records, f.of())
		}
	}
	owners, inHyPlug, err := im.owners(ctx, q, candidates, notes, records)
	if err != nil {
		return err
	}
	var added []string
	for _, f := range batch {
		if kept[f.key] {
			c.Unchanged++
			continue
		}
		owner := owners[f.of()]
		if owner == "" {
			c.NoOwner++
			continue
		}
		if f.obj.size > maxFileBytes {
			c.NotKept = append(c.NotKept, f.key)
			continue
		}
		if im.opts.DryRun {
			c.Added++
			// Kept as a row until the dry run is rolled back: what is put on records and people looks at it.
			if f.ofRecord() || inHyPlug[f.of()] {
				id, err := q.NewJobadderFileID(ctx)
				if err != nil {
					return err
				}
				if _, err := q.InsertJobadderFile(ctx, im.fileRow(f, owner, id, "(dry run)", f.obj.sha, f.obj.size)); err != nil {
					return err
				}
			}
			continue
		}
		id, err := im.keepFile(ctx, q, f, owner, put)
		if err != nil {
			return err
		}
		if id == "" {
			c.NotKept = append(c.NotKept, f.key)
			continue
		}
		c.Added++
		added = append(added, id)
	}
	if len(added) == 0 {
		return nil
	}
	return im.s.audit(ctx, tx, "jobadder.files_imported", "jobadder_import", im.run, map[string]any{"added": added})
}

// owners are the archive rows the files belong to, by "candidates/<id>",
// "notes/<id>" and records' "jobs/<id>" (on a dry run, also those the run
// would keep; its records it wrote already), and which are people brought
// into HyPlug.
func (im *importer) owners(ctx context.Context, q *store.Queries, candidates, notes, records []string) (out map[string]string, inHyPlug map[string]bool, err error) {
	out, inHyPlug = map[string]string{}, map[string]bool{}
	erased := map[string]bool{}
	people, err := q.JobadderPeopleByJobadderIDs(ctx, candidates)
	if err != nil {
		return nil, nil, err
	}
	for _, p := range people {
		if p.ErasedAt != nil { // deleted for good in HyPlug: no file of theirs is kept
			erased["candidates/"+p.JobadderID] = true
			continue
		}
		out["candidates/"+p.JobadderID], inHyPlug["candidates/"+p.JobadderID] = p.ID, p.CandidateID != nil
	}
	kept, err := q.JobadderNotesByJobadderIDs(ctx, notes)
	if err != nil {
		return nil, nil, err
	}
	for _, n := range kept {
		out["notes/"+n.JobadderID] = n.ID
	}
	if len(records) > 0 {
		// Read, held, and read again: none that is deleted for good just then.
		rows, err := q.JobadderFileOwners(ctx, records)
		if err != nil {
			return nil, nil, err
		}
		ids := make([]string, len(rows))
		for i, r := range rows {
			ids[i] = r.ID
		}
		if err := im.keepStill(ctx, q, ids); err != nil {
			return nil, nil, err
		}
		if rows, err = q.JobadderFileOwners(ctx, records); err != nil {
			return nil, nil, err
		}
		for _, r := range rows {
			out[r.Entity+"/"+r.JobadderID] = r.ID
		}
	}
	if !im.opts.DryRun {
		return out, inHyPlug, nil
	}
	rows, err := im.stage.db.Query(ctx, `
		SELECT 'candidates/' || source_id FROM ja_profile WHERE source_id = ANY($1)
		UNION ALL SELECT 'notes/' || source_id FROM ja_note_kept WHERE source_id = ANY($2)`, candidates, notes)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, nil, err
		}
		if out[key] == "" && !erased[key] {
			out[key] = "(would be kept)"
		}
	}
	return out, inHyPlug, rows.Err()
}

// keepFile puts a file in the file store and keeps its row: its id, or ""
// when it was not kept (a virus found, or too large after all).
func (im *importer) keepFile(ctx context.Context, q *store.Queries, f served, owner string, put *[]string) (string, error) {
	data, err := im.objects.Read(f.obj.part, f.obj.blobID, f.obj.sha, f.obj.size, maxFileBytes)
	if errors.Is(err, export.ErrTooLarge) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	id, err := q.NewJobadderFileID(ctx)
	if err != nil {
		return "", err
	}
	key := im.opts.Tenant + "/" + id
	if err := im.s.files.Put(key, data); err != nil {
		if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeFILEINFECTED {
			return "", nil
		}
		return "", fmt.Errorf("keeping %s: %w", f.key, err)
	}
	*put = append(*put, key)
	if _, err := q.InsertJobadderFile(ctx, im.fileRow(f, owner, id, key, sha256Hex(data), int64(len(data)))); err != nil {
		return "", err
	}
	return id, nil
}

// fileRow is a file's row, on whose it is (owner: their archive row).
func (im *importer) fileRow(f served, owner, id, key, sha string, size int64) store.InsertJobadderFileParams {
	contentType := strings.TrimSpace(f.contentType)
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	params := store.InsertJobadderFileParams{ID: id, SourceKey: f.key, FileName: FileName(f.listed, f.disposition, f.attachment),
		ContentType: cut(contentType, 200), SizeBytes: size, Sha256: sha, StorageKey: key, ImportID: im.run}
	switch f.entity {
	case "candidates":
		params.PersonID = &owner
	case "notes":
		params.NoteID = &owner
	default:
		params.RecordID = &owner
	}
	if f.listed != nil {
		meta := string(f.listed)
		params.Meta = &meta
	}
	return params
}
