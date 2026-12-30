// Package candidates manages candidate profiles and their salary details.
//
// Layout (the same in every module):
//
//	candidates.go     the module's public API: what internal/app and other modules may use
//	domain.go         the rules, as pure functions on plain values (unit tested)
//	service.go        use cases: one transaction each, rules + storage + audit + visibility
//	http.go           HTTP handlers: contract types <-> service calls; no business rules
//	internal/store    generated SQL (db/queries/candidates*.sql); private to this module
//
// Salary details live in their own table. They are only loaded for users with
// candidates.compensation:read, and the database refuses them to anyone else.
package candidates

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/salary"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Module is the candidates module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module. phoneRegion is the country assumed for local phone
// numbers, e.g. "MY".
func New(pool *pgxpool.Pool, phoneRegion string, users Users, settings Settings) *Module {
	svc := &Service{pool: pool, phoneRegion: phoneRegion, users: users, rules: settings, salaryRules: settings, labels: settings, starting: settings}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// Settings is what this module needs from the settings module: the
// company's mandatory fields and lists, its salary calculation rules, and
// the work status new candidates start with.
type Settings interface {
	FieldRules
	SalaryRules
	Labeler
	StartingStatus
}

// StartingStatus is the work status a new candidate starts with when nothing
// gives one (the company's choice; "": none), in the caller's transaction.
type StartingStatus interface {
	NewCandidateAvailability(ctx context.Context, tx pgx.Tx) (string, error)
}

// Labeler gives the words for the company's lists (list -> key -> label),
// in the caller's transaction: exports show a source's words, not its key.
type Labeler interface {
	Labels(ctx context.Context, tx pgx.Tx) (map[string]map[string]string, error)
}

// FormatSalaryBreakdown writes a stored salary breakdown for an email
// ("12k + AWS" -> "RM 12,000 + 13th month fixed/contractual bonus per month").
// The stored wording is not changed.
func FormatSalaryBreakdown(raw, currency, period string) string {
	return salary.FormatBreakdown(raw, currency, period)
}

// CleanSalaryWording tidies salary words for an email ("perf bonus" ->
// "performance bonus") without touching any amount.
func CleanSalaryWording(text string) string { return salary.CleanWording(text) }

// Users is what this module needs from the identity module: owners' names,
// and whether someone is an active user (to own candidates).
type Users interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	ActiveUsers(ctx context.Context, tx pgx.Tx, ids []string) (map[string][]api.Permission, error)
}

// Exists reports whether a candidate exists in tx's tenant. Other modules use
// it to check references (e.g. a document's candidate) inside their own
// transaction.
func (m *Module) Exists(ctx context.Context, tx pgx.Tx, candidateID string) (bool, error) {
	return m.service.Exists(ctx, tx, candidateID)
}

// HoldMerging has every merge of a candidate, and its undo, wait until the
// caller's transaction ends, and says whether they are still there (not in
// the Bin, nor merged into another): what it adds to them stays theirs. As in
// a merge, the industries are held first, for what it changes of theirs.
func (m *Module) HoldMerging(ctx context.Context, tx pgx.Tx, candidateID string) (there bool, err error) {
	if m.service.industries != nil {
		if err := m.service.industries.LockIn(ctx, tx); err != nil {
			return false, err
		}
	}
	if err := lockMerging(ctx, store.New(tx), candidateID); err != nil {
		return false, err
	}
	return m.service.Exists(ctx, tx, candidateID)
}

// Count returns how many candidates the company has, in the caller's
// transaction (the data protection dashboard).
func (m *Module) Count(ctx context.Context, tx pgx.Tx) (int, error) {
	n, err := store.New(tx).CountCandidates(ctx)
	return int(n), err
}

// VisibleIDs returns the ids of at most limit candidates the user may see,
// in the caller's transaction.
func (m *Module) VisibleIDs(ctx context.Context, tx pgx.Tx, limit int) ([]string, error) {
	return store.New(tx).VisibleCandidateIDs(ctx, int32(limit)) //nolint:gosec // a small limit
}

// Brief is what other modules need to show a candidate.
type Brief struct {
	Name         string
	FirstName    string
	Email        *string
	CurrentTitle *string
	Source       *string   // where the candidate came from (jobstreet, linkedin, ...)
	Availability *string   // looking, passive, not_looking or placed; nil when not set
	UpdatedAt    time.Time // the profile's last change (a new CV read into it counts)
}

