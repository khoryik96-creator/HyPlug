package documents

// The first CV of a profile is its main CV by itself (1.303.0): shown first
// and opened by default, however it came in (uploaded, imported, from the
// careers page, an email or JobAdder's archive). One that comes later beside
// it changes nothing: which is the main CV is then a person's choice (Tag).
// Of several, the only one left in the end is it too (leftMain).
//
// A mark HyPlug set by itself (main_auto) is no such choice, and gives way
// where a chosen one stays: to the first CV the candidate sent, when it was
// on LinkedIn's PDF of their profile, a file tagged Other or a CV tagged
// formatted since; and to a newer CV from an archive that finds no other room
// (makeRoom). A formatted CV and a reference file never get it by themselves.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// isSent says whether a CV of this source is one the candidate sent, here or
// on a job board: not LinkedIn's PDF, another file or a formatted CV.
func isSent(source string) bool { return source == "original" || source == "jobstreet" }

// becomesMain says whether a file of this source, coming to a candidate's
// profile, becomes their main CV by itself. leaving are the CVs that go for
// it: ask before they do (the Bin takes the mark off), under the lock of the
// candidate's CVs (LockCandidateCVs). imported (nil: not) knows of one that
// went already.
func becomesMain(ctx context.Context, tx pgx.Tx, candidateID, source string, leaving []string, imported *Imported) (bool, error) {
	if !IsCV(source) || source == "formatted" {
		return false, nil
	}
	if imported != nil && imported.main {
		return true, nil
	}
	return store.New(tx).BecomesMainCV(ctx, store.BecomesMainCVParams{
		CandidateID: candidateID, Sent: isSent(source), Leaving: append([]string{}, leaving...),
	})
}

// leftMain settles the main CV once CVs of a candidate are gone (as they
// were): with none now, the only CV of their own left is it by itself (the
// wrong file was uploaded first, say). With several left a person chooses, and
// the newest is shown until then.
func leftMain(ctx context.Context, tx pgx.Tx, gone ...store.Document) error {
	for _, cv := range gone {
		if cv.IsMain || (cv.Source != "formatted" && IsCV(cv.Source)) {
			return settleMain(ctx, tx, cv.CandidateID)
		}
	}
	return nil // nothing of theirs is less
}

func settleMain(ctx context.Context, tx pgx.Tx, candidateID string) error {
	q := store.New(tx)
	if err := q.FormattedGivesWay(ctx, candidateID); err != nil {
		return err
	}
	only, err := q.OnlyCVIsMain(ctx, candidateID)
	for _, cv := range only {
		if err := recordMain(ctx, tx, candidateID, cv.ID, cv.FileName, "the only CV left"); err != nil {
			return err
		}
	}
	return err
}

// recordMain notes in the audit log that a CV here already is the main CV
// now by itself, and why.
func recordMain(ctx context.Context, tx pgx.Tx, candidateID, id, fileName, why string) error {
	return audit.Record(ctx, tx, audit.Entry{Action: "document.tagged", EntityType: "document", EntityID: id,
		Changes: map[string]any{"candidateId": candidateID, "fileName": fileName, "main": true, "why": why}})
}

// restoredMain makes a CV back from the Bin the main CV when it is the only
// one of theirs, or the first they sent.
func restoredMain(ctx context.Context, tx pgx.Tx, row store.Document) error {
	main, err := becomesMain(ctx, tx, row.CandidateID, row.Source, []string{row.ID}, nil)
	if err != nil || !main {
		return err
	}
	q := store.New(tx)
	if err := q.ClearMainDocument(ctx, row.CandidateID); err != nil {
		return err
	}
	if _, err = q.SetMainDocument(ctx, store.SetMainDocumentParams{ID: row.ID, Auto: true}); err != nil {
		return err
	}
	return recordMain(ctx, tx, row.CandidateID, row.ID, row.FileName, "back from the Bin")
}

// mainOf is a candidate's main CV ("" when they have none) and its source.
func mainOf(ctx context.Context, tx pgx.Tx, candidateID string) (id, source string, err error) {
	row, err := store.New(tx).MainCV(ctx, candidateID)
	if database.IsNoRows(err) {
		return "", "", nil
	}
	return row.ID, row.Source, err
}

// mainOfMerged settles which is the main CV once a duplicate (from) is merged
// into the candidate kept (to): the kept one's stays theirs, and the
// duplicate's (comes: the kept one's mark is off then) is it where it would
// be, had it been added to them. Both as they were before are returned, for a
// merge that is undone.
func mainOfMerged(ctx context.Context, tx pgx.Tx, from, to string) (theirs, kept string, comes bool, err error) {
	theirs, source, err := mainOf(ctx, tx, from)
	if err != nil {
		return "", "", false, err
	}
	kept, _, err = mainOf(ctx, tx, to)
	if err != nil || theirs == "" {
		return "", kept, false, err
	}
	q := store.New(tx)
	comes, err = q.BecomesMainCV(ctx, store.BecomesMainCVParams{CandidateID: to, Sent: isSent(source), Leaving: []string{}})
	if err == nil && comes {
		err = q.ClearMainDocument(ctx, to)
	}
	return theirs, kept, comes, err
}
