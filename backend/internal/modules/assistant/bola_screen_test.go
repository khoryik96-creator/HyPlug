package assistant

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestBolaSaysWhatIsOpenOnScreenAndNoMore(t *testing.T) {
	now := time.Date(2026, 12, 18, 9, 0, 0, 0, time.UTC)
	title := "Head of Finance"
	words := func(s *OnScreen) string {
		sections, _ := DeskSections(Desk{Screen: s, Names: s.Names}, nil, now, time.UTC)
		return deskWords(sections)
	}

	assert.Contains(t, words(&OnScreen{Type: ScreenJob, NotRead: true}), "The recruiter has a job open that they may not see in full: nothing is known of it here.")
	assert.Equal(t, "", ScreenClient(&OnScreen{Type: ScreenCompany, CompanyID: "comp_1", NotRead: true}), "a client they may not see is not written out")
	assert.Equal(t, "", ScreenClient(&OnScreen{Type: ScreenJob, CompanyID: "comp_1"}), "a job's client is not the client asked about")
	assert.Equal(t, "comp_1", ScreenClient(&OnScreen{Type: ScreenContact, CompanyID: "comp_1"}))
	assert.Equal(t, "", ScreenClient(nil))

	job := &Job{Title: "Senior Auditor", CompanyName: "Northwind Trading Sdn Bhd", Status: "open", Openings: 1}
	assert.Contains(t, words(&OnScreen{Type: ScreenJob, Job: job, NoApps: true}), "Its candidates: not known (the recruiter may not see the pipeline).")
	assert.Contains(t, words(&OnScreen{Type: ScreenJob, Job: job}), "No candidates in its running.")

	many := &OnScreen{Type: ScreenJob, Job: job, Names: map[string]string{}}
	for i := range screenApps + 2 {
		id := fmt.Sprintf("cand_%02d", i)
		many.Apps = append(many.Apps, DeskApp{CandidateID: id, JobID: "jo_1", Stage: "applied", Since: now})
		many.Names[id] = fmt.Sprintf("Arif Rahman%d", i)
	}
	sections, labels := DeskSections(Desk{Screen: many, Names: many.Names}, nil, now, time.UTC)
	text := deskWords(sections)
	assert.Len(t, labels, screenApps, "only those written out get a label")
	assert.Contains(t, text, "Candidate 40 (Applied since Fri 18 Dec 2026), and 2 more.")
	assert.NotContains(t, text, "Arif", "never named")

	contact := words(&OnScreen{Type: ScreenContact, Title: &title, CompanyID: "comp_1"})
	assert.Contains(t, contact, "The recruiter has a contact open (not named here)")
	assert.Contains(t, contact, "Their job title: Head of Finance. Their company is not known here.", "their company unread: said so")
	assert.NotContains(t, words(&OnScreen{Type: ScreenContact, Company: "Bluewater Logistics"}), "Their job title", "no title: none said")

	none := ClientSections(ClientHistory{Clients: []ClientRecord{{ID: "comp_2", Name: "Bluewater Logistics", Jobs: []ClientJob{{Title: "Driver", Status: "open", Opened: now}}}}}, "how are we doing?", "comp_1", time.UTC)
	assert.Equal(t, "Jobs for the client open on screen", none[len(none)-1].Title)
	assert.Contains(t, none[len(none)-1].Text, "no job from them yet")
	older := ClientSections(ClientHistory{More: true, Clients: []ClientRecord{{ID: "comp_2", Name: "Bluewater Logistics", Jobs: []ClientJob{{Title: "Driver", Status: "open", Opened: now}}}}}, "how are we doing?", "comp_1", time.UTC)
	assert.Equal(t, "None among the newest jobs read; older jobs were not read, so there may have been some before.", older[len(older)-1].Text,
		"older jobs unread: never said to have had none")
}

// A record the chat read last, carried to "this job" from no page, is not
// said to be open (1.240.0).
func TestBolaSaysARememberedRecordIsNotOpen(t *testing.T) {
	now := time.Date(2026, 12, 18, 9, 0, 0, 0, time.UTC)
	job := &Job{Title: "Senior Auditor", CompanyName: "Northwind Trading Sdn Bhd", Status: "open", Openings: 1}
	sections, _ := DeskSections(Desk{Screen: &OnScreen{Type: ScreenJob, Job: job, Remembered: true}}, nil, now, time.UTC)
	text := deskWords(sections)
	var titles []string
	for _, s := range sections {
		titles = append(titles, s.Title)
	}
	assert.Contains(t, titles, RememberedTitle)
	assert.NotContains(t, titles, ScreenTitle)
	assert.Contains(t, titles, "The job this chat was about: Job")
	assert.Contains(t, text, "This chat was last about this job (not open on screen now): \"this job\"")
	assert.NotContains(t, text, "The recruiter has this job open")

	sections, _ = DeskSections(Desk{Screen: &OnScreen{Type: ScreenCompany, Company: "Bluewater Logistics", Remembered: true}}, nil, now, time.UTC)
	assert.Contains(t, deskWords(sections), "This chat was last about the client Bluewater Logistics (not open on screen now): \"this client\"")
}
