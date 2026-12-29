package dictations

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestNumbersNeverReachTheAIAndComeBack(t *testing.T) {
	masked, amounts := Mask("Current RM 8,500 plus 2 months bonus, expects 9.5k; notice 1 month, left in 2023.", false)
	assert.Equal(t, "Current RM ⟨1⟩ plus ⟨2⟩ months bonus, expects ⟨3⟩k; notice ⟨4⟩ month, left in ⟨5⟩.", masked)
	assert.Equal(t, []string{"8,500", "2", "9.5", "1", "2023"}, amounts)

	asked := []Section{{Key: "rfl", Label: "RFL"}, {Key: "current_salary", Label: "Current salary"}, {Key: "expected_salary", Label: "Expected salary"}, {Key: "np", Label: "NP"}}
	sorted, problem := Restore(asked, []SortedText{
		{"current_salary", "Current RM ⟨1⟩ plus ⟨2⟩ months bonus"}, {"expected_salary", "expects ⟨3⟩k"},
		{"np", "notice <4> month"}, {"made_up", "ignored"},
	}, "left in ⟨5⟩.", amounts, true)
	assert.Empty(t, problem)
	assert.Equal(t, []SortedText{
		{"current_salary", "Current RM 8,500 plus 2 months bonus"}, {"expected_salary", "expects 9.5k"}, {"np", "notice 1 month"},
	}, sorted.Sections, "in the order asked, empty ones left out, sections not asked for dropped")
	assert.Equal(t, "left in 2023.", sorted.Other)
}

func TestASortThatLosesOrInventsANumberIsNotUsed(t *testing.T) {
	_, amounts := Mask("expects 9k, notice 1 month", false)
	asked := []Section{{Key: "es", Label: "ES"}}
	_, problem := Restore(asked, []SortedText{{"es", "expects ⟨1⟩k"}}, "", amounts, true)
	assert.Equal(t, lost, problem, "the notice period's number went missing")
	_, problem = Restore(asked, []SortedText{{"es", "expects ⟨1⟩k ⟨3⟩"}}, "notice ⟨2⟩ month", amounts, true)
	assert.Equal(t, lost, problem, "a number the notes did not have")
	// Whatever answers no section is kept in "other" (the AI worker's dictation_sort_answer.py): checked the same.
	for _, everyNumber := range []bool{true, false} {
		_, problem = Restore(asked, []SortedText{{"es", "expects ⟨1⟩k, notice ⟨2⟩ month"}}, "leads ⟨7⟩ people", amounts, everyNumber)
		assert.Equal(t, lost, problem, "a number the notes did not have, in other")
	}
}

// What the AI worker counts on (its jobs/dictation_sort_figures.py): the ⟨0⟩ it
// writes for a code nobody gave is refused, and a time of day comes back.
func TestANumberNobodyGaveIsRefusedAndATimeOfDayComesBack(t *testing.T) {
	said := "Call Mei Tan back at 4:30 pm on 5/1"
	masked, amounts := Mask(said, false)
	assert.Equal(t, "Call Mei Tan back at ⟨1⟩:⟨2⟩ pm on ⟨3⟩/⟨4⟩", masked)
	sorted, problem := Restore(nil, nil, masked, amounts, true)
	assert.Empty(t, problem)
	assert.Equal(t, said, sorted.Other)
	_, problem = Restore(nil, nil, "Call Mei Tan back at ⟨0⟩", amounts, false)
	assert.Equal(t, lost, problem)
}

// Four codes for one time of day read as four times of day (1.291.1).
func TestANumberACallSaysAgainIsTheSameNumberToTheAI(t *testing.T) {
	said := "Call you Wednesday at 8:15? 8:15, no problem. 15 people, basic 9,000, still 9,000."
	masked, amounts := Mask(said, true)
	assert.Equal(t, "Call you Wednesday at ⟨1⟩:⟨2⟩? ⟨1⟩:⟨2⟩, no problem. ⟨2⟩ people, basic ⟨3⟩, still ⟨3⟩.", masked)
	assert.Equal(t, []string{"8", "15", "9,000"}, amounts)
	sorted, problem := Restore(nil, nil, masked, amounts, true)
	assert.Empty(t, problem)
	assert.Equal(t, said, sorted.Other)

	masked, amounts = Mask(said, false)
	assert.Contains(t, masked, "basic ⟨6⟩, still ⟨7⟩", "a person's own notes: each has to come back")
	assert.Len(t, amounts, 7)
}

