package matching

// "Rank the next": a finished AI candidate search sends the next candidates
// it finds, leaving out everyone ranked already, to the AI as a new round:
// its own talent_search tied to the search (first_id), so it has its own AI
// job, answer, allowance and usage, as a scope check's batches do.

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// StartTalentRound asks the AI to rank the next candidates a search finds.
func (s *Service) StartTalentRound(ctx context.Context, p authz.Principal, id string, in api.TalentRoundInput) error {
	if err := mayReadCVs(p); err != nil {
		return err
	}
	rank := TalentRankDefault
	if in.Rank != nil {
		rank = *in.Rank
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		ai, err := s.on(ctx, tx)
		if err != nil {
			return err
		}
		q := store.New(tx)
		row, err := q.LockTalentSearch(ctx, id) // two clicks at once wait here
		if database.IsNoRows(err) {
			return apperr.NotFound("talent search")
		}
		if err != nil {
			return err
		}
		first, next, err := s.talentRounds(ctx, tx, row)
		if err != nil {
			return err
		}
		if why := TalentRoundBlock(first, next); why != "" {
			return apperr.New(api.ErrorCodeTALENTNOTREADY, why)
		}
		if err := s.withinAllowance(ctx, tx, p.TenantID, "talent_search"); err != nil {
			return err
		}
		var search api.CandidateSearch
		if err := json.Unmarshal(row.Filters, &search); err != nil {
			return err
		}
		jd := ""
		if row.Jd != nil {
			jd = *row.Jd
		}
		pool, order, err := s.talentPool(ctx, tx, p, jd, search)
		if err != nil {
			return err
		}
		sent, cands, err := s.pickForAI(ctx, tx, p, order, rank, TalentRanked(first, next))
		if err != nil {
			return err
		}
		if len(sent) == 0 {
			return apperr.New(api.ErrorCodeTALENTALLRANKED,
				"Everyone this search finds has been ranked (or withdrew consent). Loosen the search to find more.")
		}
		round, err := q.InsertTalentSearch(ctx, store.InsertTalentSearchParams{
			Status: "queued", Jd: row.Jd, Boolean: row.Boolean, Filters: row.Filters, Strict: row.Strict,
			Considered: int32(len(pool)), Sent: sent, FirstID: &row.ID, //nolint:gosec // at most TalentPool
		})
		if err != nil {
			return err
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindTalentRank, api.TalentRankJob{
			SearchId: round.ID, Requirements: talentAsked(jd, search), Strict: row.Strict, Candidates: cands, Ai: ai,
		}); err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "talent_search.round_started", EntityType: "talent_search", EntityID: row.ID,
			Changes: map[string]any{"round": round.ID, "considered": len(pool), "sent": len(sent)}})
	})
}

// talentRounds is a search and its next rounds, as the rules read them.
func (s *Service) talentRounds(ctx context.Context, tx pgx.Tx, row store.TalentSearch) (TalentRound, []TalentRound, error) {
	first, err := s.talentRound(row)
	if err != nil {
		return TalentRound{}, nil, err
	}
	rows, err := store.New(tx).TalentSearchRounds(ctx, &row.ID)
	if err != nil {
		return TalentRound{}, nil, err
	}
	next := make([]TalentRound, len(rows))
	for i, r := range rows {
		if next[i], err = s.talentRound(r); err != nil {
			return TalentRound{}, nil, err
		}
	}
	return first, next, nil
}

// mayReadCVs: an AI candidate search reads candidates' CVs.
func mayReadCVs(p authz.Principal) error {
	if !p.Can(api.PermissionCandidatesRead) || !p.Can(api.PermissionDocumentsRead) {
		return apperr.New(api.ErrorCodeFORBIDDEN, "An AI candidate search reads candidates' CVs, which you may not see.")
	}
	return nil
}

// talentPool is who the search finds (as the user may see them), in the
// order the AI reads them: the best for the job title the boolean plainly
// has (as Bola's search ranks them, 1.254.8), else the newest; with a job
// description, those whose CVs share most words with it first.
func (s *Service) talentPool(ctx context.Context, tx pgx.Tx, p authz.Principal, jd string, search api.CandidateSearch) (pool, order []PoolCandidate, err error) {
	byRole := true
	search.FindRole = &byRole // on this copy: the search is kept as asked
	pool, err = s.deps.Candidates.Pool(ctx, tx, p, search, TalentPool)
	if err != nil || jd == "" {
		return pool, pool, err
	}
	ids := make([]string, len(pool))
	for i, c := range pool {
		ids[i] = c.ID
	}
	ranked, err := s.deps.CVs.RankCVsByText(ctx, tx, jd, ids, TalentPool)
	if err != nil {
		return nil, nil, err
	}
	return pool, TalentOrder(pool, ranked), nil
}

// pickForAI is the first rank candidates in order, leaving out those in
// skip and those who withdrew consent, as the AI reads them (C1, C2...).
func (s *Service) pickForAI(ctx context.Context, tx pgx.Tx, p authz.Principal, order []PoolCandidate, rank int,
	skip map[string]bool,
) ([]string, []api.TalentCandidate, error) {
	var sent []string
	var cands []api.TalentCandidate
	for _, c := range order {
		if len(sent) == rank {
			break
		}
		if skip[c.ID] {
			continue
		}
		if no, err := s.consentWithdrawn(ctx, tx, c.ID); err != nil {
			return nil, nil, err
		} else if no {
			continue
		}
		cv, err := s.cvText(ctx, tx, p, c.ID)
		if err != nil {
			return nil, nil, err
		}
		cands = append(cands, api.TalentCandidate{Ref: Ref(len(sent)), Profile: clip(c.Profile, 2000), Cv: clip(cv, talentCVText)})
		sent = append(sent, c.ID)
	}
	return sent, cands, nil
}

// talentAsked is what the AI is told the job needs (never a salary).
func talentAsked(jd string, search api.CandidateSearch) string {
	return clip(redact.WithoutSalary(TalentRequirements(jd, search)), 24000)
}
