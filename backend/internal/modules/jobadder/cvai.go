package jobadder

// The paid AI for some of the archive's résumés (1.254.15). Reading the
// archive is free: HyPlug's rules read every résumé, and nothing is sent to
// the company's AI. An owner or admin may give the AI a number of them (its
// gain is chiefly a cleaner work history), the most recently active people
// first, with a fixed budget: that many times what one takes, and a little
// to spare for the last ones. The AI worker takes a résumé's tokens from the
// budget before each paid call (jobadder_cv_ai_take), so it holds across
// workers and retries; past it, and past the month's limit, the rules read.

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const (
	// offerShare: at most one part in this many of what is left is offered.
	offerShare = 4
	// AISpare is what a budget has beyond résumés times what one takes: each
	// reading first takes the most it could use (up to about 14,000 tokens)
	// and gives back what it did not, so the last ones need the room.
	AISpare = 30_000
	// maxAICVs is the most one request gives the AI (as the contract).
	maxAICVs = 100_000
)

// AIBudgetTokens is the budget for cvs résumés of about perCV tokens.
func AIBudgetTokens(cvs int, perCV int64) int64 { return int64(cvs)*perCV + AISpare }

// MostCVs is how many résumés left tokens cover, budget and all.
func MostCVs(left, perCV int64) int {
	if perCV <= 0 || left <= AISpare {
		return 0
	}
	return int(min((left-AISpare)/perCV, maxAICVs))
}

// OfferCVs is how many are offered of people: at most a quarter of what is
// left of the month.
func OfferCVs(left, perCV int64, people int) int {
	return min(MostCVs(left/offerShare, perCV), people)
}

// AIOffer is what reading résumés with the AI would take, and the last budget.
type AIOffer struct {
	Cost           CVReadingCost // Left: after what other budgets still being read may use
	People         int           // still in the archive, with files, not read by the AI
	OfferCVs, Most int
	Budget         *AIBudget
}

// AIBudget is one given, and how far it is.
type AIBudget struct {
	CVs, Read, Waiting int
	Tokens, Used       int64
	StartedAt          time.Time
}

// AIOffer is what an owner or admin sees before choosing the AI.
func (s *Service) AIOffer(ctx context.Context, p authz.Principal) (AIOffer, error) {
	var out AIOffer
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		if out, err = s.aiOffer(ctx, tx, p.TenantID); err != nil {
			return err
		}
		b, err := store.New(tx).LastJobadderCvAIBudget(ctx)
		if database.IsNoRows(err) {
			return nil
		}
		out.Budget = &AIBudget{CVs: int(b.Cvs), Read: int(b.Read), Waiting: int(b.Waiting), Tokens: b.Tokens, Used: b.TokensUsed, StartedAt: b.CreatedAt}
		return err
	})
	return out, err
}

func (s *Service) aiOffer(ctx context.Context, tx pgx.Tx, tenantID string) (AIOffer, error) {
	q := store.New(tx)
	need, err := q.JobadderCvAINeed(ctx, s.cvLimit())
	if err != nil {
		return AIOffer{}, err
	}
	out := AIOffer{People: int(need.People)}
	if out.Cost, err = s.deps.Cost.ReadingCVs(ctx, tx, tenantID, int(need.TextLength)); err != nil || !out.Cost.On {
		return out, err
	}
	promised, err := q.JobadderCvAIPromised(ctx)
	if err != nil {
		return out, err
	}
	out.Cost.Left = max(out.Cost.Left-promised, 0)
	out.Most = MostCVs(out.Cost.Left, out.Cost.PerCV)
	out.OfferCVs = OfferCVs(out.Cost.Left, out.Cost.PerCV, out.People)
	return out, nil
}

// giveBudget makes the budget for cvs résumés, refused when what is left of
// the month does not cover it. A dry run only asks: no budget is made.
func (s *Service) giveBudget(ctx context.Context, tx pgx.Tx, p authz.Principal, cvs int, dryRun bool) (id string, cost CVReadingCost, err error) {
	offer, err := s.aiOffer(ctx, tx, p.TenantID) // holds the company's allowance until this ends: two at once cannot promise the same
	if err != nil {
		return "", cost, err
	}
	cost = offer.Cost
	refuse := func(why string) error {
		return apperr.Validation(apperr.FieldErrors{{Field: "aiCvs", Message: why}})
	}
	if !offer.Cost.On {
		return "", cost, refuse("needs the AI, and none is set up (Settings › AI provider)")
	}
	if cvs > offer.Most {
		if offer.Most == 0 {
			return "", cost, refuse("too little of this month's AI is left; the free rules read them all")
		}
		return "", cost, refuse(fmt.Sprintf("is more than what is left of this month's AI covers: at most %d", offer.Most))
	}
	if dryRun {
		return "", cost, nil
	}
	tokens := AIBudgetTokens(cvs, cost.PerCV)
	id, err = store.New(tx).InsertJobadderCvAIBudget(ctx, store.InsertJobadderCvAIBudgetParams{Cvs: int32(cvs), Tokens: tokens, RequestedBy: requestedBy(p)}) //nolint:gosec // at most maxAICVs
	if err != nil {
		return "", cost, err
	}
	return id, cost, s.audit(ctx, tx, "jobadder.cv_ai_budget", "jobadder_cv_check", p.TenantID, map[string]any{"cvs": cvs, "tokens": tokens})
}

