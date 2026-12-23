package candidates

// A search for a role (1.254.8): Bola's "find business analysts", and the
// same search opened on the Candidates page. Everyone it finds is ranked
// for the role, not only the newest: the matching module ranks them by the
// rule a job's possible candidates use (wired by internal/app), those far
// from the role's level or in another job function after everyone else.

import (
	"context"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// RolePool is how many of those a search finds are ranked for its role, the
// newest first when more match.
const RolePool = 20000

// RoleRanker ranks people for a role, best first.
type RoleRanker interface {
	// RoleOf is the role a search is for: the one given, tidied, or the job
	// title its boolean's parts (boolsearch) plainly have; "" for none.
	RoleOf(role string, parts [][]string) string
	Rank(ctx context.Context, tx pgx.Tx, p authz.Principal, role string, parts [][]string, people []RolePerson) ([]RoleFit, api.CandidateRankingMeaning, error)
	// LowerForLevel is what a match by meaning for a role that says a level
	// counts for beside the others (1: in full), and why less.
	LowerForLevel(role, title, company string) (factor float64, why string)
}

// RolePerson is someone a search found, as they are ranked for its role.
type RolePerson struct {
	ID, Title, Company string // now
	Held               []RoleTitle
	UpdatedAt          time.Time
	InProfile          bool
}

// RoleTitle is a title someone held before.
type RoleTitle struct {
	Title   string
	EndYear int // 0: not known
}

// RoleFit is how someone stands to a role.
type RoleFit struct {
	CandidateID string
	Fit         api.CandidateRoleFit
}

// RankRolesWith gives search the matching module's ranking (wired after both exist).
func (m *Module) RankRolesWith(r RoleRanker) { m.service.roles = r }

// roleOf is the role a search is ranked for ("" for none: as it is ordered
// without one). A search by meaning ranks by its own words.
func (s *Service) roleOf(f SearchFilter, parts [][]string) string {
	if s.roles == nil || f.Meaning != nil {
		return ""
	}
	if f.Role != nil {
		return s.roles.RoleOf(*f.Role, parts)
	}
	if f.FindRole {
		return s.roles.RoleOf("", parts)
	}
	return ""
}

// byRole finds everyone a search matches and ranks them for its role: the
// rows of the page asked for, how each stands to it, and where the next
// page starts.
func (s *Service) byRole(ctx context.Context, tx pgx.Tx, p authz.Principal, role string, parts [][]string,
	in store.SearchCandidatesParams, offset, limit int, page *SearchPage,
) ([]store.SearchCandidatesRow, map[string]api.CandidateRoleFit, error) {
	q := store.New(tx)
	in.Cursor, in.RowLimit = nil, RolePool+1
	rows, err := q.SearchCandidates(ctx, in)
	if err != nil {
		return nil, nil, err
	}
	ranking := api.CandidateRanking{Role: role, More: len(rows) > RolePool, Meaning: api.CandidateRankingMeaningReady}
	page.Ranking = &ranking
	rows = rows[:min(len(rows), RolePool)]
	if len(rows) == 0 {
		return rows, nil, nil
	}
	people, err := rolePeople(ctx, q, rows)
	if err != nil {
		return nil, nil, err
	}
	fits, meaning, err := s.roles.Rank(ctx, tx, p, role, parts, people)
	if err != nil {
		return nil, nil, err
	}
	ranking.Meaning = meaning
	for _, f := range fits {
		if f.Fit.Apart {
			ranking.Apart++
		}
	}
	ranking.Fits = len(fits) - ranking.Apart
	offset = min(offset, len(fits))
	shown := fits[offset:min(offset+limit, len(fits))]
	if next := offset + len(shown); next < len(fits) {
		page.NextOffset = &next
	}
	at := make(map[string]store.SearchCandidatesRow, len(rows))
	for _, r := range rows {
		at[r.ID] = r
	}
	out := make([]store.SearchCandidatesRow, len(shown))
	fit := make(map[string]api.CandidateRoleFit, len(shown))
	for i, f := range shown {
		out[i], fit[f.CandidateID] = at[f.CandidateID], f.Fit
	}
	return out, fit, nil
}

// rolePeople is the rows with the titles they held: a profile without a
// title now has its current job's.
func rolePeople(ctx context.Context, q *store.Queries, rows []store.SearchCandidatesRow) ([]RolePerson, error) {
	people := make([]RolePerson, len(rows))
	ids := make([]string, len(rows))
	at := make(map[string]int, len(rows))
	for i, r := range rows {
		ids[i], at[r.ID] = r.ID, i
		people[i] = RolePerson{ID: r.ID, Title: strings.TrimSpace(deref(r.CurrentTitle)), Company: deref(r.CurrentCompany), UpdatedAt: r.UpdatedAt, InProfile: r.ProfileHit}
	}
	held, err := q.TitlesHeld(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, h := range held {
		c := &people[at[h.CandidateID]]
		switch {
		case !h.IsCurrent:
			c.Held = append(c.Held, RoleTitle{Title: h.Title, EndYear: yearOf(deref(h.EndDate))})
		case c.Title == "":
			c.Title, c.Company = strings.TrimSpace(h.Title), deref(h.Company)
		}
	}
	return people, nil
}

// yearOf is the year of a date as work history keeps it ("2019-04"; 0: none).
func yearOf(date string) int {
	year, _, _ := strings.Cut(date, "-")
	n, _ := strconv.Atoi(year)
	return n
}

// lowerForLevel reorders the rows of a search by meaning for a role that
// says a level ("business analyst"), best first, those whose title now is far
// more senior or junior lower, and says why for each of those. A search for
// what someone did, or a role at any level ("recruiter"), stays as it is.
func (s *Service) lowerForLevel(rows []store.SearchCandidatesRow, why map[string]api.MeaningWhy, read *api.MeaningOutcome) map[string]api.CandidateRoleFit {
	if s.roles == nil || read == nil {
		return nil
	}
	u, err := read.Understood.Get()
	if err != nil || u.Describes || u.Role == nil {
		return nil
	}
	score := make(map[string]float64, len(rows))
	fits := map[string]api.CandidateRoleFit{}
	for _, r := range rows {
		factor, differs := s.roles.LowerForLevel(*u.Role, deref(r.CurrentTitle), deref(r.CurrentCompany))
		score[r.ID] = float64(why[r.ID].Score) * factor
		if differs != "" {
			fits[r.ID] = api.CandidateRoleFit{Mismatch: &differs}
		}
	}
	if len(fits) > 0 {
		sort.SliceStable(rows, func(i, j int) bool { return score[rows[i].ID] > score[rows[j].ID] })
	}
	return fits
}
