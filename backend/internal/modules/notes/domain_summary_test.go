package notes_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
)

func TestSummaryTextTakesPayOutSentenceBySentence(t *testing.T) {
	// One long line, as a call often is: pay said early takes nothing after it.
	call := "Call on 3 Dec 2026 by Aina Test\n\nWhy look? No growth. My salary is 8,200 now. Bonus was 2 months. " +
		"Expecting RM9k or nine thousand. I have 5 years in payroll since 2019. My notice is 1 month! Email me at a.test@example.com."
	got := notes.SummaryText(call)
	assert.Equal(t, "Why look? No growth. My [salary removed] Bonus was [number] months. "+
		"Expecting [amount removed] or [amount removed]. I have 5 years in payroll since 2019. My notice is 1 month! Email me at [email removed].", got)
}

func TestSummaryTextHidesPaySaidAnyWay(t *testing.T) {
	for in, want := range map[string]string{
		// Said in small words, or as an answer of its own, before or after.
		"My salary is eight point two. Gaji saya lapan perpuluhan lima.": "My salary is [number]. Gaji saya [number].",
		"What's your current salary? 8.5. And expected? Around 10.":      "What's your current salary? [number]. And expected? Around [number].",
		"So the package? Eight point five. Expected? Ten.":               "So the package? [number]. Expected? [number].",
		"Eight point five. That is my basic.":                            "[number]. That is my basic.",
		// Figures with a scale word, beside money taken out, or per month.
		"I'm expecting 9 thousand.":          "I'm expecting [amount removed].",
		"Expecting RM9k, or 8.5 at least.":   "Expecting [amount removed], or [number] at least.",
		"The CTC is 12 lakh, take-home 6.":   "The CTC is [amount removed], take-home [number].",
		"I get 6 per month, ok.":             "I get [number] per month, ok.",
		"Currently drawing 7.8 a month.":     "Currently drawing [number] a month.",
		"The package is nine five.":          "The package is [number].",
		"basic 7200 plus 2 months":           "basic [amount removed] plus [number] months",
		"MYR 10000 or $5k, salary around 12": "[amount removed] or [amount removed], salary around [number]",
		// Near pay talk, counts of time and years stay; far from it, everything.
		"Bonus 2 months. My notice is 1 month, 5 years there since 2019.": "Bonus [number] months. My notice is 1 month, 5 years there since 2019.",
		"I have two kids and 3 cars.":                                     "I have two kids and 3 cars.",
		// Any currency, before the figure or after it.
		"I'm on 9.5 thousand francs, hoping for 11.":   "I'm on [amount removed] francs, hoping for [number].",
		"Offered 12 in Swiss francs.":                  "Offered [number] in Swiss francs.",
		"She gets CHF 950 a day.":                      "She gets [amount removed] a day.",
		"We moved from PHP 7 to PHP 8, a random step.": "We moved from PHP 7 to PHP 8, a random step.",
		// Gulf pay, under 1,000 and said without its country; small figures in others.
		"I am getting 850 dinars a month now.": "I am getting [amount removed] a month now.",
		"I get 850 rials a month.":             "I get [amount removed] a month.",
		"I am on OMR 850 a month.":             "I am on [amount removed] a month.",
		"I am on 750 BHD.":                     "I am on [amount removed].",
		"I get 850 rand a day.":                "I get [number] rand a day.",
		"I get 45 kroner an hour.":             "I get [number] kroner an hour.",
		// Malay and Chinese said in an English call.
		"我的薪水 now 二十五. Notis 十二个月.":                 "我的薪水 now [number]. Notis 十二个月.",
		"My gaji is lapan ribu, expecting 一万二 lah.": "My gaji is [amount removed], expecting [amount removed] lah.",
		"我现在十几万. Notis 几个月.":                        "我现在[amount removed]. Notis 几个月.",
		// CNY is Chinese New Year here, and RS232 a cable: what is said with them stays.
		"I can start after CNY 2027. I manage a team of 12 and 4 plants.": "I can start after CNY 2027. I manage a team of 12 and 4 plants.",
		"Before CNY we closed 14 audits with 6 staff.":                    "Before CNY we closed 14 audits with 6 staff.",
		"I live in Sek 7, with 2 kids; I know RS232 and RS485 protocols.": "I live in Sek 7, with 2 kids; I know RS232 and RS485 protocols.",
		// No full stops at all: read in parts, so the notice stays.
		"my current salary is eight point five and expecting around ten my notice is one month and i have five years experience since 2019": "my current salary is [number] and expecting around [number] my notice is one month and i have five years experience since 2019",
	} {
		assert.Equal(t, want, notes.SummaryText(in), in)
	}
}

