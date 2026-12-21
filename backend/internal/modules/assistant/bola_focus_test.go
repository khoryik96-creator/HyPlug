package assistant

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
)

func readOf(ids ...string) *Read {
	r := &Read{}
	for _, id := range ids {
		r.People = append(r.People, ReadPerson{Candidate: Candidate{ID: id}})
	}
	return r
}

func TestNextFocusRollsTheCandidatesNewestFirst(t *testing.T) {
	f := NextFocus(Focus{Candidates: []string{arif, cara}}, true, Question{}, readOf(mei, cara), nil, nil, Refer{}, false)
	assert.Equal(t, []string{mei, cara, arif}, f.Candidates, "newest first, no duplicates, at most 3")
	f = NextFocus(Focus{Candidates: []string{arif, cara}}, true, Question{}, readOf(mei, dana), nil, nil, Refer{Primary: dana}, false)
	assert.Equal(t, []string{dana, mei, arif}, f.Candidates, "the one meant first")
	named := readOf(mei, dana)
	named.Named = true
	f = NextFocus(Focus{Candidates: []string{arif}}, true, Question{OnPage: dana}, named, nil, nil, Refer{Primary: dana, Weak: true}, false)
	assert.Equal(t, []string{mei, dana, arif}, f.Candidates, "a question naming Mei, asked on Dana's page, is about Mei")
	assert.Equal(t, dana, f.Page)
}

func TestNextFocusSetsThePageOnlyWhenItsCandidateChanges(t *testing.T) {
	drop := NextFocus(Focus{}, true, Question{OnPage: dana, Dropped: true}, readOf(dana), nil, nil, Refer{Primary: dana}, false)
	assert.Equal(t, focusDrop, drop.By)
	assert.Empty(t, drop.Page, "a drop is not the page open")
	assert.Equal(t, &FocusRecord{Kind: "candidate", ID: dana}, drop.Dropped)

	follow := NextFocus(drop, true, Question{OnPage: arif}, readOf(dana, arif), nil, nil, Refer{Primary: dana}, false)
	assert.Empty(t, follow.By, "the first follow-up after a drop")
	assert.Equal(t, arif, follow.Page, "learns the page open")

	again := NextFocus(follow, true, Question{OnPage: cara}, readOf(dana), nil, nil, Refer{Primary: dana}, false)
	assert.Equal(t, arif, again.Page, "the same candidate: the page stays")

	moved := NextFocus(follow, true, Question{OnPage: cara}, readOf(cara), nil, nil, Refer{Primary: cara}, false)
	assert.Equal(t, cara, moved.Page)

	redrop := NextFocus(follow, true, Question{OnPage: dana, Dropped: true}, readOf(dana), nil, nil, Refer{Primary: dana}, false)
	assert.Equal(t, focusDrop, redrop.By, "dropped again while already the chat's candidate: a drop again")
	assert.Empty(t, redrop.Page)

	owl := NextFocus(drop, true, Question{}, readOf(dana), nil, nil, Refer{Primary: dana}, true)
	assert.Equal(t, focusDrop, owl.By, "an Owl page turn never learns a page")
	assert.Empty(t, owl.Page)
	owlNew := NextFocus(drop, true, Question{}, readOf(arif), nil, nil, Refer{}, true)
	assert.Empty(t, owlNew.Page)
}

func TestNextFocusKeepsTheDropUntilTheNext(t *testing.T) {
	f := NextFocus(Focus{}, true, Question{OnPage: dana, Document: "doc_1", Dropped: true}, readOf(dana), nil, nil, Refer{Primary: dana, Document: "doc_1", DocumentOf: dana}, false)
	assert.Equal(t, &FocusRecord{Kind: "document", ID: "doc_1", Of: dana}, f.Dropped)
	assert.Equal(t, "doc_1", f.Document)
	for range 25 {
		f = NextFocus(f, true, Question{}, nil, nil, nil, Refer{}, false)
	}
	assert.Equal(t, &FocusRecord{Kind: "document", ID: "doc_1", Of: dana}, f.Dropped, "kept through 25 questions")
	f = NextFocus(f, true, Question{Screen: &Screen{Type: ScreenJob, ID: "jo_1"}, Dropped: true}, nil, &Screen{Type: ScreenJob, ID: "jo_1"}, &OnScreen{Type: ScreenJob}, Refer{}, false)
	assert.Equal(t, &FocusRecord{Kind: ScreenJob, ID: "jo_1"}, f.Dropped, "replaced by a new drop")
}

