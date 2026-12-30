package documents

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

// downloadLinkTTL is how long the AI worker's download link stays valid. It
// covers the job waiting in the queue and its retries.
const downloadLinkTTL = 7 * 24 * time.Hour

// Service holds the document use cases.
type Service struct {
	pool           *pgxpool.Pool
	files          *blob.Store
	candidates     Candidates
	whenRead       []TextReadHook
	whenDone       []ReadDoneHook
	whenBinned     []CVBinnedHook
	whenGoing      FormattedGoingHook
	enrichIndustry func(context.Context, pgx.Tx, *api.ParsedProfile) error
	industryLabels func(context.Context, pgx.Tx) ([]string, error)
	bin            Binner
	ai             AIAllowance         // nil: the AI never fills in CV readings
	salaryCVs      SalaryCVs           // formatted CVs made with the salary (CheckSalaryCVsWith)
	salaryViews    salaryview.Recorder // who was shown a salary (RecordSalaryViewsWith)
	users          UserNames           // who corrected a CV reading (NameUsersWith)
	// stuckFailed are the documents the upkeep could not set right lately (ReconcileReading).
	stuckMu     sync.Mutex
	stuckFailed map[string]time.Time
}

// AIAllowance says whether the AI may be used now (the company has one,
// and allowance left this month), and which (nil: the server's own); and
// records each AI run's tokens in the company's AI use (aiusage).
type AIAllowance interface {
	Allowed(ctx context.Context, tx pgx.Tx, tenantID, feature string) (*api.AiAccess, bool, error)
	// Access says whether the company has the AI on (whatever allowance is
	// left), and which: the AI's answers kept for a CV's text are given back
	// to its reading again while it is on.
	Access(ctx context.Context, tx pgx.Tx) (*api.AiAccess, bool, error)
	RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
}

// ReadDoneHook runs when reading a document has ended, in the same
// transaction: with the details read from it (as kept), or nil when its text
// or its details could not be read (e.g. CV imports fill candidates in).
type ReadDoneHook func(ctx context.Context, tx pgx.Tx, tenantID, documentID string, profile *api.ParsedProfile) error

// TextReadHook runs when a candidate's CV (not one the app made) has been
// read, in the same transaction (e.g. CV vs job matching scores them again).
type TextReadHook func(ctx context.Context, tx pgx.Tx, tenantID, candidateID string) error

// CVBinnedHook runs when a CV a candidate sent (not one the app made) is
// moved to the Bin (binned) or back from it, in the same transaction (e.g.
// search by meaning stops using what it read of a CV in the Bin).
type CVBinnedHook func(ctx context.Context, tx pgx.Tx, tenantID, candidateID, documentID string, binned bool) error

// cvBinned runs the hooks for a document moved to or from the Bin.
func (s *Service) cvBinned(ctx context.Context, tx pgx.Tx, tenantID, candidateID, documentID, source string, binned bool) error {
	if source == "formatted" || source == SourceReference { // not CVs read by others
		return nil
	}
	for _, hook := range s.whenBinned {
		if err := hook(ctx, tx, tenantID, candidateID, documentID, binned); err != nil {
			return err
		}
	}
	return nil
}

// Upload stores a file for a candidate and queues its text extraction. The
// document row and the job are committed together: there is never a document
// that nobody will process, or a job for a document that does not exist.
func (s *Service) Upload(ctx context.Context, p authz.Principal, candidateID, source, fileName string, data []byte, replace []string) (Document, error) {
	contentType, ok := DetectContentType(fileName, data)
	if !ok {
		return Document{}, apperr.New(api.ErrorCodeUNSUPPORTEDMEDIATYPE, "Upload "+filekind.Accepted+".")
	}
	read, err := readFirst(contentType, data) // before the transaction: it parses the whole file
	if err != nil {
		return Document{}, err
	}
	var doc Document
	var storedKey string
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		// The candidate has this exact file already: never twice.
		if same, err := s.sameContent(ctx, tx, &candidateID, data); err != nil {
			return err
		} else if same != nil {
			return duplicateError(*same)
		}
		var err error
		doc, storedKey, err = s.addRead(ctx, tx, p.TenantID, p.UserID, candidateID, source, fileName, contentType, read, data, replace, nil)
		return err
	})
	if err != nil && storedKey != "" {
		// The transaction rolled back, so nothing refers to the file.
		err = errors.Join(err, s.files.Delete(storedKey))
	}
	return doc, err
}

