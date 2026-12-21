package assistant

// Bola finds candidates for a job (1.217.0), its first skill: "find me
// candidates for the Finance Manager job" gets that job's possible
// candidates as its page shows them (by meaning and by the job's words in
// their CVs, the AI check's fit when it was run; not those on the job, marked
// not for it or who withdrew consent), each as "Candidate n": never a name,
// contact detail or amount.

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Found is what Bola found for a job the question asks about.
type Found struct {
	Asked             bool   // the question asks to find candidates
	JobID             string // the job it names ("": none of the open jobs)
	JobTitle, Company string
	NotRead           bool // the user may not read CVs or the pipeline: nothing was looked for
	NeedsText         bool // the job has no description to match on
	MeaningReading    bool // the job is still being read by meaning: found by its words only, for now
	Candidates        []FoundCandidate
	Names             map[string]string // candidate id → name: only to take the names out
}

// FoundCandidate is one of a job's possible candidates, best first.
type FoundCandidate struct {
	ID                             string
	Title                          string   // their current title
	Strength                       string   // by meaning: strong, good or possible ("": by the job's words only)
	MatchedTitle, TitleWhen, Level string   // the title of theirs that matched, when and at what level
	Words                          []string // the job's words found in their CV
	ByWords                        bool     // found by the job's words in their CV
	Fit                            *int     // the AI check's fit out of 100 (nil: not checked)
	Verdict                        string
	Reasons, Gaps                  []string
	TurnedDown                     *time.Time // when this job's client last turned them down
}

// findShown is how many possible candidates Bola writes out.
const findShown = 10

// findWords ask to find candidates outright ("cari": find, in Malay);
// fitWords only together with a job named ("what do you recommend today?" is
// no search).
var (
	findWords = []string{"find", "source", "sourcing", "shortlist", "cari"}
	fitWords  = []string{"match", "matches", "matching", "suggest", "suggestions", "recommend", "fit", "fits", "fitting"}
)

// AsksToFind reports a question asking to find candidates for a job:
// outright (one of findWords, or "candidates for" / "anyone for"), or with
// one of fitWords, which asks only when the question names a job.
func AsksToFind(question string) (asks, outright bool) {
	q := words(question)
	for i, w := range q {
		if slices.Contains(findWords, w) {
			return true, true
		}
		if (w == "candidates" || w == "candidate" || w == "anyone" || w == "someone") && i+1 < len(q) && q[i+1] == "for" {
			return true, true
		}
		if slices.Contains(fitWords, w) {
			asks = true
		}
	}
	return asks, false
}

// OpenJobRef is an open job a question may name.
type OpenJobRef struct{ ID, Title, Company string }

// JobAsked is the open job a question names (its id, "" for none): the one
// whose whole title it holds, the longest title first; of jobs with the same
// title, the one whose client it names too, else the first (the newest).
// With no title held, the only open job of the one client it names, when it
// asks about a job ("which one fits the Northwind job?", 1.241.0); none when
// that client has more.
func JobAsked(question string, jobs []OpenJobRef) string {
	if id := JobTitled(question, jobs); id != "" {
		return id
	}
	return ClientsOnlyJob(question, jobs)
}

// jobWord is a question asking about a job, not only naming a client.
var jobWord = regexp.MustCompile(`(?i)\b(job|role|position|vacancy|opening)s?\b`)

// ClientsOnlyJob is the only open job of the one client a question names,
// when the question asks about a job ("the Northwind job"); "" otherwise.
func ClientsOnlyJob(question string, jobs []OpenJobRef) string {
	if !jobWord.MatchString(question) {
		return ""
	}
	named := NamedClients(question, jobClients(jobs))
	if len(named) != 1 {
		return ""
	}
	var of []string
	for _, j := range jobs {
		if strings.TrimSpace(j.Company) == named[0] {
			of = append(of, j.ID)
		}
	}
	if len(of) != 1 {
		return ""
	}
	return of[0]
}

// jobClients are the clients of the jobs, as the client history reads them.
func jobClients(jobs []OpenJobRef) []ClientRecord {
	var clients []ClientRecord
	for _, j := range jobs {
		if c := strings.TrimSpace(j.Company); c != "" && !slices.ContainsFunc(clients, func(r ClientRecord) bool { return r.ID == c }) {
			clients = append(clients, ClientRecord{ID: c, Name: c})
		}
	}
	return clients
}

// JobTitled is the open job whose whole title a question holds (JobAsked
// without the client's only job): "" for none.
func JobTitled(question string, jobs []OpenJobRef) string {
	q := words(question)
	// The clients it names, as the client history reads them: by the whole
	// name, or by a first word no other client has ("Global" names neither
	// Global Logistics nor Global Trading).
	named := NamedClients(question, jobClients(jobs))
	best, bestLen, bestClient := "", 0, false
	for _, j := range jobs {
		t := words(j.Title)
		if len(t) == 0 || !containsWords(q, t) {
			continue
		}
		client := slices.Contains(named, strings.TrimSpace(j.Company))
		if len(t) > bestLen || (len(t) == bestLen && client && !bestClient) {
			best, bestLen, bestClient = j.ID, len(t), client
		}
	}
	return best
}

