package emails

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestTheFirstMessageAboutAJob(t *testing.T) {
	values := map[string]string{"candidate.firstName": "Dana", "sender.name": "Farah Aziz", "agency.name": "Agensi Pekerjaan Bintang"}
	for want, j := range map[string]JobBrief{
		"I have a role that may suit you: Finance Manager with a leading Malaysian bank in Kuala Lumpur (hybrid, full-time).": {
			Title: "Finance Manager", Client: "a leading Malaysian bank", Place: "Kuala Lumpur", Setup: "hybrid", Type: "full-time"},
		"I have a role that may suit you: Finance Manager in Kuala Lumpur (contract).":    {Title: "Finance Manager", Place: "Kuala Lumpur", Type: "contract"},
		"I have a role that may suit you: Finance Manager.":                               {Title: "Finance Manager"},
		"I have a role that may suit you, with a food maker in Malaysia (remote).":        {Client: "a food maker", Place: "Malaysia", Setup: "remote"},
		"I have a role that may suit you in Penang.":                                      {Place: "Penang"},
		"I have a role that may suit you.":                                                {},
		"I have a role that may suit you: Finance Manager (Contract, Penang) (on-site).":  {Title: "Finance Manager (Contract, Penang)", Place: "Penang", Setup: "on-site", Type: "contract"}, // said once
		"I have a role that may suit you: Remote Full Time Buyer in Ipoh.":                {Title: "Remote Full Time Buyer", Place: "Ipoh", Setup: "remote", Type: "full-time"},
		"I have a role that may suit you: Contractor Manager in Penang (contract).":       {Title: "Contractor Manager", Place: "Penang", Type: "contract"}, // another word
		"I have a role that may suit you: Buyer (Kuala Lumpur) in Bangsar, Kuala Lumpur.": {Title: "Buyer (Kuala Lumpur)", Place: "Bangsar, Kuala Lumpur"},
	} {
		assert.Equal(t, "Hi Dana, this is Farah Aziz from Agensi Pekerjaan Bintang.\n\n"+want+"\n\nAre you open to a quick call this week?", firstMessage(values, j))
	}
}

func TestATemplateInAFirstMessageNamesNoClient(t *testing.T) {
	values := map[string]string{"job.title": "Finance Manager (Maju Foods)", "company.name": "Maju Foods Berhad", "client.name": "Mei Tan", "candidate.firstName": "Dana"}
	body := "Hi {{candidate.firstName}}, {{client.name}} of {{company.name}} needs a {{job.title}}. It is {{company.unnamed}}."
	fields, template := aboutJob(values, JobBrief{Title: "Finance Manager", Client: "a food maker"}, true)
	assert.Equal(t, map[string]string{"job.title": "Finance Manager", "company.unnamed": "a food maker", "candidate.firstName": "Dana"}, fields)
	text, missing := Fill(body, template)
	assert.Equal(t, "Hi Dana, [client.name] of a food maker needs a Finance Manager. It is a food maker.", text)
	assert.Equal(t, []string{"client.name"}, missing)

	fields, template = aboutJob(values, JobBrief{}, true)
	assert.Equal(t, map[string]string{"candidate.firstName": "Dana"}, fields, "words that say nothing of the client are no field's: they stay as typed")
	text, missing = Fill(body, template)
	assert.Equal(t, "Hi Dana, [client.name] of our client needs a [job.title]. It is our client.", text)
	assert.ElementsMatch(t, []string{"client.name", "job.title"}, missing)
	assert.Equal(t, "Maju Foods Berhad", values["company.name"], "other drafts keep theirs")
}

// Any other message about a job names the client only where its template asks
// for the name.
func TestAMessageAboutAJobNamesTheClientOnlyWhereAsked(t *testing.T) {
	values := map[string]string{"job.title": "Finance Manager (Maju Foods)", "company.name": "Maju Foods Berhad", "client.name": "Mei Tan"}
	fields, template := aboutJob(values, JobBrief{Title: "Finance Manager", Client: "a food maker"}, false)
	assert.Equal(t, map[string]string{"job.title": "Finance Manager", "company.unnamed": "a food maker", "company.name": "Maju Foods Berhad", "client.name": "Mei Tan"}, fields)
	assert.Equal(t, fields, template)
	fields, template = aboutJob(values, JobBrief{}, false)
	assert.NotContains(t, fields, "company.unnamed")
	text, missing := Fill("A {{job.title}} with {{company.unnamed}}, {{company.name}}.", template)
	assert.Equal(t, "A [job.title] with our client, Maju Foods Berhad.", text)
	assert.Equal(t, []string{"job.title"}, missing)
}