// add stores a file for a candidate, records it and queues its text
// extraction, in the caller's transaction. storedKey is set once the file is
// written, so the caller can remove it if the transaction rolls back.
// imported (nil: not) says it came with an import.
func (s *Service) add(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, source, fileName, contentType string, data []byte, replace []string, imported *Imported) (doc Document, storedKey string, err error) {
	read, err := readFirst(contentType, data)
	if err != nil {
		return Document{}, "", err
	}
	return s.addRead(ctx, tx, tenantID, actorID, candidateID, source, fileName, contentType, read, data, replace, imported)
}

// readFirst reads a text, RTF or ODT file here (nil for other kinds, read by
// the AI worker), before anything is stored: no text, no file. Call it before
// the transaction where it can be: it parses the whole file.
func readFirst(contentType string, data []byte) (*api.DocumentTextExtractedJob, error) {
	var read *api.DocumentTextExtractedJob // nil: read later
	if filekind.ReadHere(contentType) {
		r := readHere("", contentType, data)
		if r.Status != api.ExtractionStatusExtracted {
			return nil, apperr.New(api.ErrorCodeUNSUPPORTEDMEDIATYPE, "No readable text was found in this "+filekind.Short(contentType)+" file.")
		}
		read = &r
	}
	return read, nil
}

// addRead is add for a file read already (readFirst), in the caller's transaction.
func (s *Service) addRead(ctx context.Context, tx pgx.Tx, tenantID, actorID, candidateID, source, fileName, contentType string, read *api.DocumentTextExtractedJob, data []byte, replace []string, imported *Imported) (doc Document, storedKey string, err error) {
	exists, err := s.candidates.Exists(ctx, tx, candidateID)
	if err != nil {
		return Document{}, "", err
	}
	if !exists {
		return Document{}, "", apperr.NotFound("candidate")
	}
	if !IsCV(source) && len(replace) > 0 {
		var errs apperr.FieldErrors
		errs.Add("replaceDocumentIds", "a reference file replaces no CV")
		return Document{}, "", errs.Err()
	}
	if IsCV(source) { // a reference file is not a CV: it takes no CV's slot
		if err := checkCVSlots(ctx, tx, candidateID, source == "formatted", replace); err != nil {
			return Document{}, "", err
		}
	}
	main, err := becomesMain(ctx, tx, candidateID, source, replace, imported) // the first CV of a profile is its main CV
	if err != nil {
		return Document{}, "", err
	}
	gone, err := s.binReplaced(ctx, tx, tenantID, actorID, replace)
	if err != nil {
		return Document{}, "", err
	}
	// At most 8 files a profile, reference files too; those replaced are in the Bin now.
	if err := checkFileRoom(ctx, tx, candidateID, 0); err != nil {
		return Document{}, "", err
	}
	q := store.New(tx)
	id, at, err := imported.newID(ctx, q, candidateID)
	if err != nil {
		return Document{}, "", err
	}
	key := tenantID + "/" + id
	if err := s.files.Put(key, data); err != nil {
		return Document{}, "", err
	}
	if main { // one that gives way to it
		if err := q.ClearMainDocument(ctx, candidateID); err != nil {
			return Document{}, key, err
		}
	}
	row, err := q.InsertDocument(ctx, store.InsertDocumentParams{
		ID: id, CandidateID: candidateID, Source: source, FileName: CleanFileName(fileName),
		ContentType: contentType, SizeBytes: int64(len(data)), Sha256: SumOf(data), StorageKey: key, CreatedBy: addedBy(actorID),
		Imported: imported != nil, CreatedAt: at, IsMain: main,
	})
	if err != nil {
		return Document{}, key, err
	}
	if err := imported.keep(ctx, q, id); err != nil { // before it is read: what the AI answered about it already
		return Document{}, key, err
	}
	if read != nil {
		// A text, RTF or ODT file is read here and now: no tool to run.
		read.DocumentId = id
		if err := s.applyExtraction(ctx, tx, tenantID, *read, imported.rank()); err != nil {
			return Document{}, key, err
		}
		if row, err = q.GetDocument(ctx, id); err != nil {
			return Document{}, key, err
		}
	} else if err := s.queueExtraction(ctx, tx, tenantID, row, imported.rank()); err != nil {
		return Document{}, key, err
	}
	// A Word, RTF or ODT CV also gets a PDF copy, so it can be previewed as it
	// looks and sent as a PDF: a formatted CV too, made here or uploaded (1.227.1).
	if filekind.Office(contentType) {
		if err := s.queuePdf(ctx, tx, tenantID, id, key, imported.rank()); err != nil {
			return Document{}, key, err
		}
		queued := string(api.PdfStatusQueued)
		row.PdfStatus = &queued
	}
	uploaded := map[string]any{"candidateId": candidateID, "source": source, "fileName": row.FileName}
	if row.ReadFree {
		uploaded["readFree"] = true
	}
	if main {
		uploaded["main"] = true
	}
	if !IsCV(source) {
		delete(uploaded, "fileName") // ids only: a referee's file name may say who they are
	}
	if err := audit.Record(ctx, tx, audit.Entry{
		Action: "document.uploaded", EntityType: "document", EntityID: id, Changes: uploaded,
	}); err != nil {
		return Document{}, key, err
	}
	if err := leftMain(ctx, tx, gone...); err != nil {
		return Document{}, key, err
	}
	return fromRow(row), key, nil
}

