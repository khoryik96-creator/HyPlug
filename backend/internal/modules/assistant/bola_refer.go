package assistant

// Who a chat question points at (Bola remembers, 1.240.0): "her", "them",
// "both", "which one", "the one I dropped", "this job", resolved against what
// the chat is about (Focus) and the page open now, in a fixed order. Names
// and labels are not handled here: the Reader reads them first. Pure.

import (
	"regexp"
	"slices"
)

var (
	droppedRef       = regexp.MustCompile(`(?i)\bthe (one|candidate|person|cv|resume|job|role|company|client|contact)s? (i|we) (just )?dropped\b|\bthe dropped (one|candidate|cv|job)\b|\bwhat i (just )?dropped\b`)
	pluralRef        = regexp.MustCompile(`(?i)\b(them|both|the (two|three)|each of them|which one|which of (them|the two|the three)|either( of them)?|compare|these (two|three|candidates)|those (two|three|candidates)|mereka|kedua-dua|yang mana)\b`)
	bothRef          = regexp.MustCompile(`(?i)\b(both|the two|either)\b`)
	pronounRef       = regexp.MustCompile(`(?i)\b(he|she|him|her|his|hers|dia|beliau)\b`)
	thisCandidateRef = regexp.MustCompile(`(?i)\b(this|that) (candidate|person|profile|cv|resume|guy|lady)\b|\bthe one (open )?on my screen\b|\bcalon ini\b`)
	themRef          = regexp.MustCompile(`(?i)\bthem\b`)
	screenAsked      = regexp.MustCompile(`(?i)\b(this|that|the) (job|role|position|vacancy|opening|client|company|contact)\b|\bfind more\b|\bmore candidates\b`)
)

// ScreenAsked reports a question about a job, client or contact it does not
// name ("this job", "find more candidates"); never for "it", "they" or "there".
func ScreenAsked(question string) bool { return screenAsked.MatchString(question) }

// Why a remembered candidate is meant.
const (
	whyScreen  = "screen"  // open on the recruiter's screen
	whyChat    = "chat"    // the candidate this chat is about
	whyDropped = "dropped" // the one dropped on Bola
)

// Refer is who a chat question points at.
type Refer struct {
	IDs           []string // remembered candidates to read (after labels and names), the one meant first
	Weak          bool     // IDs only when nobody is named ("notice period?")
	OnPage        bool     // read the candidate open on screen too
	Primary       string   // who "him" or "her" most likely means
	PrimaryWhy    string
	Secondary     string // the other one read, who it may mean
	SecondaryWhy  string
	Plural        []string // who "them", "both" or "which one" means
	Document      string   // a CV to read for DocumentOf in place of their newest
	DocumentOf    string
	Screen        *Screen // the job, company or contact to read when none is open
	droppedRecord bool
}

// mean adds a candidate the question means: the first is the one meant, the
// second the other one read.
func (r *Refer) mean(id, why string, onPage bool) {
	if id == "" || id == r.Primary || id == r.Secondary {
		return
	}
	if onPage {
		r.OnPage = true
	} else if !slices.Contains(r.IDs, id) {
		r.IDs = append(r.IDs, id)
	}
	switch {
	case r.Primary == "":
		r.Primary, r.PrimaryWhy = id, why
	case r.Secondary == "":
		r.Secondary, r.SecondaryWhy = id, why
	}
}

