package today

// Who Bola found who could fit one of the user's open or on-hold jobs
// (1.218.0), and who HyPlug already had and is worth a call again for one of
// their open jobs (1.278.0): one row per job each, until they are done with
// it. A later find makes the row anew.

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
)

// matchNames is how many of those found a row names.
const matchNames = 3

func matchRows(in Inputs) []Item {
	found := foundRows(in, KindPossibleMatch, in.Matches, func(n int) string { return plural(n, "possible candidate") }, jobHref)
	return append(found, foundRows(in, KindCallAgain, in.CallAgain, worthACall, callAgainHref)...)
}

// worthACall is "3 people worth a call again" (0: how many is not known).
func worthACall(n int) string {
	switch n {
	case 0:
		return "People worth a call again"
	case 1:
		return "1 person worth a call again"
	}
	return fmt.Sprintf("%d people worth a call again", n)
}

func foundRows(in Inputs, kind string, matches []JobMatches, said func(n int) string, href func(jobID string) string) []Item {
	var out []Item
	for _, m := range matches {
		j, ok := in.Jobs[m.JobID]
		if !ok || len(m.People) == 0 {
			continue
		}
		// Only those named are the row's People: Bola labels each of them,
		// and a job's week of finds can run to hundreds.
		names := make([]string, 0, matchNames)
		people := make([]string, 0, matchNames)
		for _, p := range m.People[:min(len(m.People), matchNames)] {
			people = append(people, p.ID)
			names = append(names, p.Name)
		}
		why := strings.Join(names, ", ")
		if more := len(m.People) - len(names); more > 0 {
			why += fmt.Sprintf(" and %d more", more)
		}
		refs := Refs{JobID: m.JobID, CompanyID: j.CompanyID}
		if len(m.People) == 1 {
			refs.CandidateID = m.People[0].ID
		}
		out = append(out, Item{
			Key:  kind + ":" + m.JobID + ":" + strconv.FormatInt(m.At.Unix(), 10),
			Kind: kind, Category: CatCandidates, Label: labels[kind],
			Title: []Text{strong(said(len(m.People))), plain(" for " + jobAt(j.Title, j.Company))},
			Why:   why, At: m.At, Action: Action{Kind: "open", Label: "See them", Href: href(m.JobID)},
			Fact: m.At, Number: len(m.People), Choices: []string{Done, Later}, Refs: refs, People: people,
		})
	}
	return out
}

// fewToCall keeps the rows about people worth a call again to CallAgainJobs
// jobs (of rows in their order): nobody calls for ten jobs at once, and the
// next one comes once one is done or put off.
func fewToCall(items []Item) []Item {
	jobs := 0
	return slices.DeleteFunc(items, func(it Item) bool {
		if it.Kind != KindCallAgain {
			return false
		}
		jobs++
		return jobs > CallAgainJobs
	})
}
