package meaning_test

import (
	"math"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/meaning"
)

func ptr[T any](v T) *T { return &v }

// The weights are measured by ai/tests/test_meaning_bench.py, which ranks
// with the same numbers: these pin them, so changing one is deliberate.
func TestTheWeightsAreTheOnesTheBenchMeasured(t *testing.T) {
	t.Parallel()
	role := []meaning.RoleSim{{Title: "Recruiter", Now: true, Field: 0.8, Work: 0.6}}
	e := meaning.Evidence{Roles: role, PassageWhole: 0.5, PassageContext: 0.4, Profile: 0.3, Words: 1}
	cases := []struct {
		name string
		q    meaning.Query
		want float64
	}{
		{"a title", meaning.Query{HasRole: true}, 0.7*0.8 + 0.3*0.3 + 0.06},
		{"a title and more", meaning.Query{HasRole: true, HasContext: true}, 0.45*0.8 + 0.35*0.4 + 0.2*0.3 + 0.06},
		{"work, read as its family", meaning.Query{HasRole: true, Describes: true}, 0.5*0.5 + 0.5*0.8 + 0.06},
		{"work, no family", meaning.Query{Describes: true}, 0.75*0.5 + 0.25*0.3 + 0.06},
		{"a tool or code", meaning.Query{HasRole: true, Exact: true}, 0.7*0.8 + 0.3*0.3 + 0.25},
	}
	for _, c := range cases {
		assert.InDelta(t, c.want, meaning.Score(c.q, e, 2026).Score, 1e-9, c.name)
	}
	job := meaning.Evidence{Roles: role, Profile: 0.3, Needs: []float64{0.9, 0.6}}
	got := meaning.Score(meaning.Query{HasRole: true, Needs: 3}, job, 2026)
	assert.InDelta(t, 0.45*0.8+0.35*(0.9+0.6)/3+0.2*0.3, got.Score, 1e-9, "a need their CV says nothing about counts as unmet")
	got = meaning.Score(meaning.Query{HasRole: true, Needs: 3, BestMet: 0.5}, job, 2026)
	assert.InDelta(t, 0.45*0.8+0.35*(0.9+0.6)/3+0.2*0.3, got.Score, 1e-9, "their CV meets the needs as well as the best: the title counts in full")
}

// A model's scores are put on the scale Strong, Good and Shown were set on
// (all-MiniLM-L6-v2's): mdbr-leaf-ir's scores sit higher and closer
// together, so they are stretched; the order stays the same.
func TestAModelsScoresArePutOnTheScaleTheRulesWereSetOn(t *testing.T) {
	t.Parallel()
	assert.Equal(t, meaning.Scale{Times: 1}, meaning.ScaleOf("all-MiniLM-L6-v2@1110a243/r6"))
	assert.Equal(t, meaning.Scale{Times: 1}, meaning.ScaleOf(""), "a model not measured: as it is")
	leaf := meaning.ScaleOf("mdbr-leaf-ir@4262131b/r6")
	assert.Equal(t, meaning.Scale{Times: 1.5, Plus: -0.19}, leaf)
	assert.Equal(t, leaf, meaning.ScaleOf("mdbr-leaf-ir@4262131b/r7"), "whatever its reading rules")
	e := meaning.Evidence{Roles: []meaning.RoleSim{{Title: "Recruiter", Now: true, Field: 0.65, Work: 0.3}}, Profile: 0.6, Read: true}
	q := meaning.Query{HasRole: true}
	raw := meaning.Score(q, e, 2026)
	q.Scale = leaf
	got := meaning.Score(q, e, 2026)
	assert.InDelta(t, 0.7*0.65+0.3*0.6, raw.Score, 1e-9)
	assert.InDelta(t, 1.5*raw.Score-0.19, got.Score, 1e-9)
	assert.Equal(t, "good", raw.Strength())
	assert.Equal(t, "strong", got.Strength(), "a right answer of mdbr-leaf-ir's says what all-MiniLM-L6-v2's did")
	weaker := e
	weaker.Roles = []meaning.RoleSim{{Title: "Recruiter", Now: true, Field: 0.6, Work: 0.3}}
	assert.Less(t, meaning.Score(q, weaker, 2026).Score, got.Score, "the order stays the same")
	// Someone the model has not read (a new model reading everyone again) has
	// no score of its to put on its scale: their CV naming the search's code
	// alone is not shown as a match by meaning.
	unread := meaning.Score(meaning.Query{HasRole: true, Exact: true, Scale: leaf}, meaning.Evidence{Words: 1}, 2026)
	assert.InDelta(t, 0.25, unread.Score, 1e-9)
	assert.Less(t, unread.Score, meaning.Shown)
}

