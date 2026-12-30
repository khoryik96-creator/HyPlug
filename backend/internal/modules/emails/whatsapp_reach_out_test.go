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
	body := "Hi {{candidate.firstName}}, {{client.name}} of {{company.name}} needs a {{job.title}}."
	text, missing := Fill(body, withoutClient(values, JobBrief{Title: "Finance Manager", Client: "a food maker"}))
	assert.Equal(t, "Hi Dana, [client.name] of a food maker needs a Finance Manager.", text)
	assert.Equal(t, []string{"client.name"}, missing)
	text, missing = Fill(body, withoutClient(values, JobBrief{}))
	assert.Equal(t, "Hi Dana, [client.name] of our client needs a [job.title].", text)
	assert.ElementsMatch(t, []string{"client.name", "job.title"}, missing)
	assert.Equal(t, "Maju Foods Berhad", values["company.name"], "other drafts keep theirs")
}
