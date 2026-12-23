package matching

// How a title stands to the role a search is for (1.254.7): whether it is
// the role, by any of its names and whatever its job words, and how far its
// level and job function are, by the guard a job's possible candidates use
// (level.go). A search may ask for more than one job. Pure.

import (
	"maps"
	"slices"
)

// Role is a role a search is for.
type Role struct {
	Name  string
	jobs  []roleName // the jobs asked for: two for "accountant or finance manager"
	names []roleName // and their other names, each for one of them
	grade bool       // a grade banks have too: asked for a VP, a bank's is one
}

// roleName is one name for a job, as its title words.
type roleName struct {
	text     string
	job      int      // which of the jobs asked for it is
	about    []string // what it is about, and its own job word: business analyst
	all      []string // every word, for a name that is only job words (executive assistant)
	any      bool     // its job word is any job's (executive, manager): the level tells
	leads    bool     // general management: CEO, managing director
	kind     int      // title_forms.go
	sells    bool
	supports bool // the back office of a selling team
	read     reading
}

// NewRole reads a role, which may name more than one job ("accountant or
// finance manager"), and its other names (OtherNames).
func NewRole(name string, others []string) Role {
	r := Role{Name: name}
	for _, text := range jobsIn(name) {
		for _, p := range findAll(text, levelPhrases) {
			if _, ok := bankGrades[p.words]; ok {
				r.grade = true
			}
		}
		if n := readName(text); len(n.all) > 0 {
			n.job = len(r.jobs)
			r.jobs = append(r.jobs, n)
		}
	}
	r.names = append(r.names, r.jobs...)
	for _, text := range others {
		n := readName(text)
		if len(n.all) == 0 || len(r.jobs) == 0 {
			continue
		}
		n.job = nearest(r.jobs, n)
		r.names = append(r.names, n)
		if len(r.jobs[n.job].read.families) > 0 { // a job function any of its names has is no other one
			maps.Copy(r.jobs[n.job].read.families, n.read.families)
		}
	}
	return r
}

func readName(text string) roleName {
	n := roleName{text: text, all: titleWords(text), read: readTitle(text, "")}
	for _, w := range n.all {
		switch {
		case littleWords[w] || rankWords[w]:
		case anyJob[w]:
			n.any = true
		default:
			n.about = append(n.about, w)
		}
	}
	n.leads = len(n.about) == 0 && n.read.families[famGeneral]
	words := wordSet(n.all)
	n.kind, n.sells = kindOf(words, n.read.level), sells(words)
	if !slices.ContainsFunc(n.all, endsJob) { // a line of work ("HR", "talent acquisition"): any job in it
		n.kind = kindAny
	}
	n.supports = supportsSelling(words, n.kind)
	return n
}

// nearest is the job another name is for, of those asked for.
func nearest(jobs []roleName, n roleName) int {
	at, best := 0, 0.0
	for i, j := range jobs {
		if factor, _ := j.read.guard(n.read); factor > best {
			at, best = i, factor
		}
	}
	return at
}

// titleRead is a title against a name: its words and what the guard reads.
type titleRead struct {
	text  string
	words map[string]bool
	kind  int
	read  reading
}

func readWords(title string) titleRead {
	t := titleRead{text: title, words: wordSet(titleWords(title)), read: readTitle(title, "")}
	t.kind = kindOf(t.words, t.read.level)
	return t
}

func wordSet(words []string) map[string]bool {
	out := make(map[string]bool, len(words))
	for _, w := range words {
		out[w] = true
	}
	return out
}

func (n roleName) is(t titleRead) bool {
	near := n.read.levelled && t.read.levelled && max(n.read.level-t.read.level, t.read.level-n.read.level) <= 1
	kinds := n.kind
	if !n.any && kinds == kindStaff { // a team leader who is an analyst; never a manager of analysts, nor an intern
		kinds |= kindSupervisor
	}
	switch {
	case len(t.words) == 0:
		return false
	case n.leads: // never the chief of one part of it: chief operating officer
		return near && t.read.families[famGeneral] && (t.words["executive"] || !t.words["chief"])
	case len(n.about) == 0:
		return hasAll(t.words, n.all)
	case !hasAll(t.words, n.about), kinds&t.kind == 0, n.anotherJob(t):
		return false
	case !n.any:
		return true
	}
	// "Sales Executive": any job word of its kind at about its level, but no job word of another job's own ("Sales Engineer").
	for w := range t.words {
		if jobNouns[w] && !slices.Contains(n.all, w) {
			return false
		}
	}
	return near
}

// anotherJob: a selling team's back office does not sell, nor the other way
// round, whatever their titles share (sales coordinator, sales executive).
func (n roleName) anotherJob(t titleRead) bool {
	return n.sells && hasAll(t.words, n.about) && supportsSelling(t.words, t.kind) != n.supports
}

// standing is how a title stands to a role.
type standing struct {
	is, exactly bool // it is the role; in its own words
	below       bool // it is, a level below the one asked for
	another     bool // about the same thing, but another job: not the role however near meaning finds it
	job         int  // which job asked for
	factor      float64
	mismatch    string
	own         float64
}

// stands reads a title against each job asked for: it counts for the nearest,
// so asked for accountants or finance managers neither is far from the role.
func (r Role) stands(title, company string) standing {
	t := readWords(title)
	at := readTitle(title, company)
	if r.grade {
		at = t.read
	}
	s := standing{factor: -1}
	for _, n := range r.names {
		if !n.is(t) {
			s.another = s.another || n.anotherJob(t)
			continue
		}
		if exactly := sameWordsAs(n.all, t.words); !s.is || exactly && !s.exactly {
			s.job, s.exactly = n.job, exactly
		}
		s.is = true
	}
	for i, j := range r.jobs {
		factor, differs := j.read.guard(at)
		if factor <= s.factor {
			continue
		}
		s.factor, s.mismatch, s.own = factor, differs, 0
		if !s.is {
			s.job = i
		}
		gap := at.level - j.read.level
		if !j.read.levelled || !at.levelled {
			gap = 0
		}
		if gap == 1 || gap == -1 {
			s.own -= oneLevelAway
		}
		s.below = s.is && gap < 0
		if shareFunction(j.read.families, at.families) {
			s.own += sameFunction
		}
	}
	s.another = s.another && !s.is
	if s.exactly {
		s.own += itsOwnWords
	}
	return s
}

// sameWordsAs says whether a title has a name's words and no others.
func sameWordsAs(name []string, words map[string]bool) bool {
	n := 0
	for w := range words {
		if !littleWords[w] {
			n++
		}
	}
	set := wordSet(name)
	for w := range set {
		if littleWords[w] {
			continue
		}
		if !words[w] {
			return false
		}
		n--
	}
	return n == 0
}
