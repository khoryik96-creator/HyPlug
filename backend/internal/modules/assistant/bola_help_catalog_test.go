package assistant

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// The built-in copy of the Help reads, and every permission it names is one.
func TestHelpCatalogIsWhole(t *testing.T) {
	known := map[api.Permission]bool{}
	for _, d := range authz.Catalog() {
		known[d.Permission] = true
	}
	catalog := helpCatalog()
	require.Greater(t, len(catalog), 20)
	for id, topic := range catalog {
		assert.Regexp(t, `^[a-z0-9][a-z0-9-]{0,39}$`, id)
		assert.NotEmpty(t, topic.Title, id)
		require.NotEmpty(t, topic.Parts, id)
		assert.LessOrEqual(t, len(topic.Parts), 40, "%s: the contract numbers parts 0 to 39", id)
		needs := append([]api.Permission{}, topic.Needs...)
		for _, p := range topic.Parts {
			assert.NotEmpty(t, p.Heading, id)
			assert.NotEmpty(t, p.Points, "%s: %s", id, p.Heading)
			needs = append(needs, p.Needs...)
		}
		for _, n := range needs {
			assert.True(t, known[n], "%s needs %s, which is not a permission", id, n)
		}
	}
	assert.Equal(t, "Candidates, companies and contacts", catalog["exports"].Parts[1].Heading)
	assert.Equal(t, []api.Permission{api.PermissionCandidatesExport, api.PermissionCompaniesExport, api.PermissionContactsExport}, catalog["exports"].Parts[1].Needs)
}

// What a request names is looked up: the words and needs are HyPlug's, and
// unknown or repeated topics and parts are left out.
func TestHowToIsReadFromHyPlugsOwnHelp(t *testing.T) {
	got := howToFrom(&[]api.AssistantHowToTopic{
		{Id: "no-such-topic", Parts: []int{0}},
		{Id: "exports", Parts: []int{1, 1, 99, -1, 2}},
		{Id: "exports", Parts: []int{3}},
		{Id: "team-roles", Parts: []int{99}},
		{Id: "bola", Parts: []int{1}},
		{Id: "screen", Parts: []int{0}},
	})
	require.Len(t, got, 3, "unknown, repeated and empty topics left out; 3 at most")
	assert.Equal(t, "exports", got[0].ID)
	assert.Equal(t, "Export to Excel or CSV", got[0].Title)
	require.Len(t, got[0].Parts, 2)
	assert.Equal(t, "Candidates, companies and contacts", got[0].Parts[0].Heading)
	assert.Contains(t, got[0].Parts[0].Needs, api.PermissionCandidatesExport)
	assert.Equal(t, "Jobs and placements", got[0].Parts[1].Heading)
	assert.Equal(t, []string{"exports", "bola", "screen"}, HowToIDs(got))
	assert.Nil(t, howToFrom(nil))
	again := howToFrom(&[]api.AssistantHowToTopic{{Id: "exports", Parts: []int{99}}, {Id: "exports", Parts: []int{1}}})
	require.Len(t, again, 1, "a topic left out for its parts does not stop it named again with good ones")
	assert.Equal(t, "Candidates, companies and contacts", again[0].Parts[0].Heading)

	text := HowToSections(got[:1], roleWith(api.PermissionJobsExport))[0].Text
	assert.Contains(t, text, "- Candidates, companies and contacts (their role may not use this: Export candidates; ")
}

// "How do I find…" is explained, not searched; a question for records is not.
func TestExplainsHowIsFromTheQuestionsOwnWords(t *testing.T) {
	for _, q := range []string{"How do I find candidates for the Finance Manager job?", "how can we see the forecast", "how to export placements",
		"Where do I change my password?", "where can I find the audit log", "Bola, how do I add a job?", "hey bola how do i merge duplicates"} {
		assert.True(t, ExplainsHow(q), q)
	}
	for _, q := range []string{"can I see candidates for the Finance Manager job?", "find candidates for the Finance Manager job", "Who knows SAP FICO?",
		"how many candidates applied this week?", "how is Dana Lim doing?", "where's the Finance Manager job at?", "show me accountants in KL"} {
		assert.False(t, ExplainsHow(q), q)
	}
}

// A question that asks how to find, and names what (a skill, a job, a place),
// is searched as well as explained; "how do I find candidates?" with Help is
// only explained.
func TestSearchesForWhatIsNamed(t *testing.T) {
	for _, q := range []string{"where can I find a Python developer?", "how can I find someone who knows SAP FICO?",
		"How do i find candidates who know SAP for Northwind", "how do I find accountants in KL",
		"How do I find candidates for the Finance Manager job?", "how do I see candidates for the Finance Manager job?"} {
		assert.True(t, NamesWhatToFind(q), q)
		assert.True(t, SearchesFor(q, true), "%s: searched, Help or not", q)
	}
	for _, q := range []string{"how do I find candidates?", "How can I find candidates in HyPlug?", "where do I search for candidates"} {
		assert.False(t, NamesWhatToFind(q), q)
		assert.False(t, SearchesFor(q, true), "%s: explained from the Help sent", q)
		assert.True(t, SearchesFor(q, false), "%s: no Help sent: searched as before", q)
	}
	assert.True(t, SearchesFor("find candidates", true), "not a how-to")
}