func TestATitleCountsOnlyAsFarAsTheCVsWorkBacksItUp(t *testing.T) {
	t.Parallel()
	q := meaning.Query{HasRole: true, Needs: 3}
	// "DevSecOps Engineer", patching on-premise servers: the title, not the work.
	titleOnly := meaning.Evidence{Roles: []meaning.RoleSim{{Title: "DevSecOps Engineer", Now: true, Field: 0.97}}, Profile: 0.67, Needs: []float64{0.3, 0.25, 0.28}}
	// "Platform Reliability Lead - Trust", running the pipeline security the job asks for.
	theWork := meaning.Evidence{Roles: []meaning.RoleSim{{Title: "Platform Reliability Lead - Trust", Now: true, Field: 0.44}}, Profile: 0.64, Needs: []float64{0.5, 0.48, 0.47}}
	q.BestMet = math.Max(meaning.NeedsMet(q, titleOnly), meaning.NeedsMet(q, theWork))
	assert.Greater(t, meaning.Score(q, theWork, 2026).Score, meaning.Score(q, titleOnly, 2026).Score, "the work beats the title")

	assert.InDelta(t, 1, meaning.Backing(0.5, 0.5), 1e-9, "the best backs their title in full")
	assert.InDelta(t, 1, meaning.Backing(0.46, 0.5), 1e-9, "from 90% of the best, in full")
	assert.InDelta(t, 0.5, meaning.Backing(0.1, 0.5), 1e-9, "a CV far from the job's work: the title counts for half")
	assert.InDelta(t, 1, meaning.Backing(0.1, 0), 1e-9, "nothing to compare with: the title counts in full")
	assert.Less(t, meaning.Backing(0.36, 0.5), 1.0)
}

func TestTheNewestTitleAtTheLevelAskedForCountsMost(t *testing.T) {
	t.Parallel()
	assert.InDelta(t, 1, meaning.Recency(meaning.RoleSim{Now: true}, 2026), 1e-9, "their job now")
	assert.InDelta(t, 0.85, meaning.Recency(meaning.RoleSim{EndYear: ptr(2023)}, 2026), 1e-9)
	assert.InDelta(t, 0.55, meaning.Recency(meaning.RoleSim{EndYear: ptr(2005)}, 2026), 1e-9, "never below: it is still their experience")
	assert.InDelta(t, 1, meaning.LevelFit(ptr(5), ptr(5)), 1e-9)
	assert.InDelta(t, 0.94, meaning.LevelFit(ptr(5), ptr(3)), 1e-9)
	assert.InDelta(t, 0.91, meaning.LevelFit(ptr(7), ptr(0)), 1e-9, "at most three levels count")
	assert.InDelta(t, 1, meaning.LevelFit(nil, ptr(3)), 1e-9, "no level asked for")

	// A recruiter ten years ago, a sales director now: the recruiter title counts less.
	q := meaning.Query{HasRole: true, Level: ptr(2)}
	was := meaning.Score(q, meaning.Evidence{Roles: []meaning.RoleSim{
		{Title: "Sales Director", Now: true, Field: 0.3, Work: 0.3},
		{Title: "Recruitment Consultant", Field: 0.9, Work: 0.9, EndYear: ptr(2013), Level: ptr(2)},
	}}, 2026)
	now := meaning.Score(q, meaning.Evidence{Roles: []meaning.RoleSim{{Title: "Recruiter", Now: true, Field: 0.9, Work: 0.9, Level: ptr(2)}}}, 2026)
	assert.Equal(t, "Recruitment Consultant", was.Role.Title, "why: the title that matched")
	assert.Less(t, was.Score, now.Score)
}

// A title "ending" after this year (a contract's end date, or a year typed
// wrong) counts as their job now, never more; a past job whose dates are
// not known counts as a few years ago, not as their job now.
func TestATitleNeverCountsForMoreThanTheirJobNow(t *testing.T) {
	t.Parallel()
	for _, end := range []int{2026, 2027, 2062, 2100} {
		assert.InDelta(t, 1, meaning.Recency(meaning.RoleSim{EndYear: ptr(end)}, 2026), 1e-9, "ends %d", end)
	}
	q := meaning.Query{HasRole: true}
	typo := meaning.Score(q, meaning.Evidence{Roles: []meaning.RoleSim{{Title: "Recruiter", EndYear: ptr(2062), Field: 0.55, Work: 0.55}}}, 2026)
	assert.InDelta(t, 0.7*0.55, typo.Score, 1e-9)
	assert.Equal(t, "possible", meaning.Strength(typo.Score), "not strong because of a year typed wrong")

	undated := meaning.RoleSim{Title: "Recruitment Consultant", Field: 0.9, Work: 0.9}
	assert.InDelta(t, 0.8, meaning.Recency(undated, 2026), 1e-9)
	assert.Equal(t, "earlier", meaning.When(undated))
	now := meaning.RoleSim{Title: "Recruiter", Now: true, Field: 0.9, Work: 0.9}
	assert.Less(t, meaning.Score(q, meaning.Evidence{Roles: []meaning.RoleSim{undated}}, 2026).Score,
		meaning.Score(q, meaning.Evidence{Roles: []meaning.RoleSim{now}}, 2026).Score)
}

