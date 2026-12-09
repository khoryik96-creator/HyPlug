package leads_test

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

func TestAJobCountsWhereItIsOrWhenRemoteOpenToTheRegion(t *testing.T) {
	t.Parallel()
	my := []string{"Malaysia"}
	assert.Equal(t, "Malaysia", leads.Placed("Kuala Lumpur, Federal Territory", my))
	assert.Equal(t, "Malaysia", leads.Placed("KL Sentral", my), "KL as a word")
	assert.Empty(t, leads.Placed("mycareersfuture.gov.sg, Singapore", my), `"my" inside a word is not Malaysia`)
	assert.Empty(t, leads.Placed("Remote", my), "remote alone is not enough")
	assert.Equal(t, "remote", leads.Placed("Remote (APAC)", my))
	assert.Equal(t, "APAC", leads.Placed("Sydney", []string{"APAC"}), "APAC: anywhere counts")
	assert.Equal(t, "Poland", leads.Placed("Warsaw", []string{"Poland"}))
	assert.Equal(t, "Japan", leads.Placed("Tokyo, Japan", []string{"Japan"}), "a country typed in, by its name")
	assert.Empty(t, leads.Placed("Osaka", []string{"Japan"}))
	assert.True(t, leads.HasAPAC([]string{"Malaysia", "asia pacific"}))
}

func TestOnlyJobsInTheKindOfWorkLookedForCount(t *testing.T) {
	t.Parallel()
	titles := []string{"Data Engineer", "Senior Data Engineer", "Analytics Engineer"}
	assert.True(t, leads.MatchesTitles("Senior Data Engineer (Databricks)", titles))
	assert.True(t, leads.MatchesTitles("Data Platform Lead", titles), "a word of theirs (data)")
	assert.False(t, leads.MatchesTitles("HR Business Partner", titles))
	assert.False(t, leads.MatchesTitles("HR Business Partner", []string{"Data Engineer", "Business Intelligence Analyst"}), `"business" is shared by many kinds of work`)
	assert.False(t, leads.MatchesTitles("Senior Engineer, Mechanical", titles), "levels and job words alone do not match")
	assert.True(t, leads.MatchesTitles("Anything", []string{"Executive", "Manager"}), "generic titles: no role filter")
}

func TestAListTypedWithCommas(t *testing.T) {
	t.Parallel()
	assert.Equal(t, []string{"SQL", "Python", "dbt"}, leads.SplitList(" SQL, Python;sql\n dbt ,", 10))
	assert.Equal(t, []string{"a", "b"}, leads.SplitList("a,b,c", 2))
}

func TestEachSiteGetsItsShareOfResults(t *testing.T) {
	t.Parallel()
	items := []string{"js1", "js2", "js3", "js4", "li1", "cc1", "cc2"}
	site := func(s string) string { return s[:2] }
	got := leads.BalancePortals(items, site, []string{"li", "js", "cc"}, 5)
	assert.Equal(t, []string{"li1", "js1", "cc1", "js2", "cc2"}, got, "one each in the order asked for, then again")
	assert.Equal(t, items[:4], leads.BalancePortals(items[:4], site, nil, 10), "one site: as they were")
}
