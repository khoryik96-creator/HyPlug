package documents

// CVs that came with an import (1.254.15): JobAdder's archive brought in, or
// very many files dropped at once and given to the free rules. A migration of
// 80,000 people must not use the company's AI up, so the free rules alone
// read them (read_free), until a person asks for one to be read again
// (Parse), and after everyone's own work in the queue, unless someone waits
// for that one (Imported.Waited, lookedAt); and nothing paid ever starts
// by itself from them (imported: no fit score, no check of a new profile).
// What the AI answered about the very same text elsewhere is given back,
// never paid twice, also when it answers after they were brought in.

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Imported is what is known of a CV that came with an import: what the AI
// answered about its text before (AiAnswer rows as JSON; none: ""), and
// whether someone waits for it (a person brought in on their own, files
// dropped on Import profiles).
type Imported struct {
	TextSHA256 string
	Answers    []byte
	Waited     bool
	Place      *Place // one of an archive's; nil: added now
	// Over are the candidate's CVs from the same archive that are older than
	// this one there, the oldest first, and Under their CVs newer there, also
	// one uploaded here that the archive has too: it comes in front of the
	// first, and behind the others (Place). Replace: on a full profile it takes
	// the place of the oldest of Over (makeRoom).
	Over, Under []string
	Replace     bool
	main        bool // the CV it takes the place of was the main one (makeRoom)
}

// Place is where an archive's CV comes among a candidate's: by the date it
// has there (At; nil: behind them all), in front of the first of theirs that it
// is newer than: there, for those the archive has too (Imported.Over, Under:
// before 1.262.0 an archive's CVs were dated the day they were brought in), and
// by their date here for the rest. Their newest CV is what search, the AI and
// the page open, so an old one brought in never passes for it. Behind is one
// it stays behind whatever their dates (a document; "": none).
type Place struct {
	At     *time.Time
	Behind string
}

// newID is a new document's id and when it counts as added (nil: now).
func (i *Imported) newID(ctx context.Context, q *store.Queries, candidateID string) (id string, at *time.Time, err error) {
	if i == nil || i.Place == nil {
		id, err = q.NewDocumentID(ctx)
		return id, nil, err
	}
	placed, err := q.PlaceArchivedDocument(ctx, store.PlaceArchivedDocumentParams{At: i.Place.At, CandidateID: candidateID, Behind: i.Place.Behind, Over: i.Over, Under: i.Under})
	return placed.ID, &placed.CreatedAt, err
}

// makeRoom moves the CV this one takes the place of to the Bin, as one a
// person replaces, and says which: on a profile with no room for another (its
// own CVs, or its files altogether), the oldest of those it may (Over): their
// main CV only when no one chose it and there is no other. With none (""),
// this one stays out.
func (s *Service) makeRoom(ctx context.Context, tx pgx.Tx, tenantID, candidateID string, i *Imported) (string, error) {
	if i == nil || !i.Replace || len(i.Over) == 0 {
		return "", nil
	}
	q := store.New(tx)
	if err := q.LockCandidateCVs(ctx, candidateID); err != nil {
		return "", err
	}
	own, err := q.CVsInCategory(ctx, store.CVsInCategoryParams{CandidateID: candidateID, Formatted: false})
	if err != nil {
		return "", err
	}
	files, err := q.CandidateFileCount(ctx, candidateID)
	if err != nil || (len(own) < originalLimit && files < FileLimit) {
		return "", err
	}
	goes, err := q.OldestArchivedCV(ctx, store.OldestArchivedCVParams{CandidateID: candidateID, Over: i.Over})
	if database.IsNoRows(err) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	i.main = goes.IsMain
	_, err = s.binReplaced(ctx, tx, tenantID, "", []string{goes.ID})
	return goes.ID, err
}

// rank is where a new CV's first jobs go in the queue (nil: one uploaded):
// an import's after everything else, unless someone waits for that one. What
// follows them keeps their place (rankOf).
func (i *Imported) rank() int {
	if i == nil || i.Waited {
		return jobqueue.RankNormal
	}
	return jobqueue.RankImport
}

// keep saves what the AI answered before with the document, for its first
// reading (keptAnswers gives it back when its text is the same).
func (i *Imported) keep(ctx context.Context, q *store.Queries, documentID string) error {
	if i == nil || !answered(i.Answers) || i.TextSHA256 == "" {
		return nil
	}
	return q.SaveReading(ctx, store.SaveReadingParams{DocumentID: documentID, TextSha256: i.TextSHA256, Reader: readerWaiting, AiAnswers: i.Answers})
}

// readerWaiting is a document_reading's reader while its answers were handed
// over and no reading has ended with them yet.
const readerWaiting = "archive"

// GiveAnswers hands a candidate's CV what the paid AI answered about its text
// elsewhere, after it was added (the archive's reading of it ended once they
// were brought in), in the caller's transaction, and has it read again with
// that: nothing new is asked, nothing paid. One that has the AI's answers
// about that text already keeps its own.
func (m *Module) GiveAnswers(ctx context.Context, tx pgx.Tx, tenantID, documentID string, known Imported) error {
	return m.service.giveAnswers(ctx, tx, tenantID, documentID, known)
}

