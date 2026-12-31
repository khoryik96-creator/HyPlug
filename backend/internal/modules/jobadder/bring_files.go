package jobadder

// Bring into HyPlug (bring.go): the archive's notes and résumés of someone,
// from each of their records.

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// bringNotes writes each archive note as the candidate's notes (one, or
// several when its text is longer than a note holds); one about two of their
// records once, also when the other was brought in before.
func (s *Service) bringNotes(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records []*record) error {
	written, err := notesOn(ctx, tx, p.TenantID, candidateID, records)
	if err != nil {
		return err
	}
	for _, r := range records {
		r.wrote = map[string][]string{}
		attached := map[string]int{}
		for _, f := range r.files {
			if f.NoteID != nil {
				attached[*f.NoteID]++
			}
		}
		for _, n := range slices.Backward(r.notes) { // oldest first, as they were written
			ids, there := written[n.ID]
			if !there {
				for part, body := range LiveNotes(Note{Kind: n.Kind, Subject: n.Subject, Body: n.Body, Author: n.Author, At: s.local(n.NotedAt)}, attached[n.ID]) {
					id, err := s.deps.Notes.ImportNote(ctx, tx, p, "candidate", candidateID, body, "jobadder", PartWritten(n.NotedAt, part))
					if err != nil {
						return err
					}
					ids = append(ids, id)
				}
				written[n.ID] = ids
				r.notesAdded++
			}
			if len(ids) > 0 {
				r.wrote[n.ID] = ids
			}
		}
	}
	return nil
}

// notesOn are the records' notes that are on the candidate already, each with
// the notes it is there (none known for one brought in before 1.280.0).
func notesOn(ctx context.Context, tx pgx.Tx, tenantID, candidateID string, records []*record) (map[string][]string, error) {
	on := map[string][]string{}
	var ids []string
	for _, r := range records {
		ids = append(ids, r.noteIDs()...)
	}
	if len(ids) == 0 {
		return on, nil
	}
	return on, database.AsSystem(ctx, tx, tenantID, func() error {
		there, err := store.New(tx).JobadderNotesOnCandidate(ctx, store.JobadderNotesOnCandidateParams{CandidateID: candidateID, NoteIds: ids})
		for _, n := range there {
			on[n.NoteID] = n.LiveNotes
		}
		return err
	})
}

func (r *record) noteIDs() []string {
	ids := make([]string, len(r.notes))
	for i, n := range r.notes {
		ids[i] = n.ID
	}
	return ids
}