// List returns a candidate's documents, newest first, without their text.
// With references, reference files too (row-level security shows them only
// to those who may read sensitive notes). What is still to be made of them
// is made with people's own work from now on (lookedAt).
func (s *Service) List(ctx context.Context, p authz.Principal, candidateID string, references bool) ([]Document, error) {
	var docs []Document
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		exists, err := s.candidates.Exists(ctx, tx, candidateID)
		if err != nil {
			return err
		}
		if !exists {
			return apperr.NotFound("candidate")
		}
		rows, err := store.New(tx).ListDocumentsForCandidate(ctx, store.ListDocumentsForCandidateParams{CandidateID: candidateID, WithReferences: references})
		if err != nil {
			return err
		}
		docs = make([]Document, len(rows))
		for i, r := range rows {
			docs[i] = fromRow(store.Document(r))
		}
		if err := lookedAt(ctx, tx, docs); err != nil {
			return err
		}
		return readingJobs(ctx, tx, docs)
	})
	return docs, err
}

// Get returns one document, including its extracted text.
func (s *Service) Get(ctx context.Context, p authz.Principal, id string) (Document, error) {
	var doc Document
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).GetDocument(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("document")
		}
		if err != nil {
			return err
		}
		if err := s.openCV(ctx, tx, row); err != nil { // its text holds the salary
			return err
		}
		doc = fromRow(row)
		doc.ExtractedText = row.ExtractedText
		doc.ParsedProfile = row.ParsedProfile
		wrong, err := store.New(tx).IsReadWrong(ctx, id)
		if err != nil {
			return err
		}
		doc.ReadWrong = &wrong
		one := []Document{doc}
		err = readingJobs(ctx, tx, one)
		doc = one[0]
		return err
	})
	return doc, err
}