// foundIDs are the candidates the found section writes out.
func foundIDs(f *Found) []string {
	if f == nil {
		return nil
	}
	var out []string
	for _, c := range f.Candidates[:min(len(f.Candidates), findShown)] {
		out = append(out, c.ID)
	}
	return out
}

// FoundTitle is the found section's title.
const FoundTitle = "Possible candidates from HyPlug's own database"

// foundSection is what the AI sees of the candidates found (nil: none asked).
func foundSection(f *Found, labels Labels, text catchUpText, day func(time.Time) string) *Section {
	if f == nil || !f.Asked {
		return nil
	}
	var b strings.Builder
	switch {
	case f.NotRead:
		b.WriteString("(not read: the recruiter may not read CVs or the pipeline, so no candidates were looked for)")
	case f.JobID == "":
		// Words such as "suggest", "fit" or "recommend" are asked about the day too: only a request to find candidates gets "which job?".
		// 1.250.0: people asked for by what they are ("data engineers with Snowflake") get a search of HyPlug's candidates.
		b.WriteString("None looked for: the question names none of the open jobs by its title. If it asks for people by what they are " +
			"(a title, skills, tools, a place), offer a search of HyPlug's candidates (a DO search line) instead. Only if it asks to find candidates " +
			"for a job without naming it, ask which job (its title) or suggest opening the job's Possible candidates; otherwise answer it and leave this out.")
	case f.NeedsText:
		fmt.Fprintf(&b, "None looked for: %s has no description to match on. Suggest adding one.", f.job())
	case len(f.Candidates) == 0 && f.MeaningReading:
		fmt.Fprintf(&b, "For %s: none found yet by the job's words in their CVs; HyPlug is still reading the job by meaning, "+
			"so say to ask again in a minute (or open the job's Possible candidates).", f.job())
	case len(f.Candidates) == 0:
		fmt.Fprintf(&b, "For %s: nobody in the database matches it who is not already on it or marked not for it.", f.job())
	default:
		if f.MeaningReading {
			b.WriteString("HyPlug is still reading the job by meaning: these are found by the job's words only, for now; " +
				"asked again in a minute, those found by meaning come too.\n")
		}
		fmt.Fprintf(&b, "For %s, best first: found by meaning (the job's title and needs) and by the job's words in their CVs; "+
			"not those already on it, marked not for it or who withdrew consent. Fit is the AI check's score out of 100, when it was run. "+
			"The recruiter adds them from the job's Possible candidates.\n", f.job())
		for _, c := range f.Candidates[:min(len(f.Candidates), findShown)] {
			b.WriteString("- " + labels.of(c.ID) + ": " + text.row(withDefault(c.Title, "no title"), 120))
			var why []string
			if c.Strength != "" {
				m := c.Strength + " match by meaning"
				if c.MatchedTitle != "" {
					m += " (as " + text.row(c.MatchedTitle, 120)
					if c.TitleWhen != "" {
						m += ", " + c.TitleWhen
					}
					if c.Level != "" {
						m += ", " + c.Level
					}
					m += ")"
				}
				why = append(why, m)
			}
			switch {
			case len(c.Words) > 0:
				why = append(why, "the job's words in their CV: "+text.row(strings.Join(c.Words[:min(len(c.Words), 8)], ", "), 200))
			case c.ByWords:
				why = append(why, "their CV has the job's words")
			}
			if c.Fit != nil {
				fit := fmt.Sprintf("AI check: fit %d", *c.Fit)
				if c.Verdict != "" {
					fit += " (" + c.Verdict + ")"
				}
				why = append(why, fit)
			}
			if len(c.Reasons) > 0 {
				why = append(why, "for: "+text.row(strings.Join(c.Reasons[:min(len(c.Reasons), 3)], "; "), 400))
			}
			if len(c.Gaps) > 0 {
				why = append(why, "gaps: "+text.row(strings.Join(c.Gaps[:min(len(c.Gaps), 3)], "; "), 300))
			}
			if c.TurnedDown != nil {
				why = append(why, "this client turned them down before ("+day(*c.TurnedDown)+")")
			}
			if len(why) > 0 {
				b.WriteString("; " + strings.Join(why, "; "))
			}
			b.WriteString("\n")
		}
		if len(f.Candidates) > findShown {
			fmt.Fprintf(&b, "(and %d more on the job's Possible candidates)\n", len(f.Candidates)-findShown)
		}
	}
	return &Section{Title: FoundTitle, Text: strings.TrimSpace(b.String())}
}

func (f *Found) job() string {
	if c := strings.TrimSpace(f.Company); c != "" {
		return title(f.JobTitle) + " at " + clip(c, 120)
	}
	return title(f.JobTitle)
}

func withDefault(s, none string) string {
	if strings.TrimSpace(s) == "" {
		return none
	}
	return s
}
