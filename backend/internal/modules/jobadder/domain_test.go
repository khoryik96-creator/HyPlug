package jobadder

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Made-up records only.
const madeUp = `{"candidateId":7,  "firstName":"Aina","lastName":"Rahman",` +
	`"employment":{"current":{"position":"Finance Manager","employer":"Contoh & Co <MY>","salary":{"rateHigh":187654}},"ideal":{"position":"CFO"}},` +
	`"custom":[{"fieldName":"Expected package","value":"RM 15,000"},{"fieldName":"Notice","value":"1 month"}],"note":"aé"}`

func TestRawAtGivesTheValueByteForByte(t *testing.T) {
	doc := []byte(`{"items":[ {"a": 1,  "b":"x"} , {"c":[1, 2]} ],"items2":null}`)
	got, err := RawAt(doc, "/items/0")
	require.NoError(t, err)
	assert.Equal(t, `{"a": 1,  "b":"x"}`, string(got))
	got, err = RawAt(doc, "/items/1/c/1")
	require.NoError(t, err)
	assert.Equal(t, "2", string(got))
	got, err = RawAt(doc, "")
	require.NoError(t, err)
	assert.Equal(t, string(doc), string(got))
	for _, bad := range []string{"/items/2", "/nope", "items", "/items/0/a/b"} {
		_, err := RawAt(doc, bad)
		assert.Error(t, err, bad)
	}
}

func TestSplitPayTakesOutOnlyPayAndLeavesTheRestAsWritten(t *testing.T) {
	kept, pay, err := SplitPay([]byte(madeUp))
	require.NoError(t, err)
	require.Len(t, pay, 2)
	assert.Equal(t, []string{"employment", "current", "salary"}, pay[0].Path)
	assert.Equal(t, `{"rateHigh":187654}`, string(pay[0].Value))
	assert.Equal(t, []string{"custom", "0"}, pay[1].Path, "a custom field labelled as pay")
	assert.NotContains(t, string(kept), "187654")
	assert.NotContains(t, string(kept), "15,000")
	assert.Contains(t, string(kept), `"employer":"Contoh & Co <MY>"`, "not HTML-escaped")
	assert.Contains(t, string(kept), `"ideal":{"position":"CFO"}`, "untouched parts byte for byte")
	assert.Contains(t, string(kept), `"note":"aé"`, "a value is never re-encoded")
	assert.True(t, json.Valid(kept))

	same := `{"candidateId":9,  "firstName":"Chua"}`
	kept, pay, err = SplitPay([]byte(same))
	require.NoError(t, err)
	assert.Empty(t, pay)
	assert.Equal(t, same, string(kept), "a record without pay is kept exactly")

	assert.Equal(t, `[{"path":["employment","current","salary"],"value":{"rateHigh":187654}},`+
		`{"path":["custom","0"],"value":{"fieldName":"Expected package","value":"RM 15,000"}}]`, string(PayJSON(func() []PayField {
		_, p, _ := SplitPay([]byte(madeUp))
		return p
	}())))
}

func TestPayWordsAreReadFromCamelAndSnakeCase(t *testing.T) {
	for name, want := range map[string]bool{
		"salary": true, "expectedSalaryPer": true, "base_pay": true, "currentRate": true, "OTE": true, "feePercent": true,
		"position": false, "rating": false, "payee": false, "employer": false, "status": false, "paymentTerms": false,
	} {
		assert.Equal(t, want, isPay(name), name)
	}
}

func TestFieldsListEveryValueInOrder(t *testing.T) {
	fields, err := Fields([]byte(`{"a":"x  y","b":{"c":[1,true,null]},"d":{},"e":[]}`))
	require.NoError(t, err)
	assert.Equal(t, []Field{
		{[]string{"a"}, "x  y"}, {[]string{"b", "c", "0"}, "1"}, {[]string{"b", "c", "1"}, "true"}, {[]string{"b", "c", "2"}, "null"},
		{[]string{"d"}, "{}"}, {[]string{"e"}, "[]"},
	}, fields)
}

func TestReadPersonAndNote(t *testing.T) {
	p := ReadPerson([]byte(`{"firstName":"Aina","lastName":"Rahman","email":"A@x.test","mobile":"012","phone":"03",` +
		`"employment":{"current":{"position":"FM","employer":"Contoh"}},"social":{"linkedin":"linkedin.com/in/aina"},` +
		`"address":{"city":"Petaling Jaya","state":"Selangor"},"updatedAt":"2024-03-05T10:00:00"}`))
	assert.Equal(t, "Aina Rahman", p.FullName("7"))
	assert.Equal(t, "A@x.test", *p.Email, "as written")
	assert.Equal(t, "FM", *p.Title)
	assert.Equal(t, "Petaling Jaya, Selangor", *p.Place)
	assert.Equal(t, time.Date(2024, 3, 5, 10, 0, 0, 0, time.UTC), *p.LastActive)
	assert.Equal(t, "JobAdder 7", ReadPerson([]byte(`{}`)).FullName("7"))

	n := ReadNote([]byte(`{"type":{"name":"Interview"},"textPartial":"short","createdBy":{"userId":42},"createdAt":"2023-02-01T03:00:00Z"}`))
	assert.Equal(t, "Interview", *n.Kind)
	assert.Equal(t, "short", *n.Body)
	assert.Equal(t, "JobAdder user 42", *n.Author)
}

