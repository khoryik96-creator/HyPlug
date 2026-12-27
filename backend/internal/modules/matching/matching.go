// Package matching scores how well a candidate fits a job they are on (an
// application): a score with reasons, each quoting the job and the CV, read
// in the background by the AI provider the deployment chose (through the
// Python AI worker).
//
// What the AI reads is gathered here: the job's text and the CV's text, with
// names, contact details and salary taken out. Its answer is checked
// against what it was sent (platform/quote): a requirement is kept only if it
// quotes the job, and counts as met only with evidence quoting the CV. The
// score is worked out here from what is left, never taken from the AI.
//
// Layout (the same in every module):
//
//	matching.go     the module's public API and what it needs from other modules
//	domain.go       the texts sent, the check and the score (unit tested)
//	service.go      use cases: one transaction each
//	learned*.go     what possible candidates learn from the AI's scores (unit tested)
//	again.go        who is worth a call again for a job (unit tested)
//	key_requirements.go  what the AI listed a job asks for, and every CV beside it (unit tested)
//	jobs.go         the handler for match.scored on the core queue
//	http.go         HTTP handlers: contract types <-> service calls
//	internal/store  generated SQL (db/queries/matching.sql); private to this module
package matching

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Deps is what the module needs from other modules, in the caller's
// transaction. Each returns a NotFound error for a record that does not
// exist (or that the user may not see).
type Deps struct {
	Applications interface {
		ForMatching(ctx context.Context, tx pgx.Tx, id string) (Application, error)
		// OpenOnJob returns the job's applications that are not rejected or withdrawn.
		OpenOnJob(ctx context.Context, tx pgx.Tx, jobID string) ([]Application, error)
		// OpenOfCandidate returns the candidate's applications that are not rejected or withdrawn.
		OpenOfCandidate(ctx context.Context, tx pgx.Tx, candidateID string) ([]Application, error)
		// CandidatesOnJob returns the candidates on a job, at any stage.
		CandidatesOnJob(ctx context.Context, tx pgx.Tx, jobID string) ([]string, error)
	}
	Candidates interface {
		ForMatching(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (Candidate, error)
		// Briefs returns the given candidates the user may see (others are left out).
		Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]CandidateBrief, error)
		// Pool returns the first candidates an advanced search finds, as the user may see them.
		Pool(ctx context.Context, tx pgx.Tx, p authz.Principal, search api.CandidateSearch, limit int) ([]PoolCandidate, error)
	}
	// CVs returns the text of the candidate's newest CV ("" if none), and
	// finds CVs sharing words with a text (possible candidates).
	CVs interface {
		LatestCVText(ctx context.Context, tx pgx.Tx, candidateID string) (string, error)
		SearchCVs(ctx context.Context, tx pgx.Tx, terms []SearchTerm, exclude []string, limit int) ([]CVHit, error)
		// WordRanks says how much of a job's words each of these candidates' CVs has, 0 to 1 (none: left out).
		WordRanks(ctx context.Context, tx pgx.Tx, terms []SearchTerm, candidateIDs []string) (map[string]float64, error)
		// LineShares says how much of these lines each of these candidates' CVs says: of each line, the
		// share of its words the CV has, on average, 0 to 1 (none: left out).
		LineShares(ctx context.Context, tx pgx.Tx, lines, candidateIDs []string) (map[string]float64, error)
		// LinesSaid is that share of each line (from 0; none: left out), anywhere in the CV and together.
		LinesSaid(ctx context.Context, tx pgx.Tx, lines, candidateIDs []string) (map[string]map[int]LineSaid, error)
		// RankCVsByText orders candidates by how many words their CVs share with a text, best first.
		RankCVsByText(ctx context.Context, tx pgx.Tx, text string, candidateIDs []string, limit int) ([]string, error)
	}
	// Consent says whether a candidate withdrew consent (privacy module):
	// their data is then not sent to the AI or suggested. Nil: nobody did.
	Consent interface {
		DoNotContact(ctx context.Context, tx pgx.Tx, candidateID string) (bool, error)
	}
	Jobs interface {
		ForMatching(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (Job, error)
	}
	// Clients says, for a client company's jobs, when its client last
	// turned each of these candidates down (pipeline: client_rejected). Nil: never.
	Clients interface {
		TurnedDown(ctx context.Context, tx pgx.Tx, companyID string, candidateIDs []string) (map[string]ClientRejection, error)
	}
	// Past says, for a job's client, what is known of candidates' work now and of who last dealt with them (candidates,
	// notes, emails and others; missing ones are left out): who is worth a call again (1.278.0). Nil: nobody is.
	Past interface {
		Of(ctx context.Context, tx pgx.Tx, client string, candidateIDs []string) (map[string]Past, error)
	}
	// Users names the team's users (identity). Nil: "Someone".
	Users interface {
		UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	}
	// Meaning finds possible candidates for a job by meaning (search by
	// meaning), the job's words found in CVs counted too. Nil: by words only.
	Meaning interface {
		// ForJob finds at most limit candidates; limit 0: everyone it compares, those judged not to match too (Below).
		ForJob(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, exclude []string, words []CVHit, limit int) (MeaningFound, error)
		// ForJobAmong reads only these candidates for a job (a new profile against the open jobs, 1.252.0).
		ForJobAmong(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, among []string) (MeaningFound, error)
		// Compare compares these candidates with a job, those judged not to match too (what the AI's scores are learned from).
		Compare(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, words []CVHit, among []string) (MeaningFound, error)
		// Each is how near each of these candidates' CVs comes to each thing of a list by meaning, in its order (reading: the
		// list is being read; nobody yet). With nobody given it only has the list read, for later.
		Each(ctx context.Context, tx pgx.Tx, p authz.Principal, list, among []string) (near map[string][]float64, reading bool, err error)
		// Near is how near each of these candidates' work is to a text, by meaning (reading: the text is being read; nobody yet).
		Near(ctx context.Context, tx pgx.Tx, p authz.Principal, text string, among []string) (near map[string]float64, reading bool, err error)
		// Vectors is how the model reads a job and these candidates, to tell which are alike (whole empty: the job is not read yet).
		Vectors(ctx context.Context, tx pgx.Tx, p authz.Principal, title, text string, among []string) (whole []float32, people map[string][]float32, err error)
		// Along is how far these candidates lie along a direction among the numbers of a model (MeaningFound.Space).
		Along(ctx context.Context, tx pgx.Tx, space string, direction []float32, among []string) (map[string]float64, error)
		// ForRole reads only these candidates for a role a search is for, as typed in a search by meaning (1.254.8).
		ForRole(ctx context.Context, tx pgx.Tx, p authz.Principal, role string, among []string) (MeaningFound, error)
	}
	// Zone is the agency's time zone (HP_TIME_ZONE): the AI's scores are learned from at its night. Nil: UTC.
	Zone *time.Location
	// AI is the AI provider the company uses (aiproviders).
	AI interface {
		Access(ctx context.Context, tx pgx.Tx) (*api.AiAccess, bool, error)
	}
	// Usage is the company's one monthly AI limit, shared by every AI
	// feature, and the ledger each AI run is recorded in (aiusage), in the
	// caller's transaction.
	Usage interface {
		// Remaining is this month's allowance left in tokens, work in
		// progress held (0 or less: used up).
		Remaining(ctx context.Context, tx pgx.Tx, tenantID, feature string) (int64, error)
		// RecordAI records one AI run's tokens (feature, the record it was
		// for, which run of it, who asked).
		RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
	}
}

// Module is the matching module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, deps Deps) *Module {
	svc := &Service{pool: pool, deps: deps, now: time.Now}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// PossibleIn returns a job's possible candidates as its page shows them, in
// the caller's transaction (Bola finds candidates for a job, 1.217.0). Not
// allowed (FORBIDDEN) without candidates:read, documents:read and
// pipeline:read; the job NotFound without jobs:read.
func (m *Module) PossibleIn(ctx context.Context, tx pgx.Tx, p authz.Principal, jobID string) (Possible, error) {
	if err := m.service.mayFind(p); err != nil {
		return Possible{}, err
	}
	return m.service.suggestIn(ctx, tx, p, jobID, byLikelyScore)
}

// DeadJobHandlers say a written search failed when its AI job, or the
// answer, was given up: it is not "writing" until it is deleted a day later.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindTalentWriteSearch: m.service.writingDead, api.JobKindTalentSearchWritten: m.service.writingDead}
}

// JobHandlers returns the handlers for this module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindMatchScored: m.service.scored, api.JobKindTalentRanked: m.service.talentRanked,
		api.JobKindTalentSearchWritten: m.service.searchWritten, api.JobKindMatchAutoProfiles: m.service.autoProfiles}
}