func TestTheLanguageIsEnglishUnlessChosen(t *testing.T) {
	for in, want := range map[string]string{"": "en", " MS ": "ms", "zh": "zh"} {
		got, ok := Language(in)
		assert.True(t, ok)
		assert.Equal(t, want, got)
	}
	_, ok := Language("fr")
	assert.False(t, ok)
}

func TestARecordingIsKnownByItsFirstBytes(t *testing.T) {
	assert.Equal(t, "audio/webm", AudioKind([]byte{0x1A, 0x45, 0xDF, 0xA3, 1}))
	assert.Equal(t, "audio/ogg", AudioKind([]byte("OggS....")))
	assert.Equal(t, "audio/mp4", AudioKind([]byte("\x00\x00\x00\x20ftypM4A ....")))
	assert.Equal(t, "audio/wav", AudioKind([]byte("RIFF\x00\x00\x00\x00WAVEfmt ")))
	assert.Equal(t, "audio/mpeg", AudioKind([]byte("ID3\x04....")))
	assert.Equal(t, "audio/flac", AudioKind([]byte("fLaC....")))
	assert.Empty(t, AudioKind([]byte("%PDF-1.7")))
}

func TestAnAmountSaidInWordsIsHiddenToo(t *testing.T) {
	for in, want := range map[string]struct {
		masked  string
		amounts []string
	}{
		"expects eight thousand two hundred ringgit":  {"expects ⟨1⟩ ringgit", []string{"eight thousand two hundred"}},
		"around nine and a half k, Nine-Thousand max": {"around ⟨1⟩, ⟨2⟩ max", []string{"nine and a half k", "Nine-Thousand"}},
		"gaji lapan ribu lima ratus, notis sebulan":   {"gaji ⟨1⟩, notis sebulan", []string{"lapan ribu lima ratus"}},
		"期望一万二，现在八千五":                                 {"期望⟨1⟩，现在⟨2⟩", []string{"一万二", "八千五"}},
		"RM 9 thousand":                               {"RM ⟨1⟩ ⟨2⟩", []string{"9", "thousand"}},
	} {
		masked, amounts := Mask(in, false)
		assert.Equal(t, want.masked, masked, in)
		assert.Equal(t, want.amounts, amounts, in)
	}
	for _, kept := range []string{"one month notice, two kids", "dua bulan notis", "我们一起去", "thousands of people"} {
		masked, amounts := Mask(kept, false)
		assert.Equal(t, kept, masked, "small numbers in words, and words that are not amounts, stay to read")
		assert.Empty(t, amounts)
	}
}

// The fast speech reader writes some numbers as they were said ("twenty
// six", "eight five"): without a thousand or k in them they reached the AI.
func TestANumberOfTenOrMoreSaidInWordsIsHidden(t *testing.T) {
	for in, want := range map[string]string{
		"asking twenty six, now eight five":                       "asking ⟨1⟩, now ⟨2⟩",
		"basic eight point five, max Fifteen":                     "basic ⟨1⟩, max ⟨2⟩",
		"between eighteen and twenty":                             "between ⟨1⟩",
		"gaji dua puluh lima, dulu lapan belas":                   "gaji ⟨1⟩, dulu ⟨2⟩",
		"lapan perpuluhan lima sebulan":                           "⟨1⟩ sebulan",
		"call me at zero one two three four five six seven eight": "call me at ⟨1⟩",
	} {
		masked, _ := Mask(in, false)
		assert.Equal(t, want, masked, in)
	}
	for _, kept := range []string{"two months", "two to three years", "one point of contact", "one and a half days", "nine to five", "tiga atau empat bulan"} {
		masked, amounts := Mask(kept, false)
		assert.Equal(t, kept, masked, "small ones stay to read")
		assert.Empty(t, amounts)
	}
}