func TestLiveNotesSayWhereTheyCameFromAndSplitLongText(t *testing.T) {
	at := time.Date(2023, 2, 1, 3, 0, 0, 0, time.UTC)
	kind, author, subject, body := "Phone call", "Siti", "CFO role", "  exact\ntext  "
	notes := LiveNotes(Note{Kind: &kind, Author: &author, Subject: &subject, Body: &body, At: &at}, 2)
	require.Len(t, notes, 1)
	assert.Equal(t, "From JobAdder · Phone call · Siti · 1 Feb 2023\nCFO role\n(2 files kept on the JobAdder record)\n\n  exact\ntext  ", notes[0])

	long := strings.Repeat("é", 25000)
	notes = LiveNotes(Note{Body: &long}, 0)
	require.Len(t, notes, 3)
	var joined strings.Builder
	for i, n := range notes {
		assert.LessOrEqual(t, utf8.RuneCountInString(n), maxLiveNote)
		assert.Contains(t, n, "(part "+string(rune('1'+i))+" of 3)")
		joined.WriteString(n[strings.Index(n, "\n\n")+2:])
	}
	assert.Equal(t, long, joined.String(), "the whole text, in order")
}

// A note's subject, type or author as extracted can be of any length: the
// notes it becomes still hold its text (none too long, none lost).
func TestLiveNotesWithAHugeSubjectStillHoldTheirText(t *testing.T) {
	subject, kind, body := strings.Repeat("s", 20000), strings.Repeat("k", 5000), "Called about a made-up role."
	var notes []string
	require.NotPanics(t, func() { notes = LiveNotes(Note{Kind: &kind, Author: &kind, Subject: &subject, Body: &body}, 0) })
	require.Len(t, notes, 1)
	assert.LessOrEqual(t, utf8.RuneCountInString(notes[0]), maxLiveNote)
	assert.True(t, strings.HasSuffix(notes[0], "\n\n"+body), "the text whole")
	assert.Contains(t, notes[0], strings.Repeat("s", 100)+"…", "the subject cut, saying so")

	empty := ""
	require.Len(t, LiveNotes(Note{Subject: &subject, Body: &empty}, 0), 1, "a note of no text is still one note")
}

func TestPathsAndFileNames(t *testing.T) {
	ids, ok := PathIDs(routeCandidateFile, "/candidates/7/attachments/99?x=1")
	require.True(t, ok)
	assert.Equal(t, map[string]string{"candidateId": "7", "attach": "99"}, ids)
	_, ok = PathIDs(routeCandidateFile, "/candidates/7/attachments")
	assert.False(t, ok)
	assert.Equal(t, "candidates/7/attachments/99", SourceKey("/candidates/7/attachments/99?x=1"))
	long, other := "/candidates/7/attachments/"+strings.Repeat("9", 400), "/candidates/7/attachments/"+strings.Repeat("9", 399)+"8"
	assert.Equal(t, maxSourceKey, utf8.RuneCountInString(SourceKey(long)), "a long one as long as a key holds")
	assert.Equal(t, SourceKey(long), SourceKey(long+"?again=1"), "the same on every run")
	assert.NotEqual(t, SourceKey(long), SourceKey(other), "and no other path's")

	listed := Listed([]byte(`{"items":[{"attachmentId":98},{"attachmentId":99,"fileName":"../CV\u0007.pdf","type":"Resume"}]}`), "99")
	assert.Equal(t, "CV.pdf", FileName(listed, "", "99"), "no folders, no control characters")
	assert.Equal(t, "Resume", *FileKind(listed))
	assert.Equal(t, "From disposition.docx", FileName(nil, `attachment; filename="From disposition.docx"`, "99"))
	assert.Equal(t, "jobadder-file-99", FileName(nil, "", "99"))
}

func TestSearchTermsAndCVKinds(t *testing.T) {
	words, digits := SearchTerms("  Mei   100%_ ")
	assert.Equal(t, []string{"Mei", `100\%\_`}, words)
	assert.Empty(t, digits)
	words, digits = SearchTerms("+60 12-345 6701")
	assert.Empty(t, words)
	assert.Equal(t, "123456701", digits)
	_, digits = SearchTerms("2024")
	assert.Empty(t, digits, "a short number is a word")

	for kind, want := range map[string]bool{"Resume": true, "FormattedResume": true, "CV": true, "": true, "CoverLetter": false, "Visa": false} {
		k := kind
		assert.Equal(t, want, TakenAsCV(&k), kind)
	}
	assert.True(t, TakenAsCV(nil))
}

func TestTheNotesALongNoteBecomesKeepItsDateAndOrder(t *testing.T) {
	assert.Nil(t, PartWritten(nil, 0), "no date in JobAdder: today's")
	at := time.Date(2023, 2, 1, 3, 0, 0, 0, time.UTC)
	assert.Equal(t, at, *PartWritten(&at, 0))
	assert.Equal(t, at.Add(2*time.Millisecond), *PartWritten(&at, 2), "each later part a moment later, so they stay in order")
}