// An Account Executive who sells is not an Accounts Executive, however close
// the words: a best title in another field (neither the one asked for nor a
// neighbour of it) counts for less; a neighbour or an unknown field does not.
func TestABestTitleInAnotherFieldCountsForLess(t *testing.T) {
	t.Parallel()
	q := meaning.Query{HasRole: true, Family: "accounting", Near: []string{"finance management", "audit"}}
	in := func(family *string) meaning.Evidence {
		return meaning.Evidence{Roles: []meaning.RoleSim{{Title: "Account Executive", Family: family, Now: true, Field: 0.7, Work: 0.5}}, Profile: 0.5, SameRules: true}
	}
	same := meaning.Score(q, in(ptr("accounting")), 2026)
	assert.InDelta(t, 0.7*0.7+0.3*0.5, same.Score, 1e-9)
	assert.Equal(t, "good", meaning.Strength(same.Score))
	assert.False(t, same.AnotherField)
	other := meaning.Score(q, in(ptr("sales")), 2026)
	assert.InDelta(t, 0.75*same.Score, other.Score, 1e-9)
	assert.True(t, other.AnotherField)
	assert.Equal(t, "possible", meaning.Strength(other.Score), "a good match by its words, possible in another field")
	assert.Equal(t, "good", same.Strength())
	near := meaning.Evidence{Roles: []meaning.RoleSim{{Title: "Account Executive", Family: ptr("sales"), Now: true, Field: 0.95}},
		Profile: 0.9, SameRules: true, Read: true}
	close := meaning.Score(q, near, 2026)
	assert.Equal(t, "possible", close.Strength(), "however close the words, at most a possible match in another field")
	assert.Less(t, close.Score, meaning.Good, "so never ranked above a good match in the field asked for")
	assert.Less(t, close.Score, same.Score)
	scaled := q
	scaled.Scale = meaning.ScaleOf("mdbr-leaf-ir@4262131b/r6")
	assert.Less(t, meaning.Score(scaled, near, 2026).Score, meaning.Good, "on any model's scale")
	for _, kept := range []*string{ptr("finance management"), ptr(""), nil} {
		assert.InDelta(t, same.Score, meaning.Score(q, in(kept), 2026).Score, 1e-9, "a neighbour, or a field not known")
	}
	assert.InDelta(t, same.Score, meaning.Score(meaning.Query{HasRole: true}, in(ptr("sales")), 2026).Score, 1e-9,
		"a search with no field asks for none")
	olderRules := in(ptr("sap finance"))
	olderRules.SameRules = false
	assert.InDelta(t, same.Score, meaning.Score(q, olderRules, 2026).Score, 1e-9,
		"read by older rules (being read again): their family may be named otherwise")

	// Their CV naming a tool asked for still counts, up to a possible match.
	exact := q
	exact.Exact = true
	withWords := in(ptr("sales"))
	withWords.Words = 1
	named := meaning.Score(exact, withWords, 2026)
	assert.Greater(t, named.Score, other.Score)
	assert.Equal(t, "possible", meaning.Strength(named.Score))
	weak := in(ptr("sales"))
	weak.Roles[0].Field, weak.Profile = 0.4, 0.3
	weakOther := meaning.Score(meaning.Query{HasRole: true, Family: "accounting"}, weak, 2026)
	weak.Words = 1
	assert.InDelta(t, weakOther.Score+0.06, meaning.Score(meaning.Query{HasRole: true, Family: "accounting"}, weak, 2026).Score, 1e-9, "in full below that")

	// Their own title in the field asked for wins over a newer one outside it.
	moved := meaning.Evidence{Roles: []meaning.RoleSim{
		{Title: "Sales Director", Family: ptr("sales"), Now: true, Field: 0.45, Work: 0.45},
		{Title: "Accountant", Family: ptr("accounting"), Field: 0.9, Work: 0.9, EndYear: ptr(2022)},
	}, SameRules: true}
	got := meaning.Score(q, moved, 2026)
	assert.Equal(t, "Accountant", got.Role.Title)
	assert.False(t, got.AnotherField)
}