// Malay and Chinese are said in English calls too, and written as said
// (1.261.0): what an amount is in them is hidden whole.
func TestAnAmountSaidInMalayOrChineseInAnEnglishCallIsHidden(t *testing.T) {
	for in, want := range map[string]string{
		"my gaji now lapan ribu lah, asking delapan ribu lima ratus": "my gaji now ⟨1⟩ lah, asking ⟨2⟩",
		"basic 八千, expecting 一万二 a month":                            "basic ⟨1⟩, expecting ⟨2⟩ a month",
		"now 兩千五百, last time 千五":                                     "now ⟨1⟩, last time ⟨2⟩",
		"about 三点五k, or 八 thousand":                                  "about ⟨1⟩, or ⟨2⟩",
		"薪水二十五, dulu lapan point five k":                             "薪水⟨1⟩, dulu ⟨2⟩",
		"我现在十几万, 要二十多万, last time 几千块":                               "我现在⟨1⟩, 要⟨2⟩, last time ⟨3⟩块",
	} {
		masked, _ := Mask(in, false)
		assert.Equal(t, want, masked, in)
	}
	for _, kept := range []string{"notis dua bulan, 三个月 also can", "一点点 only, 我们一起去", "万一 cannot, 千万不要", "几个月 notice, 几点 call you"} {
		masked, amounts := Mask(kept, false)
		assert.Equal(t, kept, masked, "small ones, and words that hold a numeral, stay to read")
		assert.Empty(t, amounts)
	}
}

func TestARecordedCallsShortNotesMayLeaveNumbersOut(t *testing.T) {
	_, amounts := Mask("we spoke 2 times; expects 9k", false)
	asked := []Section{{Key: "es", Label: "ES"}}
	sorted, problem := Restore(asked, []SortedText{{"es", "expects ⟨2⟩k"}}, "", amounts, false)
	assert.Empty(t, problem, "the small talk's number was left out: the call itself is kept whole")
	assert.Equal(t, []SortedText{{"es", "expects 9k"}}, sorted.Sections)
	_, problem = Restore(asked, []SortedText{{"es", "expects ⟨3⟩k"}}, "", amounts, false)
	assert.Equal(t, lost, problem, "a number the call did not have is never used")
}

func TestASalaryRangeOrDecimalSaidInWordsIsHiddenWhole(t *testing.T) {
	for in, want := range map[string][]string{
		"expecting eight to nine thousand":       {"eight to nine thousand"},
		"eight or nine k, now eight point two k": {"eight or nine k", "eight point two k"},
		"lapan hingga sembilan ribu":             {"lapan hingga sembilan ribu"},
	} {
		masked, amounts := Mask(in, false)
		assert.Equal(t, want, amounts, in)
		for _, word := range []string{"eight", "lapan"} {
			assert.NotContains(t, masked, word, "no part of the amount reaches the AI")
		}
	}
	for _, kept := range []string{"one to one, at this point", "two or three months"} {
		masked, _ := Mask(kept, false)
		assert.Equal(t, kept, masked, "not amounts: stay to read")
	}
}

// What the AI has written so far (1.291.0): parts in any order, each section's
// longest text kept, its numbers back; one with a number the notes did not have
// is left out, never shown with a gap.
func TestTheNotesSoFarGrowInWhateverOrderTheirPartsCome(t *testing.T) {
	_, amounts := Mask("now 8,500, asking 9.5k, notice 2 months", false)
	asked := []Section{{Key: "rfl", Label: "RFL"}, {Key: "cs", Label: "CS"}, {Key: "es", Label: "ES"}}
	so := SoFar(asked, Sorted{}, []SortedText{{"cs", "- Basic: RM ⟨1⟩\n- No bonus"}, {"rfl", "- No growth"}}, "", amounts)
	assert.Equal(t, []SortedText{{"rfl", "- No growth"}, {"cs", "- Basic: RM 8,500\n- No bonus"}}, so.Sections, "in the order asked")
	assert.Empty(t, so.Other)

	so = SoFar(asked, so, []SortedText{{"cs", "- Basic: RM ⟨1⟩"}, {"es", "- Asks ⟨2⟩k"}, {"made_up", "- Ignored"}}, "- Notice: ⟨3⟩ months", amounts)
	assert.Equal(t, []SortedText{{"rfl", "- No growth"}, {"cs", "- Basic: RM 8,500\n- No bonus"}, {"es", "- Asks 9.5k"}}, so.Sections,
		"an earlier part that comes late takes nothing away")
	assert.Equal(t, "- Notice: 2 months", so.Other)

	so = SoFar(asked, so, []SortedText{{"es", "- Asks ⟨2⟩k\n- At least ⟨7⟩k"}}, "- Notice: ⟨3⟩ months\n- Leads ⟨0⟩ people", amounts)
	assert.Equal(t, "- Asks 9.5k", so.Sections[2].Text, "a number nobody said is not shown")
	assert.Equal(t, "- Notice: 2 months", so.Other)
}
