package jobadder

// Settings › JobAdder import's Waiting list (1.254.0): the companies,
// contacts, jobs and placements waiting in the archive until Make live (held,
// and the contacts an earlier triage kept back), a kind and a page at a time,
// contacts with their bucket and its reasons, and one record's every field.
// Reading it changes nothing (no audit entry; waiting_edit.go and
// waiting_aside.go do), jobadder.transfer:manage, and never pay or fees:
// jobadder_record_pay is not read.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// WaitingPageSize is how many records a page of the Waiting list shows.
const WaitingPageSize = 50

// Unsorted is the Waiting list's bucket for contacts not sorted (never, or
// not since their record changed).
const Unsorted = "unsorted"

// WaitingQuery is a page of the Waiting list asked for.
type WaitingQuery struct {
	Entity, Bucket, Q string
	LeftOut           bool // those someone left out of Make live, instead of those waiting
	After             int
}

// WaitingPage is a page of the Waiting list, with every kind's count and the
// contacts' buckets.
type WaitingPage struct {
	Counts  map[string]int // entity -> waiting
	LeftOut map[string]int // entity -> left out of Make live
	Buckets map[string]int // keep, check, moved, dead, unsorted -> contacts of the view asked for
	Items   []Waiting
	Matched int  // of the kind, matching the search and bucket
	Next    *int // the After that goes on (nil at the end)
}

// scored is a waiting record's contact score, as read with it.
type scored struct {
	bucket                 *string
	score                  *int16
	reasons                []string
	lastActive             pgtype.Date
	jobs, placements       *int32
	leftOut                *string
	edited                 bool
	setBy                  *string // who left it out of Make live
	setAt                  *time.Time
	id, jobadderID, record string
}

// Waiting is a page of the Waiting list.
func (s *Service) Waiting(ctx context.Context, p authz.Principal, wq WaitingQuery) (WaitingPage, error) {
	if wq.Bucket != "" && wq.Entity != "contacts" {
		var fields apperr.FieldErrors
		fields.Add("bucket", "only contacts have buckets")
		return WaitingPage{}, fields.Err()
	}
	out := WaitingPage{Counts: map[string]int{"companies": 0, "contacts": 0, "jobs": 0, "placements": 0},
		LeftOut: map[string]int{"companies": 0, "contacts": 0, "jobs": 0, "placements": 0},
		Buckets: map[string]int{BucketKeep: 0, BucketCheck: 0, BucketMoved: 0, BucketDead: 0, Unsorted: 0}, Items: []Waiting{}}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		counts, err := q.CountJobadderHeld(ctx)
		if err != nil {
			return err
		}
		for _, c := range counts {
			out.Counts[c.Entity] = int(c.Held)
		}
		aside, err := q.CountJobadderSetAside(ctx)
		if err != nil {
			return err
		}
		for _, c := range aside {
			out.LeftOut[c.Entity] = int(c.N)
		}
		buckets, err := q.CountJobadderWaitingBuckets(ctx, wq.LeftOut)
		if err != nil {
			return err
		}
		for _, b := range buckets {
			out.Buckets[b.Bucket] = int(b.N)
		}
		rows, err := q.ListJobadderWaiting(ctx, store.ListJobadderWaitingParams{Entity: wq.Entity, Bucket: wq.Bucket, Words: WaitingWords(wq.Q),
			SetAside: wq.LeftOut, RowOffset: int32(wq.After), RowLimit: WaitingPageSize}) //nolint:gosec // bounded by the contract
		if err != nil {
			return err
		}
		for _, r := range rows {
			out.Matched = int(r.Matched)
			out.Items = append(out.Items, waitingOf(wq.Entity, scored{bucket: r.Bucket, score: r.Score, reasons: r.Reasons, lastActive: r.LastActive,
				jobs: r.Jobs, placements: r.Placements, leftOut: r.LeftOut, edited: r.Edited, setBy: r.SetAsideBy, setAt: r.SetAsideAt,
				id: r.ID, jobadderID: r.JobadderID, record: r.Record}))
		}
		if next := wq.After + len(rows); len(rows) > 0 && next < out.Matched {
			out.Next = &next
		}
		return s.lookAround(ctx, tx, q, out.Items)
	})
	return out, err
}

// WaitingRecord is one record of the Waiting list and its every field (pay
// and fees left out).
func (s *Service) WaitingRecord(ctx context.Context, p authz.Principal, id string) (Waiting, []Field, error) {
	var w Waiting
	var fields []Field
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		r, err := q.GetJobadderWaiting(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("JobAdder record waiting")
		}
		if err != nil {
			return err
		}
		w = waitingOf(r.Entity, scored{bucket: r.Bucket, score: r.Score, reasons: r.Reasons, lastActive: r.LastActive,
			jobs: r.Jobs, placements: r.Placements, leftOut: r.LeftOut, edited: r.Edits != nil, setBy: r.SetAsideBy, setAt: r.SetAsideAt,
			id: r.ID, jobadderID: r.JobadderID, record: r.Record})
		items := []Waiting{w}
		if err := s.lookAround(ctx, tx, q, items); err != nil {
			return err
		}
		w = items[0]
		fields, err = WaitingFields([]byte(r.Sent), w.Forgotten)
		return err
	})
	return w, fields, err
}

func waitingOf(entity string, r scored) Waiting {
	w := ReadWaiting(entity, r.jobadderID, []byte(r.record))
	w.ID, w.Reasons = r.id, []string{}
	w.KeptBack = r.leftOut != nil && *r.leftOut == Triaged
	w.Edited, w.SetBy, w.SetAt = r.edited, r.setBy, r.setAt
	if r.bucket == nil {
		return w
	}
	w.Bucket = r.bucket
	if r.reasons != nil {
		w.Reasons = r.reasons
	}
	if r.score != nil {
		n := int(*r.score)
		w.Score = &n
	}
	if r.jobs != nil {
		n := int(*r.jobs)
		w.Jobs = &n
	}
	if r.placements != nil {
		n := int(*r.placements)
		w.Placements = &n
	}
	if r.lastActive.Valid {
		t := time.Date(r.lastActive.Time.Year(), r.lastActive.Time.Month(), r.lastActive.Time.Day(), 0, 0, 0, 0, time.UTC)
		w.LastActive = &t
	}
	return w
}
