package assistant

// Bola's client history (1.216.0): what the agency did for each client, so
// the recruiter can ask "what jobs did we work on for Northwind?" or "what
// is our fill rate with Bluewater?". Every client with a job, in a line each
// (jobs by status, fill rate, placements, median days to fill); the clients
// the question names, job by job with how far their candidates got. Counts
// and days only: no candidates, fees or salaries.

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// ClientHistory is what the agency did for its clients, as the user may see it.
type ClientHistory struct {
	Clients  []ClientRecord
	Since    *time.Time // the oldest job read (nil: no jobs)
	More     bool       // older jobs were not read
	NoFunnel bool       // the user may not see the pipeline: no candidate counts
	Partial  bool       // the user sees only some candidates: the counts are theirs, not the agency's
	NotRead  bool       // the user may not see jobs: nothing is known
}

// ClientRecord is one client and the jobs the agency had from them.
type ClientRecord struct {
	ID, Name         string
	Jobs             []ClientJob // newest first
	MedianDaysToFill *int        // from opening to first placement, as reports count it
}

// ClientJob is one of a client's jobs and how far its candidates got.
type ClientJob struct {
	Title, Status                                  string // open, on_hold, filled or closed
	Opened                                         time.Time
	Openings                                       int
	Added, Submitted, Interviewed, Offered, Placed int
	DaysToFill                                     *int // nil: never placed
}

// Limits, so the history stays a short read.
const (
	clientsListed   = 25 // clients in the overview
	clientsNamed    = 3  // clients written out job by job
	clientJobsShown = 40 // jobs of each of them
)

// ClientsTitle is the overview section's title.
const ClientsTitle = "The agency's clients: jobs, fill rate and time to fill"

// clientsPartial says the candidate figures are only the recruiter's share,
// for one who sees only some candidates (their own, or their team's).
const clientsPartial = "Candidates, placements and days to fill count only the candidates the recruiter may see " +
	"(their own or their team's), not the whole agency's: say so when quoting them."

// legalWords are the words a company's legal name adds ("Sdn Bhd"), left out
// when matching what the recruiter typed.
var legalWords = []string{"sdn", "bhd", "berhad", "pte", "ltd", "limited", "inc", "llc", "plc", "corp", "corporation", "co", "m", "pt", "pvt", "gmbh", "the"}

// commonWords are first words too common to name a client on their own.
var commonWords = []string{"global", "international", "asia", "asian", "malaysia", "malaysian", "group", "united", "national",
	"general", "first", "new", "best", "smart", "digital", "tech", "technology", "technologies", "services", "solutions",
	"trading", "holdings", "capital", "bank", "network", "systems", "management", "consulting", "pacific", "southeast", "royal"}

// words is text in small letters and words only.
func words(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
}

// coreName is a company's name without its legal words ("Northwind Trading
// Sdn Bhd" → "northwind trading").
func coreName(name string) []string {
	return slices.DeleteFunc(words(name), func(w string) bool { return slices.Contains(legalWords, w) })
}

// containsWords reports whether have holds want as whole words in a row.
func containsWords(have, want []string) bool {
	if len(want) == 0 {
		return false
	}
	for i := 0; i+len(want) <= len(have); i++ {
		if slices.Equal(have[i:i+len(want)], want) {
			return true
		}
	}
	return false
}

// NamedClients are the clients a question names (their ids, most jobs
// first, at most clientsNamed): by their whole name without the legal words
// ("Northwind Trading"), or by its first word when no other client starts
// with it and it is not a common one ("Northwind").
func NamedClients(question string, clients []ClientRecord) []string {
	first := map[string]int{}
	names := make([]string, 0, len(clients))
	for _, c := range clients {
		if core := coreName(c.Name); len(core) > 0 {
			first[core[0]]++
			names = append(names, strings.Join(core, " "))
		}
	}
	q := words(withTheirS(question, names)) // "northwinds jobs" too (1.300.0)
	var out []string
	for _, c := range byJobs(clients) {
		core := coreName(c.Name)
		if len(core) == 0 {
			continue
		}
		one := core[0]
		byFirst := len([]rune(one)) >= 4 && first[one] == 1 && !slices.Contains(commonWords, one) && containsWords(q, core[:1])
		if (containsWords(q, core) || byFirst) && len(out) < clientsNamed {
			out = append(out, c.ID)
		}
	}
	return out
}

