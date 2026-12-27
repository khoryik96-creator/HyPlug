package jobadder

// What JobAdder still sends of people already brought into HyPlug. Theirs
// keeps growing while a team moves over: a new note, a newer CV. The import
// that brings it into the archive puts it on the candidate they became, once
// each (live_at, placed_at), so one that stopped half way, or someone who was
// in the Bin meanwhile, is caught up by the next. Notes are copied as Bring
// into HyPlug copies them; a new CV takes its place among theirs by its date
// in JobAdder, and on a full profile the place of their oldest CV from
// JobAdder, which goes to the Bin (never one a person added, nor their main
// CV). An undone merge takes what came for the duplicate meanwhile back to
// them (follow.go). It updates the profile once read, as one uploaded does. What changes in
// JobAdder's own fields (a phone, a title), or in a note copied before, is not
// passed on: once they are here, that is HyPlug's own. Those brought in before
// their work status, IT skills and salary came along get them once (giveExtras).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
)

// LaterCounts is what a run gave to people already in HyPlug.
type LaterCounts struct {
	People  int // given something
	Filled  int // of them, whose profile was filled in: they came in before that was done (Extras)
	Notes   int
	CVs     int
	CVsLeft int // no room on the profile, or not taken: on their JobAdder page only
	InBin   int // in HyPlug's Bin: given theirs by an import once restored
	Failed  int // something went wrong with theirs, or a file is gone from the server's disk: the next import tries again
}

// later gives everyone brought in what the archive has of them since, each
// in a transaction of their own.
func (im *importer) later(ctx context.Context) error {
	var ids []string
	if err := im.write(ctx, func(tx pgx.Tx) (err error) {
		ids, err = store.New(tx).JobadderCandidatesWithMore(ctx)
		return err
	}); err != nil {
		return err
	}
	return im.forEach(ctx, ids, "what the archive has of", func(ctx context.Context, id string) error {
		did, err := im.giveMore(ctx, id)
		if err == nil {
			im.counts.Later.add(did)
		}
		return err
	}, func() { im.counts.Later.Failed++ })
}

// forEach gives each candidate something (what), again when others were at
// work on the same; one whose own trouble it is (failed) is passed over.
func (im *importer) forEach(ctx context.Context, ids []string, what string, give func(ctx context.Context, id string) error, failed func()) error {
	for _, id := range ids {
		err := give(ctx, id)
		for try := 1; try < 3 && err != nil && troubleOf(err) == troubleAgain && ctx.Err() == nil; try++ {
			time.Sleep(time.Duration(try) * 100 * time.Millisecond)
			err = give(ctx, id)
		}
		if err == nil {
			continue
		}
		if ctx.Err() != nil || !aboutOne(err) {
			return fmt.Errorf("%s candidate %s: %w", what, id, err)
		}
		logx.From(ctx).Warn("someone in HyPlug was not given what JobAdder has of them", "what", what, "candidate_id", id, "error", err)
		failed()
	}
	return nil
}

// aboutOne: err is about one person, and the others go on.
func aboutOne(err error) bool {
	switch troubleOf(err) {
	case troubleRefused, troubleGone, troubleAgain, troublePerson:
		return true
	case troubleScanner, troubleImport, troubleDisk, troubleDatabase, troubleConnection:
	}
	return false
}

func (c *LaterCounts) add(d LaterCounts) {
	c.People, c.Filled, c.Notes, c.CVs = c.People+d.People, c.Filled+d.Filled, c.Notes+d.Notes, c.CVs+d.CVs
	c.CVsLeft, c.InBin, c.Failed = c.CVsLeft+d.CVsLeft, c.InBin+d.InBin, c.Failed+d.Failed
}

// giveMore gives one candidate the notes and résumés that came since. A dry
// run counts them and puts everything back at once: its one transaction would
// else hold each of them, and keep them from being merged, until it ends.
func (im *importer) giveMore(ctx context.Context, candidateID string) (did LaterCounts, err error) {
	var undo []func()
	saving := false // all is written, the transaction is ending
	err = im.write(ctx, func(tx pgx.Tx) (err error) {
		if did, err = im.give(ctx, tx, candidateID, &undo); err != nil {
			return err
		}
		if im.dry != nil {
			return errDry
		}
		saving = true
		return nil
	})
	if errors.Is(err, errDry) {
		return did, nil
	}
	if err != nil && !saving { // as Bring: a connection lost while saving may have saved it all the same
		for _, u := range undo {
			u()
		}
	}
	return did, err
}