// Resolve is who the question points at: a drop is its own subject; "the
// one I dropped" is the last drop (30 days); "them" the chat's candidates;
// "this candidate" the page; "her" the chat's candidate or the page's, by
// which came last; "this job" the job read last when none is open. With a
// page from Owl, only "the one I dropped" (a candidate or a CV).
func Resolve(question string, prev Focus, fresh bool, q Question, page bool) Refer {
	var r Refer
	if q.Dropped { // rule 0
		if q.OnPage != "" {
			r.mean(q.OnPage, whyDropped, true)
			if q.Document != "" {
				r.Document, r.DocumentOf = q.Document, q.OnPage
			}
		}
		return r
	}
	if droppedRef.MatchString(question) && prev.Dropped != nil { // rule 2: no freshness limit
		x := prev.Dropped
		switch x.Kind {
		case "candidate":
			r.mean(x.ID, whyDropped, x.ID == q.OnPage && !page)
		case "document":
			r.mean(x.Of, whyDropped, x.Of == q.OnPage && !page)
			r.Document, r.DocumentOf = x.ID, x.Of
		default:
			if !page && q.Screen == nil {
				r.Screen = &Screen{Type: x.Kind, ID: x.ID}
			}
		}
		r.droppedRecord = true
	}
	if page { // rule 7: "her" with a page is the page's person
		return r
	}
	rest := droppedRef.ReplaceAllString(question, " ")
	var top, by string
	if fresh && len(prev.Candidates) > 0 {
		top, by = prev.Candidates[0], whyChat
		if prev.By == focusDrop {
			by = whyDropped
		}
	}
	plural := pluralRef.MatchString(rest)
	if plural && thisCandidateRef.MatchString(rest) { // "this candidate … match them": a singular "them"
		plural = pluralRef.MatchString(themRef.ReplaceAllString(rest, " "))
	}
	switch {
	case plural && fresh && len(prev.Candidates) > 0: // rule 3
		n := focusPeople
		if bothRef.MatchString(rest) {
			n = 2
		}
		for _, id := range prev.Candidates[:min(len(prev.Candidates), n)] {
			r.Plural = append(r.Plural, id)
			if !slices.Contains(r.IDs, id) && id != q.OnPage {
				r.IDs = append(r.IDs, id)
			}
		}
		if q.OnPage != "" && (slices.Contains(r.Plural, q.OnPage) || len(r.Plural) < focusPeople) {
			r.OnPage = true
			if !slices.Contains(r.Plural, q.OnPage) {
				r.Plural = append(r.Plural, q.OnPage)
			}
		}
	case thisCandidateRef.MatchString(rest): // rule 4
		if q.OnPage != "" {
			r.mean(q.OnPage, whyScreen, true)
		} else {
			r.mean(top, by, false)
		}
	case pronounRef.MatchString(rest), !r.droppedRecord && OnPageAsked(rest): // rule 5
		r.Weak = !pronounRef.MatchString(rest)
		r.singular(top, by, prev, q)
	}
	if fresh && r.Document == "" && prev.Document != "" && (slices.Contains(r.IDs, prev.DocumentOf) || r.OnPage && q.OnPage == prev.DocumentOf) {
		r.Document, r.DocumentOf = prev.Document, prev.DocumentOf // her CV: the one dropped
	}
	if r.Screen == nil && q.Screen == nil && fresh && prev.Screen != nil && ScreenAsked(rest) { // rule 6
		r.Screen = &Screen{Type: prev.Screen.Kind, ID: prev.Screen.ID}
	}
	return r
}

// singular is who "him" or "her" means (rule 5): the page's candidate when
// nothing fresh is remembered, or they are the same; the chat's when no
// candidate page is open (none with a contact open: they mean the contact);
// both when they differ, the one meant being whoever
// came last (the chat's, while the recruiter has not moved since).
func (r *Refer) singular(top, by string, prev Focus, q Question) {
	switch p := q.OnPage; {
	case top == "" || p == top:
		r.mean(p, whyScreen, true)
	case p == "" && q.Screen != nil && q.Screen.Type == ScreenContact:
		// a contact open: "her" is that contact, not the chat's candidate
	case p == "":
		r.mean(top, by, false)
	case prev.By == focusDrop || prev.Page == p:
		r.mean(top, by, false)
		r.mean(p, whyScreen, true)
	default:
		r.mean(p, whyScreen, true)
		r.mean(top, by, false)
	}
}

// withRefs says on what was read who the question means, only for those
// actually read: a remembered candidate removed, hidden or no longer
// readable is never mentioned.
func withRefs(r *Read, ref Refer) {
	if ref.Weak && r.Named { // "tell me about Arif Rahman" on Dana's page: about Arif, who is named
		return
	}
	read := func(id string) bool { return id != "" && slices.Contains(readIDs(r), id) }
	if read(ref.Primary) {
		r.Meant, r.MeantWhy = ref.Primary, ref.PrimaryWhy
	}
	if read(ref.Secondary) && r.Meant != "" {
		r.Also, r.AlsoWhy = ref.Secondary, ref.SecondaryWhy
	}
	for _, id := range ref.Plural {
		if read(id) {
			r.Plural = append(r.Plural, id)
		}
	}
	if len(r.Plural) == 1 && r.Meant == "" { // "them" with only one read: they are who it means
		r.Meant, r.MeantWhy = r.Plural[0], whyChat
		if r.Meant == r.OnPage {
			r.MeantWhy = whyScreen
		}
	}
	if len(r.Plural) < 2 {
		r.Plural = nil
	}
}