func TestWhyAndStrengthAreSaidInWords(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "strong", meaning.Strength(0.7))
	assert.Equal(t, "good", meaning.Strength(0.55))
	assert.Equal(t, "possible", meaning.Strength(0.4))
	assert.Equal(t, "now", meaning.When(meaning.RoleSim{Now: true}))
	assert.Equal(t, "until 2019", meaning.When(meaning.RoleSim{EndYear: ptr(2019)}))
	assert.Equal(t, "earlier", meaning.When(meaning.RoleSim{}))
	assert.Equal(t, []string{"SAP", "S/4HANA"}, meaning.WordsIn("led [[SAP]] [[S/4HANA]] go-live and [[sap]] support"))
}

func TestASearchesOwnWordsLeaveOutWhatEverySearchSays(t *testing.T) {
	t.Parallel()
	assert.Equal(t, []string{"headhunter", "finance"}, meaning.SearchWords("senior headhunter for finance roles"))
	assert.Equal(t, []string{"S/4HANA", "C++", "ISO", "9001"}, meaning.SearchWords("S/4HANA, C++ and ISO 9001"))
	assert.Empty(t, meaning.SearchWords("someone who has experience"))
}

// The CV search keeps a CV with two of the words, or one that counts 2.5: a
// search's only word, or a code, is found on its own ("ACCA", "S/4HANA").
func TestOneWordOrACodeIsFoundInCVsOnItsOwn(t *testing.T) {
	t.Parallel()
	assert.Equal(t, []meaning.Term{{Text: "ACCA", Weight: 2.5}}, meaning.SearchTerms("ACCA"))
	assert.Equal(t, []meaning.Term{{Text: "accountant", Weight: 2.5}}, meaning.SearchTerms("senior accountant"), "the only word left")
	assert.Equal(t, []meaning.Term{{Text: "S/4HANA", Weight: 2.5}, {Text: "finance", Weight: 1}, {Text: "C++", Weight: 2.5}},
		meaning.SearchTerms("S/4HANA finance C++"))
	assert.Equal(t, []meaning.Term{{Text: "talent", Weight: 1}, {Text: "acquisition", Weight: 1}}, meaning.SearchTerms("talent acquisition"))
	assert.Empty(t, meaning.SearchTerms("someone who has experience"))
}

// Vectors of the same model are compared (reading rules aside); those of another model never are.
func TestTheSameModelWhateverItsReadingRules(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "all-MiniLM-L6-v2@1110a243", meaning.Space("all-MiniLM-L6-v2@1110a243/r5"))
	assert.Equal(t, meaning.Space("all-MiniLM-L6-v2@1110a243/r5"), meaning.Space("all-MiniLM-L6-v2@1110a243/r6"))
	assert.NotEqual(t, meaning.Space("all-MiniLM-L6-v2@1110a243/r6"), meaning.Space("e5-small@0123abcd/r6"))
	assert.Equal(t, "stand-in", meaning.Space("stand-in"))
}

func TestTheSameWordsAreReadOnceAndAChangedCandidateAgain(t *testing.T) {
	t.Parallel()
	const model = "all-MiniLM-L6-v2@1110a243/r3"
	assert.Equal(t, meaning.QueryHash(model, "", "Talent  Acquisition "), meaning.QueryHash(model, "", "talent acquisition"))
	assert.NotEqual(t, meaning.QueryHash(model, "", "recruiter"), meaning.QueryHash(model, "Recruiter", ""), "a job is not a search")
	assert.NotEqual(t, meaning.QueryHash(model, "", "recruiter"), meaning.QueryHash("all-MiniLM-L6-v2@1110a243/r4", "", "recruiter"),
		"new reading rules read the words again")

	src := meaning.Source{CandidateID: "cand_1", CurrentTitle: "Accountant", CV: &meaning.CVKey{DocumentID: "doc_1", Version: "2026-11-01T10:00:00Z"}}
	same := src
	assert.Equal(t, meaning.Fingerprint(src), meaning.Fingerprint(same))
	newCV := src
	newCV.CV = &meaning.CVKey{DocumentID: "doc_2", Version: "2026-11-01T10:00:00Z"}
	edited := src
	edited.CV = &meaning.CVKey{DocumentID: "doc_1", Version: "2026-11-20T09:30:00Z"} // read again
	promoted := src
	promoted.Work = []meaning.Work{{Title: "Senior Accountant", Current: true}}
	for _, changed := range []meaning.Source{newCV, edited, promoted} {
		assert.NotEqual(t, meaning.Fingerprint(src), meaning.Fingerprint(changed))
	}
}
