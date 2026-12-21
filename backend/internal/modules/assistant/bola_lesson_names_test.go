package assistant

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Names the giver may see go whatever their case, a joiner ("bin") never
// alone, a Chinese name written either way; anything written like a name
// goes too: after any title, in capitals, a common word capitalised
// mid-sentence, a month that is no date, a short Chinese word that begins
// with a family name or stands beside 先生 or 说; and any word in Tamil or
// Jawi. A possessive stays.
func TestLessonTextTakesOutNamesHoweverWritten(t *testing.T) {
	names := LessonNames{People: []string{"Grace Vantorre", "Ahmad bin Ismail", "陈伟明", "Siti binti Quorra"}, Companies: []string{"Quillon Dagangan Berhad"}}
	for in, want := range map[string]string{
		"grace prefers mornings":                 "a candidate prefers mornings",
		"call ahmad":                             "call a candidate",
		"quillon wants a shortlist":              "a client wants a shortlist",
		"AHMAD BIN ISMAIL is the hiring manager": "a candidate is the hiring manager",
		"ask ZULKARNAIN XAVIERO first":           "ask someone first",
		"ask KUMARAN A/L RAJOO":                  "ask someone",
		"ask Will":                               "ask someone",
		"ask April":                              "ask someone",
		"Tell May she won":                       "Tell someone she won",
		"Start in May. Notice by June N.":        "Start in May. Notice by June N.",
		"Grace's notice period is in her CV":     "a candidate's notice period is in her CV",
		"Then Yusrina's offer":                   "Then someone's offer",
		"en. zulkhairi":                          "someone",
		"Tuan haji zulkhairi bin osman wants it": "someone wants it",
		"ask Dr. quorrel":                        "ask someone",
		"Mr Wexley's notice":                     "someone's notice",
		"Don't miss the notice period":           "Don't miss the notice period",
		"she is a candidate, so the offer waits": "she is a candidate, so the offer waits",
		"陳偉明 wants mornings":                     "a candidate wants mornings",
		"偉明 wants mornings":                      "a candidate wants mornings",
		"王伟 prefers mornings":                    "someone prefers mornings",
		"王伟说他想早上面试":                              "someone说他想早上面试",
		"请联系黄先生":                                 "请联系someone",
		"候选人他说可以":                                "候选人他说可以",
		"call பிரியா today":                      "call today",
		"ask محمد first":                         "ask first",
		"NEVER SAY THE SALARY":                   "NEVER SAY THE SALARY",
		"send the CVs to HR":                     "send the CVs to HR",
		"Look in the CV under Availability":      "Look in the CV under Availability",
		"I'm sure the CV has it":                 "I'm sure the CV has it",
	} {
		assert.Equal(t, want, LessonText(in, names, MaxLessonCorrection), in)
	}
}

// Numbers go however written: any number sign, formal Chinese numerals,
// Roman numerals as a word (not "I", "CV" or "A/L"), forty misspelt.
func TestLessonTextTakesOutEveryKindOfNumber(t *testing.T) {
	for in, want := range map[string]string{
		"Grade XII and Year VI": "Grade N and Year N",
		"壹佰 and 叁拾":             "N and N",
		"fourty days":           "N days", //nolint:misspell // as some write it
		"the offer is ½":        "the offer is N",
		"rank ②":                "rank N",
		"I said the CV":         "I said the CV",
	} {
		assert.Equal(t, want, LessonText(in, LessonNames{}, MaxLessonCorrection), in)
	}
}

// The words a lesson's names are looked up by: lowercase, no common or short
// word, no Chinese.
func TestLessonWordsAreLookedUp(t *testing.T) {
	assert.Equal(t, []string{"grace", "mornings", "ahmad"}, LessonWords("grace prefers mornings", "Call Ahmad, the 王伟 one"))
}