// readWithAI queues reading opts.AICVs résumés with the AI too, those most
// recently active in JobAdder first (also those the rules alone read
// before), and returns whose, with the counts so far. DryRun: only who it
// would be.
func (s *Service) readWithAI(ctx context.Context, p authz.Principal, opts ReadOptions) (chosen map[string]bool, c ReadCounts, err error) {
	want := min(opts.AICVs, maxAICVs)
	if opts.Limit > 0 {
		want = min(want, opts.Limit)
	}
	var budget string
	var cost CVReadingCost
	var ids []string
	chosen = map[string]bool{}
	defer func() {
		n := len(chosen)
		c = ReadCounts{Queued: n, WithAI: n, AITokens: int64(n) * cost.PerCV, AIMost: AIBudgetTokens(n, cost.PerCV), AILeft: cost.Left}
	}()
	if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		if budget, cost, err = s.giveBudget(ctx, tx, p, want, opts.DryRun); err != nil {
			return err
		}
		ids, err = store.New(tx).JobadderPeopleForAI(ctx, s.cvLimit())
		return err
	}); err != nil {
		return chosen, c, err
	}
	for start := 0; start < len(ids) && len(chosen) < want; start += readBatch {
		if err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
			q := store.New(tx)
			rows, err := q.JobadderPeopleToReadOf(ctx, ids[start:min(start+readBatch, len(ids))])
			if err != nil {
				return err
			}
			same := make([]store.JobadderPeopleToReadRow, len(rows))
			for i, r := range rows {
				same[i] = store.JobadderPeopleToReadRow(r)
			}
			people, err := groupToRead(ctx, tx, same, time.Now())
			if err != nil {
				return err
			}
			var queued []string
			for _, person := range people {
				if len(chosen) == want {
					break
				}
				// Counted (none, too large) with everyone else's, after.
				f, ok := s.resumeOf(person, &ReadCounts{}, true)
				if !ok {
					continue
				}
				if !opts.DryRun {
					if err := s.queueRead(ctx, tx, q, p, person.id, f, &budget); err != nil {
						return err
					}
				}
				chosen[person.id] = true
				queued = append(queued, person.id)
			}
			if len(queued) == 0 || opts.DryRun {
				return nil
			}
			return s.audit(ctx, tx, "jobadder.cvs_queued", "jobadder_cv_check", p.TenantID, map[string]any{"people": queued, "withAi": true})
		}); err != nil {
			return chosen, c, err
		}
	}
	if opts.DryRun || len(chosen) == want {
		return chosen, c, nil
	}
	// Fewer to read than were asked for: the rest of the budget is not theirs to use.
	return chosen, c, database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if len(chosen) == 0 {
			return q.DeleteJobadderCvAIBudget(ctx, budget)
		}
		return q.SetJobadderCvAIBudget(ctx, store.SetJobadderCvAIBudgetParams{ID: budget, Cvs: int32(len(chosen)), Tokens: AIBudgetTokens(len(chosen), cost.PerCV)}) //nolint:gosec // at most maxAICVs
	})
}

// requestedBy is who asked for a reading (nil: the system).
func requestedBy(p authz.Principal) *string {
	if p.UserID == "" || p.UserID == authz.SystemUserID {
		return nil
	}
	return &p.UserID
}

// GetJobadderCvAi handles GET /v1/jobadder/cv-check/ai.
func (h *HTTP) GetJobadderCvAi(ctx context.Context, _ api.GetJobadderCvAiRequestObject) (api.GetJobadderCvAiResponseObject, error) {
	o, err := h.svc.AIOffer(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.GetJobadderCvAi200JSONResponse{On: o.Cost.On, People: o.People, TokensPerCv: int(o.Cost.PerCV), Measured: api.JobadderCvAiMeasuredText,
		LeftTokens: o.Cost.Left, OfferCvs: o.OfferCVs, MaxCvs: o.Most, SpareTokens: AISpare, PricePerCv: orNull(o.Cost.Price),
		Currency: o.Cost.Currency, Budget: orNull[api.JobadderCvAiBudget](nil)}
	if o.Cost.ByCompany {
		out.Measured = api.JobadderCvAiMeasuredCompany
	}
	if b := o.Budget; b != nil {
		out.Budget = orNull(&api.JobadderCvAiBudget{Cvs: b.CVs, Tokens: b.Tokens, UsedTokens: b.Used, Read: b.Read, Waiting: b.Waiting, StartedAt: b.StartedAt})
	}
	return out, nil
}
