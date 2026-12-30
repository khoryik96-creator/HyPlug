package app_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// write saves a note on a record that reminds its writer of it in two days,
// which makes it a task of theirs too.
func (d lookUpDesk) write(t *testing.T, on, id, body string) {
	t.Helper()
	res := d.a.request(http.MethodPost, "/v1/notes", d.token, map[string]any{"subjectType": on, "subjectId": id, "kind": "general", "body": body, "reminders": []string{d.day(2)}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
}

// labelled are the labels of the last answer's people, by their names.
func (d lookUpDesk) labelled(t *testing.T, token string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, p := range d.a.answers(token, "chat", "me")[0].People {
		out[p.Name.GetOrEmpty()] = p.Label
	}
	return out
}

func told(t *testing.T, asked api.AssistantAskJob) string {
	t.Helper()
	raw, err := json.Marshal(asked)
	require.NoError(t, err)
	return string(raw)
}

// A note on a client names people who stand nowhere else on its page:
// HyPlug finds them, and the AI reads their labels. A client named after
// someone keeps its name, also written its own way.
func TestPeopleNamedInWhatIsLookedUpAreLabels(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	a := d.a
	a.createCandidate(d.token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	firm := a.createCompany(d.token, map[string]any{"name": "Tan Contoh Motor Sdn Bhd"})
	a.createContact(d.token, map[string]any{"companyId": firm.Id, "firstName": "Grace", "lastName": "Goh"})
	d.write(t, "company", d.northwind.Id, "Arif Rahman left for Tan Contoh Motor on 2026-12-01; ask Grace Goh, or Arif on 012-345 6789.")
	d.write(t, "contact", d.mei.Id, "Mei Tan knows tan contoh motors too.")
	res := a.request(http.MethodPost, "/v1/tasks", d.token, map[string]any{"title": "Ring Arif Rahman", "dueOn": d.day(1)})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	const onNorthwind = "notes | company: Northwind Trading Sdn Bhd"
	found, all := d.lookUp(t, d.token, onNorthwind, "tasks")
	is := d.labelled(t, d.token)
	arif, grace, mei := is["Arif Rahman"], is["Grace Goh"], is["Mei Tan"]
	require.NotEmpty(t, arif, "%v", is)
	require.NotEmpty(t, grace, "%v", is)
	require.NotEmpty(t, mei, "%v", is)
	note := arif + " left for Tan Contoh Motor on 2026-12-01; ask " + grace + ", or " + arif + " on [phone removed]."
	assert.Contains(t, found[onNorthwind], note)
	assert.Contains(t, found["tasks"], "Ring "+arif)
	assert.Contains(t, found["tasks"], note+"; About: Northwind Trading Sdn Bhd")
	assert.Contains(t, found["tasks"], mei+" knows tan contoh motors too.; About: "+mei)
	for _, name := range []string{"Arif", "Rahman", "Grace", "Goh", "Mei", "345 6789"} {
		assert.NotContains(t, all, name)
	}

	days := "from: " + d.day(0) + " | to: " + d.day(3)
	found, all = d.lookUp(t, d.owner.Token, "calendar | "+days)
	siti := d.labelled(t, d.owner.Token)["Siti Aisyah"]
	require.NotEmpty(t, siti)
	assert.Contains(t, found["calendar | "+days], "interview of "+siti+" for Finance Manager")
	assert.NotContains(t, all, "Siti")
}

// However many people a client's notes name (a list of the CVs sent), after
// however many other words in capitals, not one of them is told to the AI.
func TestEveryoneTheNotesNameIsALabel(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	var sent, capitals []string
	for i := range 45 { // more than are found for a question
		first, last := fmt.Sprintf("Arif%c%c", 'a'+i%26, 'a'+i/26), fmt.Sprintf("Rahman%c%c", 'a'+i%26, 'a'+i/26)
		d.a.createCandidate(d.token, map[string]any{"firstName": first, "lastName": last})
		sent = append(sent, first+" "+last)
	}
	for i := range 120 { // hundreds of runs of words that may be a name
		capitals = append(capitals, fmt.Sprintf("WORD%c%c", 'A'+i%26, 'A'+i/26))
	}
	d.write(t, "company", d.northwind.Id, "CVs sent: "+strings.Join(sent, ", ")+".")
	d.write(t, "company", d.northwind.Id, strings.Join(capitals, " "))

	const onNorthwind = "notes | company: Northwind Trading Sdn Bhd"
	found, all := d.lookUp(t, d.owner.Token, onNorthwind) // not on their Today list, which cuts a reminder short
	assert.Regexp(t, `CVs sent: (Candidate \d+, ){44}Candidate \d+\.`, found[onNorthwind])
	assert.NotContains(t, all, "Arif")
	assert.NotContains(t, all, "Rahman")
}

// People are found by their name surname first and without its accents too:
// it goes out the way the note and the question have it.
func TestANameWrittenAnotherWayIsALabelToo(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	conn := aiConnFor(t)
	d.a.createCandidate(d.token, map[string]any{"firstName": "Angel", "lastName": "Ho"})
	d.a.createCandidate(d.token, map[string]any{"firstName": "Nguyễn", "lastName": "Văn An"})
	d.write(t, "company", d.northwind.Id, "Ho Angel said no; Nguyen Van An may do.")

	const onNorthwind = "notes | company: Northwind Trading Sdn Bhd"
	found, all := d.lookUp(t, d.token, onNorthwind)
	is := d.labelled(t, d.token)
	angel, an := is["Angel Ho"], is["Nguyễn Văn An"]
	require.NotEmpty(t, angel, "%v", is)
	require.NotEmpty(t, an, "%v", is)
	assert.Contains(t, found[onNorthwind], angel+" said no; "+an+" may do.")

	asked := aiAnswers(t, d.a, conn, d.ask(t, "what did ho angel and nguyen van an say?").Id, done("No."))
	assert.Equal(t, "what did "+angel+" and "+an+" say?", asked.Question.MustGet())
	for _, name := range []string{"angel", "nguyen", "nguyễn"} {
		assert.NotContains(t, strings.ToLower(all+told(t, asked)), name)
	}
}

// "What did we discuss with mei tan?": she is found by her name, typed in
// any way, and what is written on her page is there before the AI is asked.
// Someone whose role shows no contacts is told nothing of her.
func TestAContactCalledByNameIsLookedUp(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	conn := aiConnFor(t)
	const question = "what did we discuss with mei tan?"

	asked := aiAnswers(t, d.a, conn, d.ask(t, question).Id, done("CVs."))
	mei := d.labelled(t, d.token)["Mei Tan"]
	require.NotEmpty(t, mei)
	assert.Equal(t, "what did we discuss with "+mei+"?", asked.Question.MustGet())
	assert.Contains(t, lookedUp(asked)["notes | who: "+mei], mei+" wants two CVs by Friday.")
	assert.NotContains(t, strings.ToLower(told(t, asked)), "mei tan")

	kept := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionContactsRead, api.PermissionContactsUpdate, api.PermissionContactsCreate)
	d.a.setRole(d.owner.Token, "recruiter", map[string]any{"version": 0, "permissions": kept, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	asked = aiAnswers(t, d.a, conn, d.ask(t, question).Id, done("Nothing."))
	assert.NotContains(t, told(t, asked), "wants two CVs")
	assert.Empty(t, d.labelled(t, d.token)["Mei Tan"])
}

// A recruiter who sees their own candidates only reads a note on a client
// that names a colleague's: the AI is not told of them, neither as a label
// nor by name.
func TestAColleaguesCandidateInANoteIsNeverNamed(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	a := d.a
	theirs := a.createCandidate(d.owner.Token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Controller"})
	d.write(t, "company", d.northwind.Id, "Arif Rahman said no; Dana Lim may do.")
	a.setRole(d.owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	require.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/candidates/"+theirs.Id, d.token, nil).Status, "not the recruiter's to see")

	const onNorthwind = "notes | company: Northwind Trading Sdn Bhd"
	found, all := d.lookUp(t, d.token, onNorthwind, "candidates | search: finance", "candidate | who: "+theirs.Id)
	is := d.labelled(t, d.token)
	require.NotEmpty(t, is["Dana Lim"])
	assert.Empty(t, is["Arif Rahman"])
	assert.Contains(t, found[onNorthwind], "a candidate said no; "+is["Dana Lim"]+" may do.")
	assert.Contains(t, found["candidates | search: finance"], "Candidates that match: 1 (looked")
	// Looked for in all that was said: eight digits in a row in a random id read as a phone number where the look-up is named.
	assert.Contains(t, all, "Not in HyPlug, or not the recruiter's to see.")
	for _, name := range []string{"Arif", "Rahman", "Finance Controller"} {
		assert.NotContains(t, all, name)
	}
}

// What goes with a question by itself holds people's words too: the notes
// Catch me up reads and the descriptions of the jobs asked about.
func TestPeopleNamedInWhatGoesWithAQuestionAreLabels(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	conn := aiConnFor(t)
	d.a.createContact(d.token, map[string]any{"companyId": d.harmoni.Id, "firstName": "Grace", "lastName": "Goh"})
	d.a.createCandidate(d.token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	res := d.a.request(http.MethodPost, "/v1/notes", d.token, map[string]any{"subjectType": "candidate", "subjectId": d.dana.Id, "kind": "general", "body": "Heard of the depot from Arif Rahman."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var heard api.Note
	res.JSON(&heard)
	d.a.createCandidate(d.token, map[string]any{"firstName": "Hafiz", "lastName": "Ismail"})
	d.a.mustReply(d.token, heard.Id, "Hafiz Ismail said so too.") // nobody else names him
	d.a.createJob(d.token, map[string]any{"companyId": d.northwind.Id, "title": "Treasury Lead", "description": "Reports to Grace Goh, on 012-345 6789."})

	for question, says := range map[string]struct{ name, text string }{
		"what's the latest on Dana Lim?":                  {"Arif Rahman", "Heard of the depot from %."},
		"catch me up on Dana Lim":                         {"Hafiz Ismail", "% said so too."},
		"is Dana Lim a fit for the Treasury Lead job?":    {"Grace Goh", "Reports to %, on [phone removed]."},
		"which of my open jobs suit Dana Lim? match them": {"Grace Goh", "Description: Reports to %, on [phone removed]."},
	} {
		asked := aiAnswers(t, d.a, conn, d.ask(t, question).Id, done("Yes."))
		label := d.labelled(t, d.token)[says.name]
		require.NotEmpty(t, label, question)
		all := told(t, asked)
		assert.Contains(t, all, strings.Replace(says.text, "%", label, 1), question)
		for _, name := range []string{"Arif", "Rahman", "Hafiz", "Ismail", "Grace", "Goh", "345 6789"} {
			assert.NotContains(t, all, name, question)
		}
	}
}

// A candidate the chat knew by a label, whom the recruiter may no longer see:
// a reminder of theirs that names them tells nobody who the label is.
func TestSomeoneNoLongerTheirsStaysUnnamed(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	conn := aiConnFor(t)
	d.a.createCandidate(d.owner.Token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	aiAnswers(t, d.a, conn, d.ask(t, "what do you think of Arif Rahman?").Id, done("Good."))
	label := d.labelled(t, d.token)["Arif Rahman"]
	require.NotEmpty(t, label)

	d.write(t, "company", d.northwind.Id, "Arif Rahman may do.")
	d.a.setRole(d.owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	answer := d.ask(t, "what is on my list?")
	is := map[string]string{}
	for _, p := range answer.People {
		is[p.Label] = p.Name.GetOrEmpty()
	}
	assert.Contains(t, is, label)
	assert.Empty(t, is[label])
	asked := aiAnswers(t, d.a, conn, answer.Id, done("A reminder."))
	assert.Contains(t, told(t, asked), label+" may do.")
	assert.NotContains(t, told(t, asked), "Arif")
}