// Parse reads a document again (for CVs uploaded before parsing existed, or
// after the reader improved): its text is taken out of the file again (a
// newer reader sees more, such as tables), then its details are read. A file
// whose text is read here (text, RTF, ODT) only has its details read again.
// One that came with an import is read by the free rules until a person asks
// (automatic: HyPlug does, so it stays so); then the AI reads that one CV,
// and nothing else paid starts from it (cvChanged). Either way someone waits
// for it on a page, so it goes with people's own work, not with the import's.
func (s *Service) Parse(ctx context.Context, p authz.Principal, id string, automatic bool) (Document, error) {
	var doc Document
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		// Locked before looking for a reading under way: two asking at once,
		// or a reading ending at that moment (endReading), wait for each other.
		if _, err := q.LockDocument(ctx, id); database.IsNoRows(err) {
			return apperr.NotFound("document")
		} else if err != nil {
			return err
		}
		row, err := q.GetDocument(ctx, id)
		if err != nil {
			return err
		}
		if !IsCV(row.Source) { // a referee's file has no details to read
			return notACV()
		}
		retryText := row.Status == string(api.DocumentStatusFailed) && !filekind.ReadHere(row.ContentType)
		if !hasText(row.ExtractedText) && !retryText {
			return apperr.New(api.ErrorCodeDOCUMENTHASNOTEXT, "This document has no text to read yet.")
		}
		if row.ReadFree && !automatic {
			// Even while its text is being taken out: read with the AI after. While the
			// free rules read its details, it stays theirs, to be asked for again then.
			rules, err := jobqueue.Active(ctx, tx, detailKinds, "documentId", id)
			if err != nil {
				return err
			}
			if !rules {
				if err := q.ReadWithAI(ctx, id); err != nil {
					return err
				}
				row.ReadFree = false
			}
		}
		// Asked again while it is read (a second click, two people): the
		// reading under way answers both, never a second job.
		if active, err := jobqueue.Active(ctx, tx, readingKinds, "documentId", id); err != nil {
			return err
		} else if active {
			doc = fromRow(row)
			return jobqueue.Raise(ctx, tx, readingKinds, "documentId", []string{id}, jobqueue.RankNormal)
		}
		switch {
		case retryText: // its text could not be read: from the file again
			if err := s.queueExtraction(ctx, tx, p.TenantID, row, jobqueue.RankNormal); err != nil {
				return err
			}
			if row, err = q.RequeueExtraction(ctx, id); err != nil {
				return err
			}
			doc = fromRow(row)
		case filekind.ReadHere(row.ContentType):
			err = s.queueParse(ctx, tx, p.TenantID, row, jobqueue.RankNormal)
		default:
			err = s.queueExtraction(ctx, tx, p.TenantID, row, jobqueue.RankNormal)
			if err == nil {
				_, err = q.QueueParse(ctx, row.ID)
			}
		}
		if err != nil {
			return err
		}
		if !retryText {
			queued := string(api.DocumentParseStatusQueued)
			doc = fromRow(row)
			doc.ParseStatus = &queued
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "document.parse_requested", EntityType: "document", EntityID: id})
	})
	return doc, err
}

// queueExtraction takes a stored file's text out again (then its details are
// read, as after an upload), with a link signed now: one in an old job may
// have expired, or come from another server; at rank in the queue.
func (s *Service) queueExtraction(ctx context.Context, tx pgx.Tx, tenantID string, row store.Document, rank int) error {
	_, err := jobqueue.EnqueueRanked(ctx, tx, tenantID, api.JobKindDocumentExtractText, api.DocumentExtractTextJob{
		DocumentId: row.ID, DownloadUrl: s.files.SignedURL(row.StorageKey, downloadLinkTTL),
		ContentType: row.ContentType, FileName: row.FileName, SizeBytes: row.SizeBytes,
	}, rankOf(row, rank))
	return err
}

func fromRow(r store.Document) Document {
	d := Document{
		ID: r.ID, CandidateID: r.CandidateID, Source: r.Source, FileName: r.FileName,
		ContentType: r.ContentType, SizeBytes: r.SizeBytes, SHA256: r.Sha256, Status: r.Status,
		Extractor: r.Extractor, ErrorMessage: r.ErrorMessage, Warnings: r.ExtractionWarnings,
		ParseStatus: r.ParseStatus, ParseError: r.ParseError, PdfStatus: r.PdfStatus, CreatedAt: r.CreatedAt, UpdatedAt: r.UpdatedAt,
		Main: r.IsMain, UploadedAs: r.Source, FreeReading: r.ReadFree && !readWithAI(r.Parser),
		ReadOutdated: r.Source != "formatted" && r.ParseStatus != nil && *r.ParseStatus == string(api.DocumentParseStatusParsed) &&
			ReadByOlderRules(r.Parser),
	}
	if r.FirstSource != nil {
		d.UploadedAs = *r.FirstSource
	}
	if d.Warnings == nil {
		d.Warnings = []string{}
	}
	if r.PageCount != nil {
		n := int(*r.PageCount)
		d.PageCount = &n
	}
	return d
}

// addedBy is who added a document: the person, or the system when none is
// named (a CV that came in by email).
func addedBy(actorID string) string {
	if actorID == "" {
		return authz.SystemUserID
	}
	return actorID
}
