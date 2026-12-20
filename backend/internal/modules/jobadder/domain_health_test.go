package jobadder

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestContactHealthBuckets(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC)
	rules := DefaultHealthRules(now)
	at := func(year int) *time.Time { d := time.Date(year, 6, 1, 0, 0, 0, 0, time.UTC); return &d }
	good := ContactFacts{FirstName: "Daniel", LastName: "Tan", Email: "daniel.tan@majufoods.com.my", EmailStatus: EmailValid,
		CompanyName: "Maju Foods", CompanyWebsite: "https://www.majufoods.com.my/about", LastActive: at(2025), Jobs: 2, Placements: 1}

	for name, tc := range map[string]struct {
		change func(*ContactFacts)
		want   string
		reason string
	}{
		"recent, good email at their company": {func(*ContactFacts) {}, BucketKeep, "active in the last 3 years"},
		"a mail server at a sub-domain":       {func(f *ContactFacts) { f.Email = "dtan@mail.majufoods.com.my" }, BucketKeep, ""},
		"recent, no history: still keep":      {func(f *ContactFacts) { f.Jobs, f.Placements = 0, 0 }, BucketKeep, ""},
		"history, email now bounces": {func(f *ContactFacts) {
			f.EmailStatus, f.EmailReasons = EmailInvalid, []string{"the domain x does not receive email"}
		}, BucketMoved, "the domain x does not receive email"},
		"history, email at another company":     {func(f *ContactFacts) { f.Email = "daniel@sinarlogistik.com" }, BucketMoved, "the email is at sinarlogistik.com, not majufoods.com.my: moved, or tagged to the wrong company"},
		"history, quiet for years":              {func(f *ContactFacts) { f.LastActive = at(2019) }, BucketMoved, "nothing since 2019"},
		"a website that is not one":             {func(f *ContactFacts) { f.CompanyWebsite = "N/A" }, BucketKeep, ""},
		"a Facebook page for a website":         {func(f *ContactFacts) { f.CompanyWebsite = "https://facebook.com/majufoods" }, BucketKeep, ""},
		"the global website, the country email": {func(f *ContactFacts) { f.CompanyWebsite = "majufoods.com" }, BucketKeep, ""},
		"no history, old":                       {func(f *ContactFacts) { f.Jobs, f.Placements, f.LastActive = 0, 0, at(2018) }, BucketDead, "nothing since 2018"},
		"no history, no email, quiet":           {func(f *ContactFacts) { f.Jobs, f.Placements, f.LastActive, f.EmailStatus = 0, 0, at(2022), EmailNone }, BucketDead, "no email"},
		"no history, no activity at all":        {func(f *ContactFacts) { f.Jobs, f.Placements, f.LastActive = 0, 0, nil }, BucketDead, "no activity on record"},
		"a shared mailbox": {func(f *ContactFacts) {
			f.EmailStatus, f.EmailReasons = EmailRisky, []string{"a shared mailbox (hr@), not a person"}
		}, BucketCheck, "a shared mailbox (hr@), not a person"},
		"a personal email":                       {func(f *ContactFacts) { f.Email = "danieltan88@gmail.com" }, BucketCheck, "a personal email (gmail.com), not their company's"},
		"a Yahoo Malaysia email is personal too": {func(f *ContactFacts) { f.Email = "dt@yahoo.com.my" }, BucketCheck, "a personal email (yahoo.com.my), not their company's"},
		"a duplicate":                            {func(f *ContactFacts) { f.Duplicates = 1 }, BucketCheck, "also in JobAdder 1 more time"},
		"email not checked":                      {func(f *ContactFacts) { f.EmailStatus = EmailUnknown }, BucketCheck, "email not checked"},
		"a role for a name":                      {func(f *ContactFacts) { f.FirstName, f.LastName = "HR", "Manager" }, BucketCheck, `"HR Manager" looks like a role or a company, not a person`},
		"only one name":                          {func(f *ContactFacts) { f.FirstName, f.LastName = "Muthu", "" }, BucketCheck, "only one name (Muthu)"},
		"the company as the name":                {func(f *ContactFacts) { f.FirstName, f.LastName = "Maju", "Foods" }, BucketCheck, "the company's name as the name"},
		"no website: no domain to compare":       {func(f *ContactFacts) { f.CompanyWebsite, f.Email = "", "daniel@other.com" }, BucketKeep, ""},
	} {
		f := good
		tc.change(&f)
		h := ContactHealth(f, rules)
		assert.Equal(t, tc.want, h.Bucket, name)
		if tc.reason != "" {
			assert.Contains(t, h.Reasons, tc.reason, name)
		}
		assert.True(t, h.Score >= 0 && h.Score <= 100, name)
	}
}

func TestContactHealthScoreOrders(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC)
	recent := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	best := ContactHealth(ContactFacts{FirstName: "Aina", LastName: "Rahman", Email: "aina@maju.com", EmailStatus: EmailValid,
		CompanyWebsite: "maju.com", LastActive: &recent, Jobs: 3, Placements: 2}, DefaultHealthRules(now))
	worst := ContactHealth(ContactFacts{FirstName: "test", EmailStatus: EmailNone}, DefaultHealthRules(now))
	assert.Equal(t, 100, best.Score)
	assert.Equal(t, 0, worst.Score)
	assert.Equal(t, BucketDead, worst.Bucket)
}

func TestOrganisationDomains(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "maju.com.my", baseDomain("mail.maju.com.my"))
	assert.Equal(t, "maju.com", baseDomain("hr.maju.com"))
	assert.Equal(t, "maju.co.uk", baseDomain("maju.co.uk"))
	assert.Equal(t, "maju.sg", baseDomain("www.maju.sg"))
	assert.Equal(t, "majufoods.com.my", hostOf("HTTPS://www.MajuFoods.com.my:443/careers?x=1"))
	assert.True(t, sameOrg("hq.maju.com", "maju.com"))
	assert.False(t, sameOrg("maju.com", "sinar.com"))
	assert.True(t, sameOrg("maju.com.my", "maju.com"), "the country domain and the global one")
	assert.True(t, sameOrg("maju.com", hostOf("-")), "no website: nothing to compare")
	for _, notOne := range []string{"N/A", "-", "none", "facebook.com/maju", "https://www.linkedin.com/company/maju", "maju.wixsite.com/home", "gmail.com", "tel 03 555"} {
		assert.Empty(t, hostOf(notOne), notOne)
	}
}
