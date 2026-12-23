package matching

// Everyone a search found, ranked for the role it names (1.254.7): Bola's
// "find business analysts" and the Candidates page's "For" a role. The rule
// is a job's possible candidates' own: the guard on their title now
// (level.go), how near meaning finds them, and how fresh the profile is.
// First come those whose title now is the role, then those who held it
// before, then those whose CV only says the words; a chief executive who
// mentions business analysts is put apart, after everyone the role fits.
// How a title stands to the role is role_title.go's. Pure: the candidates module's search gives the people (internal/app).

import (
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// HeldTitle is a title someone held before, newest first.
type HeldTitle struct {
	Title   string
	EndYear int // 0: not known
}

// RolePerson is someone a search found.
type RolePerson struct {
	ID, Title, Company string // their title and employer now
	Held               []HeldTitle
	UpdatedAt          time.Time
	InProfile          bool // the search's words are in their profile, not only their CV
}

// RoleMeaning is how near meaning finds someone to the role: the nearest of
// the jobs asked for (Job, by its place among them).
type RoleMeaning struct {
	Score float64
	Job   int
	// Now is the title they have now when it is a strong match (the role under another name).
	Now string
}

// RolePlace is someone's place for the role.
type RolePlace struct {
	ID       string
	Held     api.CandidateRoleFitHeld
	Title    string // the title that is the role (held now or past)
	When     string // now, until 2019, earlier
	Apart    bool   // three or more levels away, or another job function: after everyone else
	Mismatch string // how they differ from the role ("" when they do not)

	job                       int  // which of the jobs asked for they are nearest
	another                   bool // their title is another job's about the same thing
	below                     bool // their title is the role a level below
	guard, fresh, closer, own float64
}

// Fit is the place as the search says it.
func (pl RolePlace) Fit() api.CandidateRoleFit {
	f := api.CandidateRoleFit{Held: &pl.Held, Apart: pl.Apart}
	if pl.Title != "" {
		f.Title, f.When = &pl.Title, &pl.When
	}
	if pl.Mismatch != "" {
		f.Mismatch = &pl.Mismatch
	}
	return f
}

// What a place counts for, before the guard and how fresh the profile is:
// whether they hold the role now, are found by meaning to do it now under
// another name, or held it before; then, up to 1, how near meaning finds
// them. Until meaning has read the role, everyone counts as near (unread),
// a past holder less each year since; once it has, someone it did not find
// near counts for notNear.
const (
	holdsNow, doesItNow, heldBefore = 2.7, 1.5, 1.0
	unread, notNear                 = 0.5, 0.2
	oneLevelAway                    = 0.05 // a level up or down: after those at the level
	oneLevelBelow                   = 0.7  // the role, but a level below the one asked for: after those at it or above
	inProfile                       = 0.03
	sameFunction                    = 0.15      // their title now names the role's job function
	itsOwnWords                     = 0.2       // their title now is the role word for word, in English or Malay
	yearGone, yearGoneMost          = 0.05, 0.4 // a year since they held it
)

// Place says how each person stands to the role: in the order given.
func (r Role) Place(people []RolePerson, now time.Time) []RolePlace {
	titles := map[string]standing{} // many share a title
	look := func(title, company string) standing {
		key := title + "\x00"
		if aBank.MatchString(company) {
			key += "bank"
		}
		s, ok := titles[key]
		if !ok {
			s = r.stands(title, company)
			titles[key] = s
		}
		return s
	}
	out := make([]RolePlace, len(people))
	for i, p := range people {
		pl := RolePlace{ID: p.ID, Held: api.CandidateRoleFitHeldMentioned, guard: 1, fresh: Freshness(p.UpdatedAt, now)}
		if t := strings.TrimSpace(p.Title); t != "" {
			s := look(t, p.Company)
			pl.guard, pl.Mismatch, pl.own, pl.job, pl.another, pl.below = s.factor, s.mismatch, s.own, s.job, s.another, s.below
			if s.is {
				pl.Held, pl.Title, pl.When = api.CandidateRoleFitHeldNow, t, "now"
			}
		}
		if pl.Held == api.CandidateRoleFitHeldMentioned {
			pl.heldBefore(p.Held, now, func(t string) bool { s := look(t, ""); return s.is && !farDown(s.factor) })
		}
		if p.InProfile {
			pl.own += inProfile
		}
		pl.Apart = farDown(pl.guard)
		out[i] = pl
	}
	return out
}

// farFrom: a title three or more levels from the role ("Business Analyst
// Manager", once) was not it.
func (job reading) farFrom(cand reading) bool {
	factor, _ := job.guard(cand)
	return farDown(factor)
}

// heldBefore finds the role among the titles they held, newest first.
func (pl *RolePlace) heldBefore(held []HeldTitle, now time.Time, is func(string) bool) {
	for _, h := range held {
		if !is(h.Title) {
			continue
		}
		pl.Held, pl.Title, pl.When = api.CandidateRoleFitHeldPast, h.Title, "earlier"
		gone := yearGoneMost / 2
		if h.EndYear > 0 {
			pl.When = "until " + strconv.Itoa(h.EndYear)
			gone = min(yearGoneMost, max(0, yearGone*float64(now.Year()-h.EndYear)))
		}
		pl.closer = -gone // until meaning reads the role: it counts the years itself
		return
	}
}

// score is what a place counts for, by meaning once the role is read. Someone
// whose title is the role is never less near than one unread.
func (pl RolePlace) score(near map[string]RoleMeaning) float64 {
	base, by := 0.0, unread+pl.closer // by meaning
	if near != nil {
		by = notNear
		if m, ok := near[pl.ID]; ok {
			by = min(1, m.Score)
		}
	}
	switch pl.Held {
	case api.CandidateRoleFitHeldNow:
		base, by = holdsNow, max(by, unread)
		if pl.below {
			base -= oneLevelBelow
		}
	case api.CandidateRoleFitHeldSimilar:
		base = doesItNow
	case api.CandidateRoleFitHeldPast:
		base = heldBefore
	case api.CandidateRoleFitHeldMentioned:
	}
	return (base + (by+pl.own)*pl.fresh) * pl.guard
}

// OrderPlaces puts places in order, best first, everyone the role fits
// before those apart; near is how near meaning finds each (nil: not read
// yet, or no meaning model). Who is apart never depends on it. When more
// than one job was asked for, those doing them now come in turn, the best of
// each first, so none of the jobs is missing from the top.
func OrderPlaces(places []RolePlace, near map[string]RoleMeaning) {
	scores := make(map[string]float64, len(places))
	for i, pl := range places {
		if m := near[pl.ID]; m.Now != "" && !pl.another && pl.Held != api.CandidateRoleFitHeldNow {
			places[i].Held, places[i].Title, places[i].When, places[i].job = api.CandidateRoleFitHeldSimilar, m.Now, "now", m.Job
		}
		scores[pl.ID] = places[i].score(near)
	}
	sort.SliceStable(places, func(i, j int) bool {
		a, b := places[i], places[j]
		if a.Apart != b.Apart {
			return b.Apart
		}
		return scores[a.ID] > scores[b.ID]
	})
	inTurn(places)
}

// inTurn lists those who do one of the jobs now, the first of each job, then
// the second of each, before everyone else.
func inTurn(places []RolePlace) {
	turn := make(map[string]int, len(places))
	seen := map[int]int{}
	for _, pl := range places {
		if pl.Apart || pl.Held != api.CandidateRoleFitHeldNow && pl.Held != api.CandidateRoleFitHeldSimilar {
			turn[pl.ID] = len(places)
			continue
		}
		turn[pl.ID] = seen[pl.job]
		seen[pl.job]++
	}
	if len(seen) < 2 {
		return
	}
	sort.SliceStable(places, func(i, j int) bool {
		a, b := places[i], places[j]
		if a.Apart != b.Apart {
			return b.Apart
		}
		switch now := api.CandidateRoleFitHeldNow; {
		case turn[a.ID] != turn[b.ID]:
			return turn[a.ID] < turn[b.ID]
		case turn[a.ID] == len(places):
			return false
		case (a.Held == now) != (b.Held == now):
			return a.Held == now
		}
		return a.job < b.job
	})
}

// LowerForLevel is what a match by meaning for a role typed in a search by
// meaning counts for beside the others ("business analyst"; 1.254.7): less
// for someone whose title now is three or more levels from it, and why; 1
// and "" for everyone when the role says no level ("recruiter"). Which job
// function they are in is that search's own to weigh.
func LowerForLevel(role, title, company string) (factor float64, differs string) {
	want := NewRole(role, nil)
	if len(want.jobs) == 0 || strings.TrimSpace(title) == "" {
		return 1, ""
	}
	for i := range want.jobs {
		want.jobs[i].read.families = nil
	}
	if s := want.stands(title, company); farDown(s.factor) {
		return s.factor, s.mismatch
	}
	return 1, ""
}
