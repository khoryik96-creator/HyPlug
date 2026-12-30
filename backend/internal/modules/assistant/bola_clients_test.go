package assistant

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func clientWith(id, name string, statuses ...string) ClientRecord {
	c := ClientRecord{ID: id, Name: name}
	for i, s := range statuses {
		c.Jobs = append(c.Jobs, ClientJob{Title: fmt.Sprintf("Job %d", i+1), Status: s, Opened: deskNow.AddDate(0, 0, -i)})
	}
	return c
}

func TestBolaKnowsWhichClientsAQuestionNames(t *testing.T) {
	clients := []ClientRecord{
		clientWith("co_nw", "Northwind Trading Sdn Bhd", "open"),
		clientWith("co_bw", "Bluewater Logistics (M) Sdn Bhd", "filled", "closed"),
		clientWith("co_g1", "Global Fresh Foods", "open"),
		clientWith("co_g2", "Global Steel Bhd", "open"),
		clientWith("co_ab", "Abc Bhd", "open"),
	}
	cases := []struct {
		question string
		want     []string
	}{
		{"What is our fill rate with Northwind?", []string{"co_nw"}},
		{"jobs for northwind trading sdn bhd", []string{"co_nw"}},
		{"How is Bluewater Logistics doing, and Northwind?", []string{"co_bw", "co_nw"}},
		{"Anything from Global?", nil},                 // a common word, and two clients start with it
		{"How about Global Steel?", []string{"co_g2"}}, // the whole name
		{"Which client fills fastest?", nil},           // none named: the overview answers it
		{"Is abc hiring?", []string{"co_ab"}},          // a whole name of 3 letters
		{"Northwinds are strong today", nil},           // more than one of something
		{"tell me about northwinds jobs", []string{"co_nw"}},
		{"bluewaters fill rate", []string{"co_bw"}},
		{"what of the globals", nil}, // a common word
		{"Ask Dana about the Bluewater role", []string{"co_bw"}},
	}
	for _, c := range cases {
		assert.Equal(t, c.want, NamedClients(c.question, clients), c.question)
	}

	var many []ClientRecord
	for i := range 5 {
		many = append(many, clientWith(fmt.Sprintf("co_%d", i), fmt.Sprintf("Client%d Sdn Bhd", i), "open"))
	}
	assert.Len(t, NamedClients("client0 client1 client2 client3 client4", many), clientsNamed, "at most a few written out job by job")
}

func TestBolaClientHistoryGivesFillRateAndStaysShort(t *testing.T) {
	assert.Equal(t, []Section{{Title: ClientsTitle, Text: catchUpNotRead}}, ClientSections(ClientHistory{NotRead: true}, "", "", nil))
	assert.Equal(t, "No jobs yet: nothing done for any client.", ClientSections(ClientHistory{}, "", "", nil)[0].Text)

	since := deskNow.AddDate(-1, 0, 0)
	days := 21
	nw := clientWith("co_nw", "Northwind Trading Sdn Bhd", "filled", "filled", "filled", "closed", "open", "on_hold")
	nw.MedianDaysToFill = &days
	nw.Jobs[0].Added, nw.Jobs[0].Submitted, nw.Jobs[0].Interviewed, nw.Jobs[0].Offered, nw.Jobs[0].Placed = 10, 4, 2, 1, 1
	nw.Jobs[0].DaysToFill = &days
	h := ClientHistory{Since: &since, More: true, Clients: []ClientRecord{clientWith("co_bw", "Bluewater Logistics", "open"), nw}}
	out := ClientSections(h, "Northwind?", "", time.UTC)
	assert.Len(t, out, 2)
	text := deskWords(out)
	assert.Contains(t, text, "Every job of any status since 17 Dec 2025 (older jobs were not read).")
	assert.Contains(t, text, "- Northwind Trading Sdn Bhd: 6 jobs (1 open, 1 on hold, 3 filled, 1 closed (cancelled or lost)); fill rate 75% (3 of 4 jobs that ended were filled); 1 placed; median 21 days to fill",
		"the client with the most jobs first")
	assert.Less(t, indexOf(text, "Northwind Trading Sdn Bhd: 6 jobs"), indexOf(text, "Bluewater Logistics: 1 jobs"))
	assert.Contains(t, text, "Candidates on all of them: 10 added, 4 CVs sent, 2 interviewed, 1 offered, 1 placed (CV sent to interview 50%, interview to offer 50%, offer to placed 100%).")
	assert.Contains(t, text, "- Job 1: filled; opened 17 Dec 2026; 10 added, 4 CVs sent, 2 interviewed, 1 offered, 1 placed; first placement after 21 days")
	assert.Contains(t, text, "- Job 5: open; opened 13 Dec 2026; no candidates")

	assert.NotContains(t, text, "count only the candidates the recruiter may see", "all candidates seen: the agency's own figures")
	h.Partial = true
	text = deskWords(ClientSections(h, "Northwind?", "", time.UTC))
	assert.Contains(t, text, "Clients without a job are not listed. Candidates, placements and days to fill count only the candidates the recruiter may see")
	assert.Contains(t, text, "offer to placed 100%).\nCandidates, placements and days to fill count only", "in the client's own section too")

	h.NoFunnel = true
	text = deskWords(ClientSections(h, "Northwind?", "", time.UTC))
	assert.NotContains(t, text, "added", "no candidate counts without the pipeline")
	assert.NotContains(t, text, "placed;")

	// Many clients and many jobs: a short read all the same.
	var lots []ClientRecord
	for i := range clientsListed + 5 {
		lots = append(lots, clientWith(fmt.Sprintf("co_%02d", i), fmt.Sprintf("Client%02d", i), "open"))
	}
	big := clientWith("co_big", "Bluewater Logistics", make([]string, clientJobsShown+3)...)
	for i := range big.Jobs {
		big.Jobs[i].Status = "filled"
	}
	lots = append(lots, big)
	text = deskWords(ClientSections(ClientHistory{Clients: lots}, "Bluewater", "", time.UTC))
	assert.Contains(t, text, "(and 6 more clients with fewer jobs, not listed)")
	assert.Contains(t, text, "(and 3 older jobs, not listed)")
	assert.NotContains(t, text, "Job 41:")
}

func TestBolaClientHistoryLeavesAmountsOutOfJobTitles(t *testing.T) {
	c := ClientRecord{ID: "co_1", Name: "Northwind", Jobs: []ClientJob{
		{Title: "Sales Manager RM8,000 + commission", Status: "open", Opened: deskNow},
		{Title: "Accountant 8000 MYR", Status: "filled", Opened: deskNow},
		{Title: "Sales Exec basic 4500 + comm", Status: "closed", Opened: deskNow},
		{Title: "HR Manager (8500-9500), 5 years", Status: "closed", Opened: deskNow},
	}}
	text := deskWords(ClientSections(ClientHistory{Clients: []ClientRecord{c}}, "northwind", "", time.UTC))
	for _, amount := range []string{"8,000", "8000", "4500", "8500", "9500"} {
		assert.NotContains(t, text, amount)
	}
	assert.Contains(t, text, "- Sales Manager")
	assert.Contains(t, text, "- Accountant")
	assert.Contains(t, text, "5 years", "counts stay")
}

func indexOf(s, sub string) int { return strings.Index(s, sub) }
