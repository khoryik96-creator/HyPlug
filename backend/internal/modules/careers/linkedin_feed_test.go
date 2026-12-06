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
	assert.Contains(t, got, "<lastBuildDate>Mon, 02 Nov 2026 00:00:00 GMT</lastBuildDate>", "in GMT, as feeds write dates")
	assert.Contains(t, got, "<location><![CDATA[Kuala Lumpur, MY]]></location>")
	assert.NotContains(t, got, "<city>", "an ad's location is free text, not always a city")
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
	for _, absent := range []string{"<location>", "<country>", "<jobtype>", "<workplaceTypes>"} {
		assert.NotContains(t, string(out), absent)
	}
	empty, err := LinkedInFeed("Contoh", "contoh", "https://hire.example", nil, time.Now())
	require.NoError(t, err)
	assert.Contains(t, string(empty), "<expectedJobCount>0</expectedJobCount>", "no open ads: LinkedIn takes its jobs down")
}

// Text pasted from a PDF or Word can hold characters XML forbids (a form
// feed, a vertical tab, NUL, broken UTF-8). CDATA keeps bytes as they are, so
// one of them in any ad would make the whole feed unreadable to LinkedIn.
func TestLinkedInFeedStaysWellFormedWithCharactersXMLForbids(t *testing.T) {
	loc, country := "Kuala\x0cLumpur\x00", "M\x01Y"
	out, err := LinkedInFeed("Contoh\x0b& Co", "contoh", "https://hire.example", []Ad{{
		ID: "ad_3", Title: "Senior\x0bAccountant\x1f", Location: &loc, Country: &country,
		Description: "Benefits\x0cmedical\x08 and \xffdental\uffff\n- bonus\x0b", PublishedAt: time.Now(),
	}}, time.Now())
	require.NoError(t, err)
	var parsed struct {
		Publisher string `xml:"publisher"`
		Jobs      []struct {
			Company     string `xml:"company"`
			Title       string `xml:"title"`
			Description string `xml:"description"`
			Location    string `xml:"location"`
			Country     string `xml:"country"`
		} `xml:"job"`
	}
	require.NoError(t, xml.Unmarshal(out, &parsed), "%s", out)
	require.Len(t, parsed.Jobs, 1)
	assert.Equal(t, "Contoh & Co", parsed.Publisher)
	j := parsed.Jobs[0]
	assert.Equal(t, "Contoh & Co", j.Company, "a form feed or vertical tab reads as a space")
	assert.Equal(t, "Senior Accountant", j.Title)
	assert.Equal(t, "<p>Benefits medical and \ufffddental</p><ul><li>bonus</li></ul>", j.Description)
	assert.Equal(t, "Kuala Lumpur, MY", j.Location)
	assert.Equal(t, "MY", j.Country)
}

// The ad's marks as the careers page reads them: "* " and spaced points,
// "## " and **bold** headings, **bold** words; a line of spaces ends a paragraph.
func TestLinkedInDescriptionKeepsTheAdsMarks(t *testing.T) {
	for in, want := range map[string]string{
		"## Pay\nRM 5,000\n**Perks**:\n*  medical\n•\tbonus":    "<p><strong>Pay</strong></p><p>RM 5,000</p><p><strong>Perks</strong></p><ul><li>medical</li><li>bonus</li></ul>",
		"We are **growing** fast\nand hiring\n   \nApply <now>": "<p>We are <strong>growing</strong> fast<br>and hiring</p><p>Apply &lt;now&gt;</p>",
		"- one\nthen text\n- two":                               "<ul><li>one</li></ul><p>then text</p><ul><li>two</li></ul>",
		"## **Benefits**":                                       "<p><strong>Benefits</strong></p>",
		"-not a point\n* **Key** skill":                         "<p>-not a point</p><ul><li><strong>Key</strong> skill</li></ul>",
		"":                                                      "",
	} {
		assert.Equal(t, want, descriptionHTML(in), "%q", in)
	}
}
