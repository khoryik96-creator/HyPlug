package jobadder

// The CV check, step 1 (1.206.0): the archive's résumés read in the
// background before anyone is brought in (the archive's "Read the
// archive's CVs", hp jobadder-read-cvs). Each archive person's newest
// résumé is queued for HyPlug's CV reader: its text taken out by the AI
// worker (a text, RTF or ODT file here), then read as a CV is (cvread_jobs.go).
// Someone already read (their newest résumé, read or being read) is left
// unless asked to read again. Nobody becomes a candidate. The free rules
// read them; the paid AI only as many as were chosen (cvai.go).

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"math"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

const (
	// readBatch is how many archive people one transaction looks at.
	readBatch = 200
	// readStuckAfter: a reading queued this long ago, still not done and
	// with no job left to do it (given up while the worker was away) is read
	// again. One with a job only waits: 80,000 take a day or more.
	readStuckAfter = 24 * time.Hour
	// cvLinkTTL covers the job waiting in a long queue and its retries.
	cvLinkTTL = 7 * 24 * time.Hour
)

// ReadOptions are a run's: at most Limit people (0: all), Again to read
// again those read before, DryRun to count only, AICVs how many the paid AI
// reads too (0: none), the most recently active first.
type ReadOptions struct {
	Limit  int
	Again  bool
	DryRun bool
	AICVs  int
}

// ReadCounts are what a run queued (WithAI of them for the AI too) and left.
type ReadCounts struct {
	Queued, AlreadyRead, NoResume, TooLarge, WithAI int
	// About how many tokens those WithAI take together, the most they may
	// (their budget), and what was left of the month before.
	AITokens, AIMost, AILeft int64
}

// toRead is an archive person with their own files, and what was read of them.
type toRead struct {
	id         string
	files      []store.JobadderPeopleToReadRow
	readFileID *string
	readStatus *string
	readAt     *time.Time
	hasJob     bool // queued longer than readStuckAfter ago, and still in the queue
}

// readingKinds are the jobs of an archive résumé's reading.
var readingKinds = []api.JobKind{api.JobKindJobadderCvExtract, api.JobKindJobadderCvExtracted, api.JobKindJobadderCvRead, api.JobKindJobadderCvReadDone}

// ReadCVs queues reading the archive's résumés, a batch of people a
// transaction, one audit entry a batch (ids and counts).
func (s *Service) ReadCVs(ctx context.Context, p authz.Principal, opts ReadOptions) (ReadCounts, error) {
	var c ReadCounts
	withAI := map[string]bool{}
	if opts.AICVs > 0 {
		var err error
		if withAI, c, err = s.readWithAI(ctx, p, opts); err != nil {
			return c, err
		}
	}
	after := ""
	for {
		done := false
		err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
			q := store.New(tx)
			rows, err := q.JobadderPeopleToRead(ctx, store.JobadderPeopleToReadParams{After: after, People: readBatch})
			if err != nil {
				return err
			}
			people, err := groupToRead(ctx, tx, rows, time.Now())
			if err != nil {
				return err
			}
			if len(people) < readBatch {
				done = true
			}
			var queued []string
			for _, person := range people {
				if opts.Limit > 0 && c.Queued >= opts.Limit {
					done = true
					break
				}
				after = person.id
				if withAI[person.id] {
					continue // queued just now
				}
				f, ok := s.resumeOf(person, &c, opts.Again)
				if !ok {
					continue
				}
				c.Queued++
				if opts.DryRun {
					continue
				}
				if err := s.queueRead(ctx, tx, q, p, person.id, f, nil); err != nil {
					return err
				}
				queued = append(queued, person.id)
			}
			if len(queued) == 0 {
				return nil
			}
			return s.audit(ctx, tx, "jobadder.cvs_queued", "jobadder_cv_check", p.TenantID,
				map[string]any{"people": queued, "again": opts.Again})
		})
		if err != nil || done {
			return c, err
		}
	}
}

// groupToRead is the query's rows (a person's files in a row each) by
// person, and whether a reading queued long ago still has its job.
func groupToRead(ctx context.Context, tx pgx.Tx, rows []store.JobadderPeopleToReadRow, now time.Time) ([]toRead, error) {
	var out []toRead
	for _, r := range rows {
		if len(out) == 0 || out[len(out)-1].id != r.PersonID {
			out = append(out, toRead{id: r.PersonID, readFileID: r.ReadFileID, readStatus: r.ReadStatus, readAt: r.ReadQueuedAt})
		}
		if r.FileID != nil {
			out[len(out)-1].files = append(out[len(out)-1].files, r)
		}
	}
	var old []string
	for _, person := range out {
		if beingRead(person) && now.Sub(*person.readAt) >= readStuckAfter {
			old = append(old, person.id)
		}
	}
	jobs, err := jobqueue.ActiveFor(ctx, tx, readingKinds, "personId", old)
	if err != nil {
		return nil, err
	}
	for i, person := range out {
		_, out[i].hasJob = jobs[person.id]
	}
	return out, nil
}

