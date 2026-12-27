package jobadder

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func application(status, more string) Application {
	return ReadApplication([]byte(`{"applicationId":1,"candidate":{"candidateId":7},"job":{"jobId":70,"jobTitle":"Driver","company":{"companyId":5,"name":"Contoh"}},"status":{` +
		status + `}` + more + `}`))
}

// The agency's own steps go where its owner put them, whatever JobAdder says
// of them besides.
func TestJobAddersStepsAreReadIntoHyPlugsStages(t *testing.T) {
	t.Parallel()
	for _, s := range ApplicationSteps() {
		a := application(`"name":"`+strings.ToUpper(s.Label)+`","active":false`, "")
		assert.Equal(t, [3]string{s.Stage, strings.ToUpper(s.Label), ""}, [3]string{a.Stage, a.Step, a.Note}, s.Label)
	}
	for name, stage := range map[string]string{"To Be Rejected": "rejected", "Offer Rejected": "rejected", "Unsuccessful": "rejected",
		"Unsuccessful - Visa": "rejected", "Unsuccessful - Skills": "rejected", "Unsuccessful - Good candidate": "rejected", "Withdrew application": "withdrawn"} {
		a := application(`"name":"`+name+`","active":false,"workflow":{"stage":"Client Interview"}`, "")
		assert.Equal(t, [3]string{stage, "", name}, [3]string{a.Stage, a.Step, a.Note}, "closed, and why in JobAdder's words")
	}
}

// One JobAdder names otherwise goes by its words, else by what it says of it.
func TestAStatusOfAnotherNameIsReadByItsWords(t *testing.T) {
	t.Parallel()
	for status, stage := range map[string]string{
		`"name":"Phone screening","active":true`:                                     "screening",
		`"name":"2nd round","active":true,"workflow":{"stage":"Client Interview"}`:   "interview",
		`"name":"CV submitted to client","active":true`:                              "submitted",
		`"name":"Offer extended","active":true`:                                      "offer",
		`"name":"Joined","active":false,"workflow":{"stage":"Filled by Us"}`:         "placed",
		`"name":"Job closed","active":false,"workflow":{"stage":"Filled by Client"}`: "rejected",
		`"name":"Not suitable","active":false,"rejected":true`:                       "rejected",
		`"name":"Candidate withdrawn","active":false,"rejected":true`:                "withdrawn",
		`"name":"Fresh","active":true,"default":true`:                                "applied",
		`"name":"KIV","active":true`:                                                 "screening",
		`"name":"KIV"`:                                                               "screening",
		`"name":"Applied","active":false,"rejected":true`:                            "rejected",
	} {
		assert.Equal(t, stage, application(status, "").Stage, status)
	}
}

func TestWhereAnApplicationCameFrom(t *testing.T) {
	t.Parallel()
	for more, want := range map[string]string{
		`,"manual":true,"source":"LinkedIn"`:                            "",
		`,"manual":false,"source":"LinkedIn- applicants"`:               "linkedin",
		`,"manual":false,"source":"SEEK"`:                               "jobstreet",
		`,"manual":false,"source":"Company website","jobAd":{"adId":1}`: "other",
		`,"manual":false,"source":"Database"`:                           "",
		`,"source":"Employee referral"`:                                 "referral",
	} {
		assert.Equal(t, want, ptr(application(`"name":"Applied"`, more).Channel), more)
	}
}

func TestAnApplicationIsDatedAsInJobAdder(t *testing.T) {
	t.Parallel()
	in := application(`"name":"Offered"`, `,"createdAt":"2023-02-01T03:00:00Z","updatedAt":"2023-03-05T03:00:00Z"`).in("job", "cand")
	assert.Equal(t, "2023-02-01 2023-03-05", in.AddedAt.Format("2006-01-02")+" "+in.StageAt.Format("2006-01-02"))
	for _, dates := range []string{"", `,"updatedAt":"2023-03-05T03:00:00Z"`, `,"createdAt":"2023-02-01T03:00:00Z","updatedAt":"2023-01-01T03:00:00Z"`,
		`,"createdAt":"2999-02-01T03:00:00Z","updatedAt":"2999-03-01T03:00:00Z"`} {
		in := application(`"name":"Offered"`, dates).in("job", "cand")
		assert.Equal(t, in.AddedAt, in.StageAt, "never before it was added, nor in the future: %s", dates)
	}
	a := application(`"name":"Applied"`, "")
	assert.Equal(t, [4]string{"7", "70", "Driver", "Contoh"}, [4]string{a.Person.ID, a.Job.ID, ptr(a.JobTitle), ptr(a.Company)})
}