func TestNextFocusDropsTheCVOnceItsCandidateGoes(t *testing.T) {
	f := Focus{Candidates: []string{dana}, Document: "doc_1", DocumentOf: dana}
	f = NextFocus(f, true, Question{}, readOf(arif, cara), nil, nil, Refer{}, false)
	assert.Equal(t, "doc_1", f.Document, "still in c")
	f = NextFocus(f, true, Question{}, readOf(mei), nil, nil, Refer{}, false)
	assert.Empty(t, f.Document, "gone from c")
	assert.Empty(t, f.DocumentOf)
}

func TestNextFocusRemembersOnlyAScreenRecordRead(t *testing.T) {
	job := &Screen{Type: ScreenJob, ID: "jo_1"}
	assert.Nil(t, NextFocus(Focus{}, true, Question{}, nil, job, nil, Refer{}, false).Screen, "not read")
	assert.Nil(t, NextFocus(Focus{}, true, Question{}, nil, job, &OnScreen{NotRead: true}, Refer{}, false).Screen, "one they may not see")
	assert.Equal(t, &FocusRecord{Kind: ScreenJob, ID: "jo_1"}, NextFocus(Focus{}, true, Question{}, nil, job, &OnScreen{Type: ScreenJob}, Refer{}, false).Screen)
}