// beingRead: a reading of theirs was queued, and has not ended.
func beingRead(person toRead) bool {
	return person.readAt != nil && person.readStatus != nil && *person.readStatus != "read" && *person.readStatus != "failed"
}

// cvLimit is the largest résumé HyPlug takes, in bytes.
func (s *Service) cvLimit() int64 {
	if s.deps.MaxCVBytes > 0 {
		return s.deps.MaxCVBytes
	}
	return math.MaxInt64
}

// resumeOf is the résumé of person to read now, the newest of those not too
// large (ok false: none, or read already, counted in c).
func (s *Service) resumeOf(person toRead, c *ReadCounts, again bool) (store.JobadderPeopleToReadRow, bool) {
	var files []ResumeFile
	var rows []store.JobadderPeopleToReadRow
	tooLarge := false
	for _, f := range person.files {
		file := ResumeFile{ID: *f.FileID}
		if f.Meta != nil {
			file.Meta = json.RawMessage(*f.Meta)
		}
		if f.SizeBytes != nil && *f.SizeBytes > s.cvLimit() {
			tooLarge = tooLarge || TakenAsCV(FileKind(file.Meta))
			continue
		}
		files, rows = append(files, file), append(rows, f)
	}
	i := NewestResume(files)
	switch {
	case i < 0 && tooLarge:
		c.TooLarge++
	case i < 0:
		c.NoResume++
	case readAlready(person, *rows[i].FileID, again, time.Now()):
		c.AlreadyRead++
	default:
		return rows[i], true
	}
	return store.JobadderPeopleToReadRow{}, false
}

// readAlready: this very résumé was read (or could not be; again: read
// again), or a reading of theirs was queued lately, or is in the queue still,
// and is not done (never queued twice: it would be read twice, and the first
// reading's text dropped).
func readAlready(person toRead, fileID string, again bool, now time.Time) bool {
	if beingRead(person) {
		return person.hasJob || now.Sub(*person.readAt) < readStuckAfter
	}
	return person.readStatus != nil && !again && person.readFileID != nil && *person.readFileID == fileID
}

// queueRead starts a person's reading: their résumé's text taken out by the
// AI worker, or read here (a text, RTF or ODT file), then read: by the free
// rules, and by the paid AI from budget (nil: not).
func (s *Service) queueRead(ctx context.Context, tx pgx.Tx, q *store.Queries, p authz.Principal, personID string, f store.JobadderPeopleToReadRow, budget *string) error {
	run := rand.Text()
	if err := q.StartJobadderCvReading(ctx, store.StartJobadderCvReadingParams{PersonID: personID, FileID: *f.FileID,
		Status: "extracting", RunKey: run, RequestedBy: requestedBy(p), AiBudgetID: budget}); err != nil {
		return err
	}
	name, ctype := ptr(f.FileName), ptr(f.ContentType)
	if mayReadHere(name, ctype) {
		data, err := s.readFile(*f.StorageKey)
		if err != nil { // gone from storage, say: this one fails, the run goes on
			logx.From(ctx).Warn("archive résumé could not be opened", "person_id", personID, "error", err)
			return s.cvTextRead(ctx, tx, p.TenantID, personID, run, nil, "The résumé file could not be opened.")
		}
		if kind, ok := filekind.Detect(name, data); ok && filekind.ReadHere(kind) {
			text, err := filekind.Text(kind, data)
			if err != nil {
				return s.cvTextRead(ctx, tx, p.TenantID, personID, run, nil, "This résumé has no text to read.")
			}
			return s.cvTextRead(ctx, tx, p.TenantID, personID, run, &text, "")
		}
	}
	var size int64
	if f.SizeBytes != nil {
		size = *f.SizeBytes
	}
	_, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindJobadderCvExtract, api.JobadderCvExtractJob{
		PersonId: personID, RunKey: run, DownloadUrl: s.files.SignedURL(*f.StorageKey, cvLinkTTL), ContentType: ctype, FileName: name, SizeBytes: size,
	})
	return err
}

// mayReadHere: a file JobAdder says, or names, is a text, RTF or ODT file.
func mayReadHere(name, contentType string) bool {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".txt", ".rtf", ".odt":
		return true
	}
	ct, _, _ := strings.Cut(strings.ToLower(contentType), ";")
	return filekind.ReadHere(strings.TrimSpace(ct)) || ct == "application/rtf" || ct == "text/rtf"
}