// byJobs is the clients with the most jobs first (then by name).
func byJobs(clients []ClientRecord) []ClientRecord {
	out := slices.Clone(clients)
	slices.SortStableFunc(out, func(x, y ClientRecord) int {
		if c := cmp.Compare(len(y.Jobs), len(x.Jobs)); c != 0 {
			return c
		}
		return cmp.Compare(strings.ToLower(x.Name), strings.ToLower(y.Name))
	})
	return out
}

// clientTotals are a client's jobs counted.
type clientTotals struct {
	byStatus                                       map[string]int
	Added, Submitted, Interviewed, Offered, Placed int
}

func totalsOf(c ClientRecord) clientTotals {
	t := clientTotals{byStatus: map[string]int{}}
	for _, j := range c.Jobs {
		t.byStatus[j.Status]++
		t.Added += j.Added
		t.Submitted += j.Submitted
		t.Interviewed += j.Interviewed
		t.Offered += j.Offered
		t.Placed += j.Placed
	}
	return t
}

// fillRate is "fill rate 75% (6 of 8 jobs that ended were filled)".
func (t clientTotals) fillRate() string {
	ended := t.byStatus["filled"] + t.byStatus["closed"]
	if ended == 0 {
		return "no job has ended yet"
	}
	return fmt.Sprintf("fill rate %d%% (%d of %d jobs that ended were filled)", percent(t.byStatus["filled"], ended), t.byStatus["filled"], ended)
}

// statuses is "3 open, 1 on hold, 6 filled, 2 closed".
func (t clientTotals) statuses() string {
	var parts []string
	for _, s := range []string{"open", "on_hold", "filled", "closed"} {
		if n := t.byStatus[s]; n > 0 {
			parts = append(parts, fmt.Sprintf("%d %s", n, statusWords[s]))
		}
	}
	return strings.Join(parts, ", ")
}

var statusWords = map[string]string{"open": "open", "on_hold": "on hold", "filled": "filled", "closed": "closed (cancelled or lost)"}

func percent(n, of int) int { return (n*100 + of/2) / of }

// funnel is "40 candidates added, 18 CVs sent, …" with the share at each step.
func funnel(added, submitted, interviewed, offered, placed int) string {
	s := fmt.Sprintf("%d added, %d CVs sent, %d interviewed, %d offered, %d placed", added, submitted, interviewed, offered, placed)
	var steps []string
	step := func(name string, n, of int) {
		if of > 0 {
			steps = append(steps, fmt.Sprintf("%s %d%%", name, percent(n, of)))
		}
	}
	step("CV sent to interview", interviewed, submitted)
	step("interview to offer", offered, interviewed)
	step("offer to placed", placed, offered)
	if len(steps) > 0 {
		s += " (" + strings.Join(steps, ", ") + ")"
	}
	return s
}

// title is a job's title as the AI reads it: no amounts ("Sales RM8k",
// "Accountant 8000 MYR", "basic 4500 + comm"); years and counts stay.
func title(s string) string {
	return clip(redact.WithoutAmounts(redact.WithoutMoney(strings.TrimSpace(s))), 120)
}