func TestNextFocusFromAStaleOneKeepsOnlyTheDrop(t *testing.T) {
	stale := Focus{Candidates: []string{arif}, Page: arif, Document: "doc_1", DocumentOf: arif, Screen: &FocusRecord{Kind: ScreenJob, ID: "jo_1"}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}
	assert.Equal(t, Focus{Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, NextFocus(stale, false, Question{}, nil, nil, nil, Refer{}, false))
}

func TestFocusFitsItsColumn(t *testing.T) {
	id := func(prefix string) string { return prefix + strings.Repeat("z", 36) }
	f := NextFocus(Focus{Candidates: []string{id("cand_"), "cand_" + strings.Repeat("y", 36)}, Screen: &FocusRecord{Kind: ScreenContact, ID: id("cont_")}},
		true, Question{OnPage: "cand_" + strings.Repeat("x", 36), Document: id("doc_"), Dropped: true},
		readOf("cand_"+strings.Repeat("x", 36)), nil, nil, Refer{Primary: "cand_" + strings.Repeat("x", 36), Document: id("doc_"), DocumentOf: "cand_" + strings.Repeat("x", 36)}, false)
	require.Len(t, f.Candidates, 3)
	assert.LessOrEqual(t, len(marshalFocus(f)), focusMax)
	assert.Equal(t, "{}", string(marshalFocus(Focus{})))
}

func TestLastFocusReadsTheNewestValidOne(t *testing.T) {
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	row := func(focus string, age time.Duration) store.ChatFocusRow {
		return store.ChatFocusRow{Focus: []byte(focus), CreatedAt: now.Add(-age)}
	}
	good, _ := json.Marshal(Focus{Candidates: []string{dana, "usr_01abc"}, Screen: &FocusRecord{Kind: ScreenJob, ID: "cand_x"}})
	f, fresh := LastFocus([]store.ChatFocusRow{row("{", time.Minute), row("{}", 2*time.Minute), row(string(good), time.Hour)}, now)
	assert.True(t, fresh)
	assert.Equal(t, []string{dana}, f.Candidates, "a malformed one skipped, a wrong prefix dropped")
	assert.Nil(t, f.Screen, "a candidate's id as a job's")
	_, fresh = LastFocus([]store.ChatFocusRow{row(string(good), 25*time.Hour)}, now)
	assert.False(t, fresh, "older than a day")
	f, _ = LastFocus(nil, now)
	assert.Equal(t, Focus{}, f)
}

func TestDroppedIDIsTheRecordDropped(t *testing.T) {
	assert.Nil(t, droppedID(Question{OnPage: dana}))
	assert.Equal(t, "doc_1", *droppedID(Question{OnPage: dana, Document: "doc_1", Dropped: true}))
	assert.Equal(t, dana, *droppedID(Question{OnPage: dana, Dropped: true}))
	assert.Equal(t, "comp_1", *droppedID(Question{Screen: &Screen{Type: ScreenCompany, ID: "comp_1"}, Dropped: true}))
}

// A drop is remembered 30 days from when it was dropped, not from the last
// answer that carried it: carrying it on never keeps it longer.
func TestLastFocusForgetsADropThirtyDaysAfterItWasDropped(t *testing.T) {
	now := time.Date(2026, 12, 20, 12, 0, 0, 0, time.UTC)
	row := func(f Focus, age time.Duration) store.ChatFocusRow {
		return store.ChatFocusRow{Focus: marshalFocus(f), CreatedAt: now.Add(-age)}
	}
	dropped := NextFocus(Focus{}, true, Question{OnPage: dana, Dropped: true}, readOf(dana), nil, nil, Refer{Primary: dana}, false)
	assert.Zero(t, dropped.DroppedAt, "the answer that dropped it dates it")
	f, _ := LastFocus([]store.ChatFocusRow{row(dropped, 29*24*time.Hour)}, now)
	require.NotNil(t, f.Dropped, "29 days after the drop")
	assert.Equal(t, now.Add(-29*24*time.Hour).Unix(), f.DroppedAt)

	carried := NextFocus(f, false, Question{}, nil, nil, nil, Refer{}, false) // asked again on day 29: carried on
	assert.Equal(t, f.DroppedAt, carried.DroppedAt, "carrying keeps when it was dropped")
	later := now.Add(2 * 24 * time.Hour) // day 31 after the drop, a day after the carrying answer
	got, _ := LastFocus([]store.ChatFocusRow{{Focus: marshalFocus(carried), CreatedAt: now}}, later)
	assert.Nil(t, got.Dropped, "forgotten 30 days after the drop")
	assert.Equal(t, Focus{}, got)
}

func TestNextFocusMarksAContactDroppedForHer(t *testing.T) {
	contact := &Screen{Type: ScreenContact, ID: "cont_1"}
	on := &OnScreen{Type: ScreenContact}
	f := NextFocus(Focus{Candidates: []string{dana}}, true, Question{Screen: contact, Dropped: true}, readOf(), contact, on, Refer{}, false)
	assert.Equal(t, focusRecord, f.By, "a contact dropped: the next \"her\" is that contact")
	assert.Equal(t, []string{dana}, f.Candidates, "the chat's candidate is still remembered")
	ref := Resolve("when did we last call her?", f, true, Question{}, false)
	kept := NextFocus(f, true, Question{}, readOf(), ref.Screen, on, ref, false)
	assert.Equal(t, focusRecord, kept.By, "\"her\" meant the contact: so may the next one")
	asked := NextFocus(kept, true, Question{}, readOf(dana), nil, nil, Refer{Primary: dana}, false)
	assert.Empty(t, asked.By, "a candidate asked about again: \"her\" is the candidate")
	assert.Empty(t, Focus{Candidates: []string{dana}, By: focusRecord}.valid().By, "no contact dropped: no mark")
	job := &Screen{Type: ScreenJob, ID: "jo_1"}
	assert.Empty(t, NextFocus(Focus{Candidates: []string{dana}}, true, Question{Screen: job, Dropped: true}, readOf(), job, &OnScreen{Type: ScreenJob}, Refer{}, false).By,
		"a job dropped: \"is she a fit for it?\" is still the chat's candidate")
	company := &Screen{Type: ScreenCompany, ID: "comp_1"}
	assert.Empty(t, NextFocus(Focus{Candidates: []string{dana}}, true, Question{Screen: company, Dropped: true}, readOf(), company, &OnScreen{Type: ScreenCompany}, Refer{}, false).By,
		"a company dropped: a company is never \"she\"")
	assert.Empty(t, Focus{Candidates: []string{dana}, By: focusRecord, Dropped: &FocusRecord{Kind: ScreenCompany, ID: "comp_1"}}.valid().By, "nor kept as one")
}

func TestNextFocusPutsTheOneDroppedFirstWhenNoOneElseIsMeant(t *testing.T) {
	ref := Resolve("is the one I dropped a fit?", Focus{Candidates: []string{arif}, Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, true, Question{}, false)
	f := NextFocus(Focus{Candidates: []string{arif}}, true, Question{}, readOf(arif, dana), nil, nil, ref, false)
	assert.Equal(t, []string{dana, arif}, f.Candidates, "the next \"her\" is the one dropped")
}
