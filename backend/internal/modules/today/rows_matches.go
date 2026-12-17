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
		names := make([]string, 0, matchNames)
		people := make([]string, len(m.People))
		for i, p := range m.People {
			people[i] = p.ID
			if i < matchNames {
				names = append(names, p.Name)
			}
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
			Kind: KindPossibleMatch, Category: CatCandidates, Label: "Possible match",
			Title: []Text{strong(plural(len(m.People), "possible candidate")), plain(" for " + jobAt(j.Title, j.Company))},
			Why:   why, At: m.At, Action: Action{Kind: "open", Label: "See them", Href: jobHref(m.JobID)},
			Choices: []string{Done, Later}, Refs: refs, People: people,
		})
	}
	return out
}