// Briefs returns name and current title of the given candidates (missing ones
// are left out), for other modules (e.g. a job's pipeline).
func (m *Module) Briefs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Brief, error) {
	return m.service.Briefs(ctx, tx, ids)
}

// Ways are how to reach a candidate, as saved: the first is the main one.
type Ways struct{ Phones, Emails []string }

// Ways returns how to reach the given candidates the caller may see (missing
// ones are left out), in the caller's transaction (1.301.0).
func (m *Module) Ways(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Ways, error) {
	rows, err := store.New(tx).CandidateWays(ctx, ids)
	if err != nil {
		return nil, err
	}
	saved := func(some ...*string) (out []string) {
		for _, s := range some {
			if s != nil && *s != "" {
				out = append(out, *s)
			}
		}
		return out
	}
	out := make(map[string]Ways, len(rows))
	for _, r := range rows {
		out[r.ID] = Ways{Phones: saved(r.Phone, r.AltPhone), Emails: saved(r.Email, r.AltEmail)}
	}
	return out, nil
}

// NamesWithWords returns the whole names of candidates the caller may see
// with a name word among words (lowercase, at least 3 letters), newest first,
// at most max, in the caller's transaction (Bola learns: names taken out of a
// lesson, 1.244.0).
func (m *Module) NamesWithWords(ctx context.Context, tx pgx.Tx, words []string, max int) ([]string, error) {
	if len(words) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).CandidateNamesWithWords(ctx, store.CandidateNamesWithWordsParams{Words: words, MaxRows: int32(max)}) //nolint:gosec // a small limit
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(rows))
	for _, r := range rows {
		out = append(out, strings.TrimSpace(r.FirstName+" "+r.LastName))
	}
	return out, nil
}

// IDsCalled returns candidates whose name holds name as whole words ("Dana"
// of Dana Lim; case and accents ignored): those of near first, then the
// newest, at most max.
func (m *Module) IDsCalled(ctx context.Context, tx pgx.Tx, name string, near []string, max int) ([]string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, nil
	}
	return store.New(tx).CandidateIDsCalled(ctx, store.CandidateIDsCalledParams{Name: name, Near: near, MaxRows: int32(max)}) //nolint:gosec // a small limit
}

// IDsByNames returns candidates whose whole name is one of names (case,
// accents and spaces aside), newest first, at most max, in the caller's
// transaction (Bola reads a candidate a question names, 1.220.0).
func (m *Module) IDsByNames(ctx context.Context, tx pgx.Tx, names []string, max int) ([]string, error) {
	if len(names) == 0 {
		return nil, nil
	}
	return store.New(tx).CandidateIDsByNames(ctx, store.CandidateIDsByNamesParams{Names: names, MaxRows: int32(max)}) //nolint:gosec // a small limit
}

// IDsOfNames returns one candidate for each of names that is someone's whole
// name (case, accents and spaces aside), the newest, in the caller's
// transaction: whom a text names, however many (Bola, 1.306.1).
func (m *Module) IDsOfNames(ctx context.Context, tx pgx.Tx, names []string) ([]string, error) {
	if len(names) == 0 {
		return nil, nil
	}
	return store.New(tx).CandidateIDsOfNames(ctx, names)
}

// IDsByEmails resolves normalized addresses within the caller's scope.
func (m *Module) IDsByEmails(ctx context.Context, tx pgx.Tx, addresses []string) ([]string, error) {
	return store.New(tx).CandidateIDsByEmails(ctx, addresses)
}

// ViewIn returns a candidate as the user may see them (salary only with
// permission), in the caller's transaction: for formatted CVs.
func (m *Module) ViewIn(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (View, error) {
	q := store.New(tx)
	row, err := q.GetCandidate(ctx, id)
	if database.IsNoRows(err) {
		return View{}, apperr.NotFound("candidate")
	}
	if err != nil {
		return View{}, err
	}
	return m.service.loadView(ctx, tx, m.service.users, p, fromRow(row))
}

// AddedAt returns when candidates were added (missing ones are left out),
// in the caller's transaction (Bola's alerts, 1.218.0).
func (m *Module) AddedAt(ctx context.Context, tx pgx.Tx, ids []string) (map[string]time.Time, error) {
	rows, err := store.New(tx).CandidatesAddedAt(ctx, ids)
	out := make(map[string]time.Time, len(rows))
	for _, r := range rows {
		out[r.ID] = r.CreatedAt
	}
	return out, err
}
