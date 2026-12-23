package matching

// Everyone a search found, ranked for the role it names (1.254.3): Bola's
// "find business analysts" and the Candidates page's "For" a role. The rule
// is a job's possible candidates' own: the guard on their title now
// (level.go), how near meaning finds them, and how fresh the profile is.
// First come those whose title now is the role, then those who held it
// before, then those whose CV only says the words; a chief executive who
// mentions business analysts is put apart, after everyone the role fits.
// Pure: the candidates module's search gives the people (internal/app).

import (
	"maps"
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

// RoleMeaning is how near meaning finds someone to the role.
type RoleMeaning struct {
	Score float64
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
	holdsNow, doesItNow, heldBefore = 2.0, 1.5, 1.0
	unread, notNear                 = 0.5, 0.2
	oneLevelAway                    = 0.05 // a level up or down: after those at the level
	inProfile                       = 0.03
	sameFunction                    = 0.15      // their title now names the role's job function
	yearGone, yearGoneMost          = 0.05, 0.4 // a year since they held it
)

// Role is a role a search is for.
type Role struct {
	Name  string
	names []roleName
	read  reading
	grade bool // a grade banks have too: asked for a VP, a bank's is one
}

// roleName is one name for the role, as its title words.
type roleName struct {
	about   []string // what it is about, and its own job word: business analyst
	all     []string // every word, for a name that is only job words (executive assistant)
	any     bool     // its job word is any job's (executive, manager): the level tells
	leads   bool     // general management: CEO, managing director
	level   int
	leveled bool
}

// NewRole reads a role and its other names (OtherNames).
func NewRole(name string, others []string) Role {
	r := Role{Name: name, read: readTitle(name, "")}
	for _, p := range findAll(name, levelPhrases) {
		if _, ok := bankGrades[p.words]; ok {
			r.grade = true
		}
	}
	for _, n := range append([]string{name}, others...) {
		t := roleName{all: titleWords(n)}
		t.level, t.leveled = TitleLevel(n)
		for _, w := range t.all {
			switch {
			case littleWords[w] || rankWords[w]:
			case anyJob[w]:
				t.any = true
			default:
				t.about = append(t.about, w)
			}
		}
		t.leads = len(t.about) == 0 && TitleFamilies(n)[famGeneral]
		if len(t.all) > 0 {
			r.names = append(r.names, t)
		}
	}
	if len(r.read.families) > 0 { // a job function any of its names has is no other one
		for _, n := range others {
			maps.Copy(r.read.families, TitleFamilies(n))
		}
	}
	return r
}

// is says whether a title is the role, by any of its names.
func (r Role) is(title string) bool {
	words := setOf(strings.Join(titleWords(title), " "))
	if len(words) == 0 {
		return false
	}
	level, leveled := TitleLevel(title)
	for _, n := range r.names {
		if n.is(title, words, level, leveled) {
			return true
		}
	}
	return false
}

func (n roleName) is(title string, words map[string]bool, level int, leveled bool) bool {
	near := n.leveled && leveled && max(n.level-level, level-n.level) <= 1
	switch {
	case n.leads: // never the chief of one part of it: chief operating officer
		return near && TitleFamilies(title)[famGeneral] && (words["executive"] || !words["chief"])
	case len(n.about) == 0:
		return hasAll(words, n.all)
	case !hasAll(words, n.about):
		return false
	case !n.any:
		return true
	}
	// "Sales Executive": any job word at about its level, but no other job's own ("Sales Engineer").
	for w := range words {
		if jobNouns[w] {
			return false
		}
	}
	return near
}

func hasAll(words map[string]bool, wanted []string) bool {
	for _, w := range wanted {
		if !words[w] {
			return false
		}
	}
	return true
}

// Place says how each person stands to the role: in the order given.
func (r Role) Place(people []RolePerson, now time.Time) []RolePlace {
	type seen struct {
		read reading
		is   bool
	}
	titles := map[string]seen{} // many share a title
	look := func(title, company string) seen {
		if r.grade {
			company = ""
		}
		key := title + "\x00"
		if aBank.MatchString(company) {
			key += "bank"
		}
		s, ok := titles[key]
		if !ok {
			s = seen{read: readTitle(title, company), is: r.is(title)}
			titles[key] = s
		}
		return s
	}
	out := make([]RolePlace, len(people))
	for i, p := range people {
		pl := RolePlace{ID: p.ID, Held: api.CandidateRoleFitHeldMentioned, guard: 1, fresh: Freshness(p.UpdatedAt, now)}
		if t := strings.TrimSpace(p.Title); t != "" {
			s := look(t, p.Company)
			pl.guard, pl.Mismatch = r.read.guard(s.read)
			if s.is {
				pl.Held, pl.Title, pl.When = api.CandidateRoleFitHeldNow, t, "now"
			}
			if gap := s.read.level - r.read.level; r.read.levelled && s.read.levelled && (gap == 1 || gap == -1) {
				pl.own -= oneLevelAway
			}
			if shareFunction(r.read.families, s.read.families) {
				pl.own += sameFunction
			}
		}
		if pl.Held == api.CandidateRoleFitHeldMentioned {
			pl.heldBefore(p.Held, now, func(t string) bool { return look(t, "").is && !r.read.farFrom(look(t, "").read) })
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

// score is what a place counts for, by meaning once the role is read.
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
		base = holdsNow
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
// yet, or no meaning model). Who is apart never depends on it.
func OrderPlaces(places []RolePlace, near map[string]RoleMeaning) {
	scores := make(map[string]float64, len(places))
	for i, pl := range places {
		if m := near[pl.ID]; m.Now != "" && pl.Held != api.CandidateRoleFitHeldNow {
			places[i].Held, places[i].Title, places[i].When = api.CandidateRoleFitHeldSimilar, m.Now, "now"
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
}

// LowerForLevel is what a match by meaning for a role typed in a search by
// meaning counts for beside the others ("business analyst"; 1.254.3): less
// for someone whose title now is three or more levels from it, and why; 1
// and "" for everyone when the role says no level ("recruiter"). Which job
// function they are in is that search's own to weigh.
func LowerForLevel(role, title, company string) (factor float64, differs string) {
	want := readTitle(role, "")
	want.families = nil
	if factor, differs = want.guard(readTitle(title, company)); !farDown(factor) {
		return 1, ""
	}
	return factor, differs
}