// give is giveMore's work, in its transaction.
func (im *importer) give(ctx context.Context, tx pgx.Tx, candidateID string, undo *[]func()) (did LaterCounts, err error) {
	if err := audit.NoWebhooks(ctx, tx); err != nil {
		return did, err
	}
	there, err := im.s.deps.Candidates.HoldMerging(ctx, tx, candidateID)
	if err != nil {
		return did, err
	}
	if !there {
		return LaterCounts{InBin: 1}, nil
	}
	records, has, err := laterOf(ctx, store.New(tx), candidateID)
	if err != nil {
		return did, err
	}
	filled, err := im.giveExtras(ctx, tx, candidateID, records)
	if err != nil {
		return did, err
	}
	by, err := im.broughtBy(ctx, tx, records)
	if err != nil {
		return did, err
	}
	if err := im.s.bringNotes(ctx, tx, by, candidateID, records); err != nil {
		return did, err
	}
	if err := im.s.bringFiles(ctx, tx, im.who, candidateID, records, cvsHow{later: true, has: has, dry: im.dry != nil}, undo); err != nil {
		return did, err
	}
	if err := given(ctx, tx, im.who.TenantID, records); err != nil {
		return did, err
	}
	for _, r := range records {
		if r.filesGone > 0 {
			did.Failed = 1
			logx.From(ctx).Warn("someone in HyPlug was not given CVs from JobAdder: their files are not on the disk", "candidate_id", candidateID, "files", r.filesGone)
		}
		did.Notes, did.CVs, did.CVsLeft = did.Notes+r.notesAdded, did.CVs+r.filesAdded, did.CVsLeft+r.resumesLeft
		if r.notesAdded+r.filesAdded+r.resumesLeft == 0 {
			continue
		}
		if err := im.s.audit(ctx, tx, "jobadder.brought_more", "jobadder_person", r.ID, map[string]any{
			"candidateId": candidateID, "notesAdded": r.notesAdded, "filesAdded": r.filesAdded, "resumesLeft": r.resumesLeft}); err != nil {
			return did, err
		}
	}
	if filled {
		did.Filled = 1
	}
	if did.Filled+did.Notes+did.CVs > 0 {
		did.People = 1
	}
	return did, nil
}

// giveExtras gives a candidate, once, what else HyPlug has a place for in the
// records they were brought in from before that came along (1.284.0), and says
// whether it filled anything in.
func (im *importer) giveExtras(ctx context.Context, tx pgx.Tx, candidateID string, records []*record) (bool, error) {
	q := store.New(tx)
	var ids []string
	var all []Extras
	records = slices.DeleteFunc(slices.Clone(records), func(r *record) bool { return r.ExtrasAt != nil })
	slices.SortStableFunc(records, func(a, b *record) int { return newestFirst(a.LastActiveAt, b.LastActiveAt) })
	for _, r := range records {
		e, err := extrasOf(ctx, q, r.JobadderPerson)
		if err != nil {
			return false, err
		}
		ids, all = append(ids, r.ID), append(all, e)
	}
	if len(ids) == 0 {
		return false, nil
	}
	filled, held, err := im.s.deps.Candidates.GiveExtras(ctx, tx, im.who, candidateID, all...)
	if err != nil || held { // held: the next import asks again
		return false, err
	}
	return len(filled) > 0, q.SetJobadderExtrasGiven(ctx, ids)
}

// newestFirst orders two moments, one not known last.
func newestFirst(a, b *time.Time) int {
	switch {
	case a == nil && b == nil:
		return 0
	case a == nil:
		return 1
	case b == nil:
		return -1
	}
	return b.Compare(*a)
}

// broughtBy is the import working for whoever brought them in: their notes
// are by that person ("brought in by"), as those that came along then, while
// the log says the import wrote them.
func (im *importer) broughtBy(ctx context.Context, tx pgx.Tx, records []*record) (authz.Principal, error) {
	by := im.who
	for _, r := range records {
		if r.BroughtBy == nil {
			continue
		}
		names, err := im.s.deps.Users.UserNames(ctx, tx, []string{*r.BroughtBy})
		if err != nil {
			return by, err
		}
		if name := names[*r.BroughtBy]; name != "" {
			by.UserID, by.Name = *r.BroughtBy, name
			break
		}
	}
	return by, nil
}

// laterOf are a candidate's JobAdder records, held, each with only what came
// since, and the CVs they have that JobAdder has too.
func laterOf(ctx context.Context, q *store.Queries, candidateID string) (records []*record, has []datedCV, err error) {
	people, err := q.LockJobadderPeopleOfCandidate(ctx, candidateID)
	if err != nil {
		return nil, nil, err
	}
	for _, p := range people {
		r := &record{JobadderPerson: p}
		notes, err := q.JobadderLaterNotes(ctx, p.ID)
		if err != nil {
			return nil, nil, err
		}
		for _, n := range notes {
			r.notes = append(r.notes, store.JobadderPersonNotesRow(n))
		}
		files, err := q.JobadderLaterFiles(ctx, p.ID)
		if err != nil {
			return nil, nil, err
		}
		for _, f := range files {
			r.files = append(r.files, store.JobadderPersonFilesRow(f))
		}
		records = append(records, r)
	}
	has, err = cvsThere(ctx, q, candidateID)
	return records, has, err
}

// cvsThere are a candidate's CVs that JobAdder has too, as far as is known.
func cvsThere(ctx context.Context, q *store.Queries, candidateID string) (has []datedCV, err error) {
	docs, err := q.JobadderDocumentsOfCandidate(ctx, candidateID)
	for _, d := range docs {
		cv := datedCV{id: d.ID, made: d.MadeDocument}
		if d.Meta != nil {
			cv.at = FileDate(json.RawMessage(*d.Meta))
		}
		has = alsoThere(has, cv)
	}
	return has, err
}