func TestSummaryTextTakesOutContactDetailsSaidInWords(t *testing.T) {
	got := notes.SummaryText("Email me at nurul dot test at gmail dot com, or call zero one two three four five six seven eight nine. " +
		"I have two or three offers, at five dot thirty I'm free. Not the best at least. My notice is 1 month.")
	assert.Equal(t, "Call [phone removed], or [phone removed], 谢谢.", notes.SummaryText("Call kosong satu dua tiga empat lima enam tujuh lapan, or 零一二三四五六七八, 谢谢."))
	assert.Equal(t, "Email me at [email removed], or call [phone removed]. I have two or three offers, at five dot thirty I'm free. Not the best at least. My notice is 1 month.", got)
}

func TestSummaryTextIsNeverLongerThanAFullCall(t *testing.T) {
	call := strings.Repeat("Expects 9k. ", notes.MaxBody(notes.KindTranscript)/12)
	assert.LessOrEqual(t, len([]rune(call)), notes.MaxBody(notes.KindTranscript))
	got := notes.SummaryText(call)
	assert.NotContains(t, got, "9k")
	n := len([]rune(got))
	assert.LessOrEqual(t, n, notes.MaxBody(notes.KindTranscript), "cut to what a full call may be")
	assert.Greater(t, n, notes.MaxBody(notes.KindTranscript)-20)
}

func TestCleanSummaryKeepsKnownHeadingsInOrderAsShortPlainPoints(t *testing.T) {
	long := strings.Repeat("word ", 100)
	got := notes.CleanSummary([]notes.SummarySection{
		{Heading: "next_steps", Points: []string{"1. Call back on Monday", "  "}},
		{Heading: "salary", Points: []string{"Earns a lot"}},
		{Heading: "situation", Points: []string{"- **Payroll lead**", "Payroll lead", "Wants RM 9,000"}},
		{Heading: "situation", Points: []string{long}},
		{Heading: "concerns", Points: []string{""}},
	})
	assert.Len(t, got, 2)
	assert.Equal(t, "situation", got[0].Heading)
	assert.Equal(t, []string{"Payroll lead", "Wants [amount removed]"}, got[0].Points[:2])
	assert.LessOrEqual(t, len([]rune(got[0].Points[2])), notes.MaxSummaryPoint)
	assert.True(t, strings.HasSuffix(got[0].Points[2], "…"))
	assert.Equal(t, notes.SummarySection{Heading: "next_steps", Points: []string{"Call back on Monday"}}, got[1])
}

func TestSummaryOfSaysTheAIIsOffUnlessWrittenOrBeingWritten(t *testing.T) {
	assert.Equal(t, notes.SummaryAIOff, notes.SummaryOf("", nil, "", false).Status)
	assert.Equal(t, notes.SummaryAIOff, notes.SummaryOf(notes.SummaryFailed, nil, "x", false).Status)
	assert.Equal(t, notes.SummaryNone, notes.SummaryOf("", nil, "", true).Status)
	assert.Equal(t, notes.Summary{Status: notes.SummaryFailed, Error: "x"}, notes.SummaryOf(notes.SummaryFailed, nil, "x", true))
	assert.Equal(t, notes.SummaryDone, notes.SummaryOf(notes.SummaryDone, nil, "", false).Status)
}
