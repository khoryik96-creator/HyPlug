package matching

// A newly opened job, or one whose description changed, has its top
// possible candidates checked by the AI by itself (1.252.0): the same as
// the scope check, 20 of them in one answer, during the hourly check as the
// job's owner (who it finds is who they may see), once per version of the
// job's text, as soon as there is room (on, under the day's cap and the
// month's AI limit). A job open before 1.252.0, or written by an import
// (1.254.15: thousands made live at once), is noted, not checked, until its
// text changes.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// openBefore is what the migration noted for each job open before 1.252.0.
const openBefore = "before-1.249.0"

// AutoJobDue says whether a job's top possible candidates are due the AI's
// check: noted is the text version last checked for it ("" for none: a job
// opened since, checked once there is room). note is true when the version
// is to be noted without a check (a job open before the automatic check
// existed, until its text changes).
func AutoJobDue(noted, current string) (check, note bool) {
	switch noted {
	case current:
		return false, false
	case openBefore:
		return false, true
	default:
		return true, false
	}
}

// NoteImported notes a job an import just wrote (made, or brought up to
// date) as it reads now, in the caller's transaction: the AI does not check
// its top possible candidates by itself, until a person changes its text.
// They are found by meaning all the same (free), and a person can ask for
// the AI scope check there.
func (m *Module) NoteImported(ctx context.Context, tx pgx.Tx, jobID string) error {
	// As the system: only its permissions are read here, the company is the transaction's.
	j, err := m.service.deps.Jobs.ForMatching(ctx, tx, authz.System(""), jobID)
	if err != nil {
		return err
	}
	return store.New(tx).SetAutoJobHash(ctx, store.SetAutoJobHashParams{JobID: jobID, JobHash: JobVersion(j)})
}

func (s *Service) autoCheckJob(ctx context.Context, tx pgx.Tx, d dueJob) error {
	if !d.open {
		return nil
	}
	q := store.New(tx)
	j, err := s.deps.Jobs.ForMatching(ctx, tx, d.as, d.id)
	if err != nil {
		return err
	}
	text, ok := JobText(j)
	if !ok {
		return nil
	}
	hash := JobVersion(j)
	noted, err := q.AutoJobHash(ctx, d.id)
	if err != nil {
		return err
	}
	last := ""
	if len(noted) > 0 {
		last = noted[0]
	}
	check, note := AutoJobDue(last, hash)
	if note {
		return q.SetAutoJobHash(ctx, store.SetAutoJobHashParams{JobID: d.id, JobHash: hash})
	}
	if !check {
		return nil
	}
	ai, pairs, slots, ok, err := s.autoRoom(ctx, tx, d.as.TenantID)
	if err != nil || !ok || slots < 1 {
		return err // checked at a later hour, when there is room
	}
	exclude, err := s.leftOut(ctx, tx, d.id)
	if err != nil {
		return err
	}
	left := make([]string, 0, len(exclude))
	for id := range exclude {
		left = append(left, id)
	}
	list, err := s.ranked(ctx, tx, d.as, j, left, 2*autoJobCandidates, byLikelyScore)
	if err != nil {
		return err
	}
	rows, err := q.PairChecksForJob(ctx, store.PairChecksForJobParams{JobID: d.id, CandidateIds: list.ids})
	if err != nil {
		return err
	}
	versions := map[string][]PairCheck{}
	for _, r := range rows {
		versions[r.CandidateID] = append(versions[r.CandidateID], PairCheck{JobHash: r.JobHash, CVHash: r.CvHash})
	}
	var batch []scopeCandidate
	cut := false // today's cap left out some it would have checked
	for _, id := range list.ids {
		if len(batch) == autoJobCandidates {
			break
		}
		if len(batch) == pairs {
			cut = true
			break
		}
		c, ok, err := s.scopeCandidate(ctx, tx, d.as, id, list.briefs[id].Title)
		if err != nil {
			if err := skipIfExpected(err); err != nil {
				return err
			}
			continue
		}
		if !ok || c.cv == "" || Checked(versions[id], hash, c.cvHash) {
			continue
		}
		batch = append(batch, c)
	}
	if len(batch) > 0 {
		if err := s.sendScope(ctx, tx, d.as.TenantID, ai, d.id, text, hash, batch, len(list.ids), true); err != nil {
			return err
		}
	}
	// Cut short by the cap: not done; the rest at a later hour (those sent
	// are not sent again: the pairs are noted).
	if !cut {
		if err := q.SetAutoJobHash(ctx, store.SetAutoJobHashParams{JobID: d.id, JobHash: hash}); err != nil {
			return err
		}
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "matching.auto_checked", EntityType: "job_order", EntityID: d.id,
		Changes: map[string]any{"pairs": len(batch), "capReached": cut}})
}
