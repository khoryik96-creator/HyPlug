package jobadder

// A candidate deleted for good (the Bin) takes the archive's record of them
// along: their fields, pay, applications, files, those of their placements
// (an offer letter, a contract) and the notes about no one else go, and
// the row stays emptied, keyed by their JobAdder id, so that running the
// import again leaves them out instead of bringing them back. That is so of
// the people brought in as them, and (1.262.0) of those still in the archive
// who are them, whichever way the candidate had come in: bringing everyone
// in would bring back someone who asked to be removed.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
)

// ForgetCandidate empties the archive's records of a candidate deleted for
// good, in the Bin's transaction, and returns the stored files to remove
// once it commits.
func (m *Module) ForgetCandidate(ctx context.Context, tx pgx.Tx, candidateID string) ([]string, error) {
	var keys []string
	err := asSystem(ctx, tx, func(q *store.Queries) error {
		ids, err := q.JobadderPeopleOfCandidate(ctx, candidateID)
		if err != nil {
			return err
		}
		still, err := m.service.stillArchived(ctx, tx, q, candidateID)
		if err != nil {
			return err
		}
		for _, id := range still {
			if err := m.service.audit(ctx, tx, "jobadder.deleted_for_good", "jobadder_person", id, map[string]any{"candidateId": candidateID}); err != nil {
				return err
			}
		}
		if ids = append(ids, still...); len(ids) == 0 {
			return nil
		}
		if keys, err = q.JobadderFilesToErase(ctx, ids); err != nil {
			return err
		}
		for _, step := range []func(context.Context, []string) error{
			q.DeleteJobadderNotesOnlyAbout, q.UnlinkJobadderNotePeople, q.DeleteJobadderFilesOfPeople,
			q.DeleteJobadderCompensations, q.DeleteJobadderCvFixesOfPeople, q.DeleteJobadderApplicationsOf, q.EraseJobadderPeople,
		} {
			if err := step(ctx, ids); err != nil {
				return err
			}
		}
		ofPlacements, err := m.service.forgetPlacementFiles(ctx, tx, q, ids)
		keys = append(keys, ofPlacements...)
		return err
	})
	return keys, err
}

// stillArchived are the people not brought in who are a candidate, by the
// duplicate check's rules, and no other candidate too (a duplicate deleted,
// the other kept).
func (s *Service) stillArchived(ctx context.Context, tx pgx.Tx, q *store.Queries, candidateID string) ([]string, error) {
	who, err := s.deps.Candidates.WhoIs(ctx, tx, candidateID)
	if err != nil || len(who.Emails)+len(who.Phones) == 0 && who.LinkedinProfile == "" {
		return nil, err
	}
	rows, err := q.JobadderPeopleLike(ctx, store.JobadderPeopleLikeParams{Emails: nonNil(who.Emails), Profile: who.LinkedinProfile, Phones: nonNil(who.Phones)})
	if err != nil {
		return nil, err
	}
	people := make([]keyed, len(rows))
	for i, r := range rows {
		people[i] = keyed{id: r.ID, jobadderID: r.JobadderID, first: r.FirstName, last: r.LastName, email: r.Email, phone: r.Phone,
			mobile: r.Mobile, linkedinKey: r.LinkedinKey}
	}
	if err := s.withCV(ctx, tx, people); err != nil { // the name they would be brought in by
		return nil, err
	}
	var theirs []string
	var looking []Looking
	for i, k := range people {
		l := k.looking()
		if s.deps.Candidates.SameName(l.Name, who.Name) || (rows[i].ByAddress && !s.deps.Candidates.AnotherName(l.Name, who.Name)) {
			theirs, looking = append(theirs, k.id), append(looking, l)
		}
	}
	others, err := s.deps.Candidates.InHyPlug(ctx, tx, looking)
	if err != nil {
		return nil, err
	}
	var ids []string
	for i, id := range theirs {
		if others[i].CandidateID == "" || others[i].Possible {
			ids = append(ids, id)
		}
	}
	return ids, nil
}
