package today

// Who Bola found who could fit one of the user's open or on-hold jobs
// (1.218.0): one row per job, until they are done with it. A later find
// makes the row anew.

import (
	"fmt"
	"strconv"
	"strings"
)

// matchNames is how many of those found a row names.
const matchNames = 3

func matchRows(in Inputs) []Item {
	var out []Item
	for _, m := range in.Matches {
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
			Key:  KindPossibleMatch + ":" + m.JobID + ":" + strconv.FormatInt(m.At.Unix(), 10),
			Kind: KindPossibleMatch, Category: CatCandidates, Label: labels[KindPossibleMatch],
			Title: []Text{strong(plural(len(m.People), "possible candidate")), plain(" for " + jobAt(j.Title, j.Company))},
			Why:   why, At: m.At, Action: Action{Kind: "open", Label: "See them", Href: jobHref(m.JobID)},
			Fact: m.At, Number: len(m.People), Choices: []string{Done, Later}, Refs: refs, People: people,
		})
	}
	return out
}