func (s *Service) giveAnswers(ctx context.Context, tx pgx.Tx, tenantID, id string, known Imported) error {
	if !answered(known.Answers) || known.TextSHA256 == "" {
		return nil
	}
	q := store.New(tx)
	if _, err := q.LockDocument(ctx, id); database.IsNoRows(err) {
		return nil
	} else if err != nil {
		return err
	}
	row, err := q.GetDocument(ctx, id)
	if err != nil {
		return err
	}
	read := hasText(row.ExtractedText)
	if read && TextFingerprint(*row.ExtractedText) != known.TextSHA256 {
		return nil // its text is another here: they are not about it
	}
	own, err := q.GetReading(ctx, id)
	if err != nil && !database.IsNoRows(err) {
		return err
	}
	if err == nil && own.TextSha256 == known.TextSHA256 && answered(own.AiAnswers) {
		return nil
	}
	if err := known.keep(ctx, q, id); err != nil {
		return err
	}
	if !read || row.BinnedAt != nil {
		return nil // read with them once its text is in, or once it is back and asked for
	}
	if active, err := jobqueue.Active(ctx, tx, readingKinds, "documentId", id); err != nil || active {
		return err // that reading was queued without them: read again when it ends (answersWaiting)
	}
	if err := s.queueParse(ctx, tx, tenantID, row, jobqueue.RankImport); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "document.parse_requested", EntityType: "document", EntityID: id, Changes: map[string]any{"via": "jobadder"}})
}

// answersWaiting says whether the AI's answers about a document's text were
// handed over while it was being read without them (used: those it took).
func answersWaiting(ctx context.Context, q *store.Queries, row store.Document, used *[]api.AiAnswer) (bool, error) {
	if used != nil && len(*used) > 0 {
		return false, nil
	}
	r, err := q.GetReading(ctx, row.ID)
	if database.IsNoRows(err) {
		return false, nil
	}
	return err == nil && r.Reader == readerWaiting && answered(r.AiAnswers) && r.TextSha256 == TextFingerprint(*row.ExtractedText), err
}

// answered: some answers are there (rows of AiAnswer as JSON).
func answered(answers []byte) bool {
	var list []json.RawMessage
	return json.Unmarshal(answers, &list) == nil && len(list) > 0
}

// cvChanged tells whoever works on what a candidate sent (whenRead: their
// open jobs scored again, a new profile checked against the open jobs) that a
// CV of theirs was read, or moved to or from formatted. Nothing paid starts
// by itself from a CV that came with an import: not for this one, whoever
// had it read again or tagged it, nor when one is what that work would read
// (their newest).
func (s *Service) cvChanged(ctx context.Context, tx pgx.Tx, tenantID string, row store.Document) error {
	if row.Imported {
		return nil
	}
	imported, err := store.New(tx).LatestCvImported(ctx, row.CandidateID)
	if err != nil && !database.IsNoRows(err) || imported {
		return err
	}
	for _, hook := range s.whenRead {
		if err := hook(ctx, tx, tenantID, row.CandidateID); err != nil {
			return err
		}
	}
	return nil
}

// Added is what became of a file that came with an import: the CV it is
// (ID), whether it is new (else the candidate had that very file already), and
// the CV that went to the Bin for it (Replaced; "" for none).
type Added struct {
	ID       string
	New      bool
	Replaced string
}

// AddImported is AddFileAs for a CV that came with an import. One refused (no
// room, a virus in it) changes nothing, though the caller's transaction goes
// on: the CV it was to take the place of stays.
func (m *Module) AddImported(ctx context.Context, tx pgx.Tx, tenantID, candidateID, source, fileName string, data []byte, known Imported) (added Added, undo func(), err error) {
	undo = func() {}
	err = pgx.BeginFunc(ctx, tx, func(tx pgx.Tx) error { // a savepoint
		var err error
		added, undo, err = m.addFileAs(ctx, tx, tenantID, candidateID, source, fileName, data, &known)
		return err
	})
	return added, undo, err
}

// ImportedWaiting is how many CVs that came with an import have still to be
// read (their text, or what it says), in the caller's transaction.
func (m *Module) ImportedWaiting(ctx context.Context, tx pgx.Tx) (int, error) {
	n, err := store.New(tx).CountImportedWaiting(ctx)
	return int(n), err
}

// readWithAI says whether the paid AI had a part in what a reading found
// (its parser, e.g. rules@17+ai-history): an import's too, when what it
// answered in the archive was given back.
func readWithAI(parser *string) bool { return parser != nil && strings.Contains(*parser, "+ai") }

// rankOf is where a CV's next job goes in the queue: where the one before it
// was, and no later than people's own work when the CV is not an import's
// (or a person asked for it since).
func rankOf(row store.Document, before int) int {
	if row.ReadFree {
		return before
	}
	return min(before, jobqueue.RankNormal)
}

// lookedAt moves what is still to be made of these CVs (their text, details
// and PDF copy) up to people's own work: someone looks at them, and one
// brought in with thousands of others would wait behind them for hours.
func lookedAt(ctx context.Context, tx pgx.Tx, docs []Document) error {
	var waited []string
	for _, d := range docs {
		if beingRead(d) || (d.PdfStatus != nil && *d.PdfStatus == string(api.PdfStatusQueued)) {
			waited = append(waited, d.ID)
		}
	}
	return jobqueue.Raise(ctx, tx, slices.Concat(readingKinds, pdfKinds), "documentId", waited, jobqueue.RankNormal)
}

// mayAsk says whether a reading may ask the paid AI now (use: wanted, the AI
// on and allowance left), whether the AI is on at all (what it answered
// before still serves then), and which AI it is.
func (s *Service) mayAsk(ctx context.Context, tx pgx.Tx, tenantID string, wanted bool) (ai *api.AiAccess, use, on bool, err error) {
	if s.ai == nil {
		return nil, false, false, nil
	}
	if wanted {
		if ai, use, err = s.ai.Allowed(ctx, tx, tenantID, "cv_reading"); err != nil || use {
			return ai, use, use, err
		}
	}
	ai, on, err = s.ai.Access(ctx, tx)
	return ai, false, on, err
}
