package careers

import (
	"encoding/xml"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLinkedInFeed(t *testing.T) {
	loc, country, typ, where := "Kuala Lumpur", "MY", "full_time", "hybrid"
	out, err := LinkedInFeed("Contoh & Co", "contoh-co", "https://hire.example", []Ad{{
		ID: "ad_1", Title: "Senior <Accountant>", Location: &loc, Country: &country, WorkType: &typ, WorkArrangement: &where,
		Description: "Join us & grow.\n\nYou will:\n- close the month\n- lead two juniors\n\nEnds with ]]> on purpose", PublishedAt: time.Date(2026, 11, 1, 9, 0, 0, 0, time.UTC),
	}}, time.Date(2026, 11, 2, 0, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	got := string(out)
	assert.Contains(t, got, "<publisherUrl>https://hire.example/careers/contoh-co</publisherUrl>")
	assert.Contains(t, got, "<expectedJobCount>1</expectedJobCount>")
	assert.Contains(t, got, "<partnerJobId><![CDATA[ad_1]]></partnerJobId>")
	assert.Contains(t, got, "<title><![CDATA[Senior <Accountant>]]></title>", "as written: CDATA keeps it whole")
	assert.Contains(t, got, "<applyUrl><![CDATA[https://hire.example/careers/contoh-co/ad_1?via=linkedin]]></applyUrl>")
	assert.Contains(t, got, "<location><![CDATA[Kuala Lumpur, MY]]></location>")
	assert.Contains(t, got, "<country><![CDATA[MY]]></country>")
	assert.Contains(t, got, "<jobtype><![CDATA[FULL_TIME]]></jobtype>")
	assert.Contains(t, got, "<workplaceTypes><![CDATA[Hybrid]]></workplaceTypes>")

	// Well formed, whatever the ad says (even "]]>"), and its text as simple HTML.
	var parsed struct {
		Jobs []struct {
			Description string `xml:"description"`
		} `xml:"job"`
	}
	require.NoError(t, xml.Unmarshal(out, &parsed))
	require.Len(t, parsed.Jobs, 1)
	assert.Equal(t, "<p>Join us &amp; grow.</p><p>You will:</p><ul><li>close the month</li><li>lead two juniors</li></ul><p>Ends with ]]&gt; on purpose</p>",
		parsed.Jobs[0].Description)
}

func TestLinkedInFeedLeavesOutWhatAnAdDoesNotSay(t *testing.T) {
	out, err := LinkedInFeed("Contoh", "contoh", "https://hire.example", []Ad{{ID: "ad_2", Title: "Clerk", Description: "Hi"}}, time.Now())
	require.NoError(t, err)
	for _, absent := range []string{"<location>", "<city>", "<country>", "<jobtype>", "<workplaceTypes>"} {
		assert.NotContains(t, string(out), absent)
	}
	empty, err := LinkedInFeed("Contoh", "contoh", "https://hire.example", nil, time.Now())
	require.NoError(t, err)
	assert.Contains(t, string(empty), "<expectedJobCount>0</expectedJobCount>", "no open ads: LinkedIn takes its jobs down")
}