// ClientSections is what the AI sees of the client history: the overview,
// then each client the question names, job by job.
func ClientSections(h ClientHistory, question, onScreen string, zone *time.Location) []Section {
	if h.NotRead {
		return []Section{{Title: ClientsTitle, Text: catchUpNotRead}}
	}
	if zone == nil {
		zone = time.UTC
	}
	day := func(t time.Time) string { return t.In(zone).Format("2 Jan 2006") }
	var b strings.Builder
	if len(h.Clients) == 0 {
		return []Section{{Title: ClientsTitle, Text: "No jobs yet: nothing done for any client."}}
	}
	b.WriteString("Every job of any status")
	if h.Since != nil {
		b.WriteString(" since " + day(*h.Since))
	}
	if h.More {
		b.WriteString(" (older jobs were not read)")
	}
	b.WriteString(". Fill rate: of the jobs that ended (filled, or closed: cancelled or lost), the share filled. " +
		"Days to fill: from a job opening to its first placement. Clients without a job are not listed.")
	if h.Partial && !h.NoFunnel {
		b.WriteString(" " + clientsPartial)
	}
	b.WriteString("\n")
	clients := byJobs(h.Clients)
	for _, c := range clients[:min(len(clients), clientsListed)] {
		t := totalsOf(c)
		fmt.Fprintf(&b, "- %s: %d jobs (%s); %s", clip(strings.TrimSpace(c.Name), 120), len(c.Jobs), t.statuses(), t.fillRate())
		if !h.NoFunnel {
			fmt.Fprintf(&b, "; %d placed", t.Placed)
		}
		if c.MedianDaysToFill != nil {
			fmt.Fprintf(&b, "; median %d days to fill", *c.MedianDaysToFill)
		}
		fmt.Fprintf(&b, "; newest job opened %s\n", day(c.Jobs[0].Opened))
	}
	if len(clients) > clientsListed {
		fmt.Fprintf(&b, "(and %d more clients with fewer jobs, not listed)\n", len(clients)-clientsListed)
	}
	out := []Section{{Title: ClientsTitle, Text: strings.TrimSpace(b.String())}}

	named := NamedClients(question, h.Clients)
	if onScreen != "" && !slices.Contains(named, onScreen) { // the client open on screen (1.224.0), first
		if slices.ContainsFunc(h.Clients, func(c ClientRecord) bool { return c.ID == onScreen }) {
			named = append([]string{onScreen}, named...)
		} else {
			none := "None among the jobs read: the agency has had no job from them yet."
			if h.More {
				none = "None among the newest jobs read; older jobs were not read, so there may have been some before."
			}
			out = append(out, Section{Title: "Jobs for the client open on screen", Text: none})
		}
	}
	for _, id := range named {
		i := slices.IndexFunc(h.Clients, func(c ClientRecord) bool { return c.ID == id })
		c := h.Clients[i]
		t := totalsOf(c)
		b.Reset()
		fmt.Fprintf(&b, "%d jobs (%s); %s", len(c.Jobs), t.statuses(), t.fillRate())
		if c.MedianDaysToFill != nil {
			fmt.Fprintf(&b, "; median %d days to fill", *c.MedianDaysToFill)
		}
		b.WriteString(".\n")
		if !h.NoFunnel {
			b.WriteString("Candidates on all of them: " + funnel(t.Added, t.Submitted, t.Interviewed, t.Offered, t.Placed) + ".\n")
			if h.Partial {
				b.WriteString(clientsPartial + "\n")
			}
		}
		for _, j := range c.Jobs[:min(len(c.Jobs), clientJobsShown)] {
			fmt.Fprintf(&b, "- %s", title(j.Title))
			if j.Openings > 1 {
				fmt.Fprintf(&b, " (%d openings)", j.Openings)
			}
			fmt.Fprintf(&b, ": %s; opened %s", statusWords[j.Status], day(j.Opened))
			if !h.NoFunnel {
				if j.Added == 0 {
					b.WriteString("; no candidates")
				} else {
					fmt.Fprintf(&b, "; %d added, %d CVs sent, %d interviewed, %d offered, %d placed", j.Added, j.Submitted, j.Interviewed, j.Offered, j.Placed)
				}
			}
			if j.DaysToFill != nil {
				fmt.Fprintf(&b, "; first placement after %d days", *j.DaysToFill)
			}
			b.WriteString("\n")
		}
		if len(c.Jobs) > clientJobsShown {
			fmt.Fprintf(&b, "(and %d older jobs, not listed)\n", len(c.Jobs)-clientJobsShown)
		}
		out = append(out, Section{Title: "Jobs for " + clip(strings.TrimSpace(c.Name), 120) + ", newest first", Text: strings.TrimSpace(b.String())})
	}
	return out
}
