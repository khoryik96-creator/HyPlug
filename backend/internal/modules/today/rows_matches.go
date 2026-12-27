package today

// Who Bola found who could fit one of the user's open or on-hold jobs
// (1.218.0), and who HyPlug already had and is worth a call again for one of
// their open jobs (1.278.0): one row per job each, until they are done with
// it. A later find makes the row anew. And who is worth pitching to a
// company that is hiring (1.281.0): one row per lead.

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

// pitchRows: a company that is hiring and the candidate who fits its ad
// best, the others counted. Write pitch opens the lead on the email to it.
func pitchRows(in Inputs) []Item {
	var out []Item
	for _, p := range in.Pitches {
		if len(p.People) == 0 {
			continue
		}
		best := p.People[0]
		why := []string{"For " + p.Title}
		if p.Client {
			why = append(why, "your client")
		}
		if p.PostedDays != nil {
			why = append(why, "posted "+daysAgo(*p.PostedDays))
		}
		if more := len(p.People) - 1; more > 0 {
			why = append(why, fmt.Sprintf("%d more could fit", more))
		}
		out = append(out, Item{
			Key: KindLeadPitch + ":" + p.LeadID, Kind: KindLeadPitch, Category: CatClients, Label: labels[KindLeadPitch],
			Title: []Text{plain("Pitch "), strong(best.Name), plain(" to "), strong(p.CompanyName)},
			Why:   strings.Join(why, " · "), At: p.ToldAt, Fact: p.ToldAt,
			Action:  Action{Kind: "open", Label: "Write pitch", Href: pitchHref(p.LeadID, best.ID)},
			Choices: []string{Done, Later}, Refs: Refs{LeadID: p.LeadID, CandidateID: best.ID, CompanyID: p.CompanyID}, People: []string{best.ID}, Of: p.Of,
		})
	}
	return out
}

// atOnce is how many rows of a kind show at a time: nobody calls for ten
// jobs, or writes to ten companies, at once.
var atOnce = map[string]int{KindCallAgain: CallAgainJobs, KindLeadPitch: PitchLeads}

// fewAtOnce keeps the rows of those kinds to the first few (of rows in
// their order), and those of one company (Of) to the first: the next one
// comes once one is done or put off.
func fewAtOnce(items []Item) []Item {
	shown, of := map[string]int{}, map[string]bool{}
	return slices.DeleteFunc(items, func(it Item) bool {
		most, few := atOnce[it.Kind]
		if few && shown[it.Kind] == most || it.Of != "" && of[it.Of] {
			return true
		}
		shown[it.Kind]++
		of[it.Of] = true
		return false
	})
}