// given marks what the records had for their candidate as given: their notes,
// with those each became, and the files offered to the profile with the CV each became. What comes
// later is not marked, and is given by the import that brings it
// (bring_later.go).
func given(ctx context.Context, tx pgx.Tx, tenantID string, records []*record) error {
	return database.AsSystem(ctx, tx, tenantID, func() error {
		q := store.New(tx)
		for _, r := range records {
			if ids := r.noteIDs(); len(ids) > 0 {
				written, err := json.Marshal(r.wrote)
				if err != nil {
					return err
				}
				if err := q.SetJobadderNotesLive(ctx, store.SetJobadderNotesLiveParams{PersonID: r.ID, NoteIds: ids, Written: written}); err != nil {
					return err
				}
			}
			for _, id := range r.offered {
				if err := q.SetJobadderResumePlaced(ctx, store.SetJobadderResumePlacedParams{ID: id,
					DocumentID: opt(r.kept[id].ID), MadeDocument: r.kept[id].Added, ReplacedDocument: opt(r.kept[id].Replaced)}); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// cvsHow is how bringFiles gives someone their résumés.
type cvsHow struct {
	waited bool // CVIn's
	// has are the CVs they have already that JobAdder has too (byAge).
	has []datedCV
	// later: they are in HyPlug already (bring_later.go), and a newer CV may
	// take the place of their oldest on a full profile. A file gone from the file
	// store is then passed over: it would keep the others from them for good.
	// They come by their dates alone, also those of no type in JobAdder: one
	// newer than all of theirs is their newest, whatever came with it.
	later bool
	dry   bool // counts what would come (its files are not in the file store)
}

// datedCV is one of someone's CVs that JobAdder has too, by its date there: the
// last, of one it has more than once (attached again, it was their CV then).
// made: the archive made it; else they had that very file already.
type datedCV struct {
	id   string
	at   *time.Time
	made bool
}

// hadBefore are the CVs of someone a record joins that came with another of
// their records, or that JobAdder has too: none for someone new.
func (s *Service) hadBefore(ctx context.Context, tx pgx.Tx, tenantID string, who Brought) (has []datedCV, err error) {
	if !who.Joined {
		return nil, nil
	}
	err = database.AsSystem(ctx, tx, tenantID, func() error {
		has, err = cvsThere(ctx, store.New(tx), who.CandidateID)
		return err
	})
	return has, err
}

// newest is c's date in JobAdder, its first of all when it has none.
func (c datedCV) newest() time.Time {
	if c.at == nil {
		return time.Time{}
	}
	return *c.at
}

// alsoThere is has with one more time that JobAdder has a CV of theirs.
func alsoThere(has []datedCV, cv datedCV) []datedCV {
	i := slices.IndexFunc(has, func(c datedCV) bool { return c.id == cv.id })
	if i < 0 {
		return append(has, cv)
	}
	has[i].made = has[i].made || cv.made
	if cv.newest().After(has[i].newest()) {
		has[i].at = cv.at
	}
	return has
}

// byAge are the CVs a file dated at is newer than in JobAdder, of those the
// archive made, the oldest first (those of no date before all), and those it is
// older than: any newer there, and all that were added before it in this run.
// One the team uploaded that is older there keeps the place its date here gives
// it: it may have come from the candidate since.
func byAge(has []datedCV, at *time.Time, added []string) (older, newer []string) {
	newer = slices.Clone(added)
	if at == nil {
		return nil, newer
	}
	for _, c := range slices.SortedStableFunc(slices.Values(has), func(a, b datedCV) int { return a.newest().Compare(b.newest()) }) {
		if slices.Contains(added, c.id) {
			continue
		}
		switch c.newest().Compare(*at) {
		case -1:
			if c.made {
				older = append(older, c.id)
			}
		case 1:
			newer = append(newer, c.id)
		}
	}
	return older, newer
}

// byDate puts some files (their places in listed, NewestFirst) in the order of
// their dates in JobAdder, the newest first, those without one last.
func byDate(places []int, listed []ResumeFile) {
	slices.SortStableFunc(places, func(a, b int) int {
		at, bt := FileDate(listed[a].Meta), FileDate(listed[b].Meta)
		switch {
		case at != nil && bt != nil:
			return bt.Compare(*at)
		case at != nil:
			return -1
		case bt != nil:
			return 1
		}
		return 0
	})
}

// ownFile is a file of one of the person's records.
type ownFile struct {
	store.JobadderPersonFilesRow
	of *record
}

// bringFiles keeps the person's résumés as the candidate's CVs, the newest
// first while the profile has room, each in the place its date in JobAdder
// gives it among theirs (1.262.0: before, the first by file name, each the
// newest of all once added); the rest stay on the archive page. The free
// rules read them (1.254.15: bringing people over uses no paid AI); what the
// AI answered about the one read in the archive is given back, and what it
// answers later (it was chosen for them, and still waits) goes to the CV that
// one became (GiveAnswers, when it is in).
func (s *Service) bringFiles(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records []*record, how cvsHow, undo *[]func()) error {
	var own []ownFile
	var listed []ResumeFile
	for _, r := range records {
		r.kept = map[string]CVKept{}
		for _, f := range r.files {
			if f.NoteID != nil {
				continue // a note's: stays with the note, on the archive page
			}
			file := ResumeFile{ID: f.ID}
			if f.Meta != nil {
				file.Meta = json.RawMessage(*f.Meta)
			}
			own, listed = append(own, ownFile{f, r}), append(listed, file)
			r.filesLeft++
		}
	}
	var added []string // the next comes behind each
	order := NewestFirst(listed)
	if how.later {
		byDate(order, listed)
	}
	for _, i := range order {
		f, r := own[i], own[i].of
		if how.dry {
			r.offered = append(r.offered, f.ID)
			r.filesLeft, r.filesAdded = r.filesLeft-1, r.filesAdded+1
			continue
		}
		data, err := s.readFile(f.StorageKey)
		if how.later && errors.Is(err, fs.ErrNotExist) {
			r.filesGone++ // not offered: the next import tries again
			continue
		}
		if err != nil {
			return err
		}
		r.offered = append(r.offered, f.ID)
		dated := FileDate(listed[i].Meta)
		over, under := byAge(how.has, dated, added)
		cv := CVIn{FileName: f.FileName, Data: data, Dated: dated, Waited: how.waited, Over: over, Under: under, Replace: how.later}
		if n := len(added); n > 0 && !how.later {
			cv.Behind = added[n-1]
		}
		if f.ID == r.answered.FileID {
			cv.Known = Answered{TextSHA256: r.answered.TextSha256, Answers: r.answered.AiAnswers}
		}
		kept, u, err := s.deps.Documents.AddCV(ctx, tx, p.TenantID, candidateID, cv)
		if u != nil {
			*undo = append(*undo, u)
		}
		if err != nil {
			return err
		}
		if kept.ID == "" {
			r.resumesLeft++
			continue
		}
		r.filesLeft, r.kept[f.ID] = r.filesLeft-1, kept
		if kept.Added {
			added = append(added, kept.ID)
			r.filesAdded++
		} else { // they had it already (the same file twice, or someone uploaded it): it stays where it is
			how.has = alsoThere(how.has, datedCV{id: kept.ID, at: dated})
		}
		if f.ID == r.answered.FileID {
			if err := database.AsSystem(ctx, tx, p.TenantID, func() error {
				return store.New(tx).SetJobadderCvDocument(ctx, store.SetJobadderCvDocumentParams{PersonID: r.ID, FileID: f.ID, DocumentID: &kept.ID})
			}); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Service) readFile(key string) ([]byte, error) {
	f, err := s.files.Open(key)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return io.ReadAll(io.LimitReader(f, maxFileBytes+1))
}
