package leads_test

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

func at(location string) leads.FinderAd { return leads.FinderAd{Location: location} }

func TestAJobCountsWhereItIsOrWhenRemoteOpenToTheRegion(t *testing.T) {
	t.Parallel()
	my := []string{"Malaysia"}
	assert.Equal(t, "Malaysia", leads.Placed(at("Kuala Lumpur, Federal Territory"), my))
	assert.Equal(t, "Malaysia", leads.Placed(at("KL Sentral"), my), "KL as a word")
	assert.Empty(t, leads.Placed(at("mycareersfuture.gov.sg, Singapore"), my), `"my" inside a word is not Malaysia`)
	assert.Empty(t, leads.Placed(at("Remote"), my), "remote alone is not enough")
	assert.Equal(t, "remote", leads.Placed(at("Remote (APAC)"), my))
	assert.Equal(t, "remote", leads.Placed(leads.FinderAd{Location: "Remote", Text: "Open to people based in Malaysia."}, my),
		"the ad's text says a remote job is open to the country")
	assert.Equal(t, "APAC", leads.Placed(at("Sydney"), []string{"APAC"}))
	assert.Equal(t, "Poland", leads.Placed(at("Warsaw"), []string{"Poland"}))
	assert.Equal(t, "Japan", leads.Placed(at("Tokyo, Japan"), []string{"Japan"}), "a country typed in, by its name")
	assert.Equal(t, "Japan", leads.Placed(at("Osaka"), []string{"Japan"}), "or by its main cities")
	assert.Equal(t, "Malaysia", leads.Placed(leads.FinderAd{Title: "HR Business Partner, Penang"}, my), "a place named in the title")
	assert.Equal(t, "Malaysia", leads.Placed(leads.FinderAd{URL: "https://careers.example.com.my/jobs/1"}, my), "the ad's host")
	assert.True(t, leads.HasAPAC([]string{"Malaysia", "asia pacific"}))
}

func TestAnAdInAnyCountryIsPlacedByItsNamesAndMainCities(t *testing.T) {
	t.Parallel()
	for place, asked := range map[string]string{
		"Riyadh": "Saudi Arabia", "Jeddah": "Saudi Arabia", "Dammam, KSA": "Saudi Arabia", "Al Kharj, SA": "Saudi Arabia",
		"Dubai": "United Arab Emirates", "Abu Dhabi, UAE": "United Arab Emirates", "Doha": "Qatar", "Kuwait City": "Kuwait",
		"Muscat": "Oman", "Cairo": "Egypt", "Istanbul, Türkiye": "Turkey", "Sydney NSW": "Australia", "Bengaluru": "India",
		"London": "United Kingdom", "Leeds, England": "UK", "Austin, Texas": "United States", "Medan": "Indonesia",
	} {
		assert.Equal(t, asked, leads.Placed(at(place), []string{asked}), place)
		assert.Empty(t, leads.Placed(at(place), []string{"Malaysia"}), place)
		assert.Empty(t, leads.Placed(at("Kuala Lumpur"), []string{asked}), asked)
	}
	assert.Empty(t, leads.Placed(at("Dubai"), []string{"Saudi Arabia"}), "the country next door")
	assert.Empty(t, leads.Placed(at("Bucharest, Romania"), []string{"Oman"}), `"oman" is in "Romania"`)
	assert.Empty(t, leads.Placed(at("Lagos, Nigeria"), []string{"Niger"}))
	assert.Empty(t, leads.Placed(at("Newark, New Jersey"), []string{"Jersey"}))
	assert.Empty(t, leads.Placed(at("Indianapolis, IN"), []string{"India"}))
	assert.Empty(t, leads.Placed(at("Fresno, CA"), []string{"Canada"}), "a US state's code")
	assert.Empty(t, leads.Placed(leads.FinderAd{Title: "Manager, IT", Location: "Penang"}, []string{"Italy"}))
	assert.Empty(t, leads.Placed(leads.FinderAd{Location: "Berlin", Text: "Our Riyadh office will support you."}, []string{"Saudi Arabia"}),
		"a place in the ad's text is not where the job is")
	assert.Equal(t, "Saudi Arabia", leads.Placed(leads.FinderAd{Title: "Site Engineer (Saudi Arabia)", Location: "Makati"}, []string{"Saudi Arabia"}))
	assert.Equal(t, "Saudi Arabia", leads.Placed(leads.FinderAd{URL: "https://sa.linkedin.com/jobs/view/1"}, []string{"Saudi Arabia"}), "the country's LinkedIn")
	assert.Equal(t, "United Kingdom", leads.Placed(leads.FinderAd{URL: "https://careers.example.co.uk/jobs/1"}, []string{"United Kingdom"}))
	assert.Empty(t, leads.Placed(leads.FinderAd{URL: "https://jobs.lever.co/maju/1"}, []string{"Colombia"}), ".co is anyone's")
	assert.Equal(t, "remote", leads.Placed(leads.FinderAd{Location: "Remote", Text: "Open to people based in Saudi Arabia."}, []string{"Saudi Arabia"}))
	assert.Equal(t, "remote", leads.Placed(at("Remote (APAC)"), []string{"Japan"}))
	assert.Empty(t, leads.Placed(at("Remote (APAC)"), []string{"Saudi Arabia"}))
}

func TestAPACIsTheRegionNotAnywhere(t *testing.T) {
	t.Parallel()
	apac := []string{"Malaysia", "APAC"}
	assert.Equal(t, "Malaysia", leads.Placed(at("Kuala Lumpur"), apac))
	for _, place := range []string{"Jakarta", "Singapore", "Hong Kong", "Bengaluru, India", "Sydney NSW", "Seoul", "Asia Pacific"} {
		assert.Equal(t, "APAC", leads.Placed(at(place), apac), place)
	}
	for _, place := range []string{"New York, NY", "London, United Kingdom", "Indianapolis, IN", "Berlin"} {
		assert.Empty(t, leads.Placed(at(place), apac), place)
	}
	assert.Empty(t, leads.Placed(leads.FinderAd{Title: "HR Business Partner", Location: "New York", Text: "We are global."}, apac))
	assert.Equal(t, "remote", leads.Placed(leads.FinderAd{Location: "Remote", Text: "Remote across APAC."}, []string{"APAC"}))
}

func TestShortCountryCodesInAnAdsTextOrAddressDoNotPlaceIt(t *testing.T) {
	t.Parallel()
	id := []string{"Indonesia"}
	assert.Empty(t, leads.Placed(leads.FinderAd{Location: "Berlin", Text: "Job ID: 12345"}, id), `"Job ID" is not Indonesia`)
	assert.Empty(t, leads.Placed(leads.FinderAd{Location: "Berlin", URL: "https://boards.example.com/jobs?id=123"}, id), `"?id=" is not Indonesia`)
	assert.Empty(t, leads.Placed(leads.FinderAd{Title: "Engineer at Maju", Location: "London", Text: "Work at our office"}, []string{"Austria"}),
		`"at" is not Austria`)
	assert.Empty(t, leads.Placed(leads.FinderAd{Location: "London", Text: "Report to our Singapore HQ."}, []string{"Singapore"}),
		"a place in the ad's text is not where the job is")
	assert.Equal(t, "Indonesia", leads.Placed(leads.FinderAd{URL: "https://id.jobs.example.com/view/9"}, id), "the host's own country code")
}

func TestEveryMalaysianStateAndMainCityIsMalaysia(t *testing.T) {
	t.Parallel()
	for _, place := range []string{"Ipoh, Perak", "Kulim, Kedah", "Melaka", "Seremban, Negeri Sembilan", "Kuching, Sarawak",
		"Kota Kinabalu, Sabah", "Kuantan, Pahang", "Kuala Terengganu", "Kota Bharu, Kelantan", "Kangar, Perlis", "Labuan",
		"Johor Bahru", "Subang Jaya", "Klang"} {
		assert.Equal(t, "Malaysia", leads.Placed(at(place), []string{"Malaysia"}), place)
	}
}

func TestOnlyJobsInTheKindOfWorkLookedForCount(t *testing.T) {
	t.Parallel()
	titles := []string{"Data Engineer", "Senior Data Engineer", "Analytics Engineer"}
	assert.True(t, leads.MatchesTitles("Senior Data Engineer (Databricks)", titles))
	assert.True(t, leads.MatchesTitles("Data Platform Lead", titles), "a word of theirs (data)")
	assert.False(t, leads.MatchesTitles("HR Business Partner", titles))
	assert.False(t, leads.MatchesTitles("HR Business Partner", []string{"Data Engineer", "Business Intelligence Analyst"}), `"business" is shared by many kinds of work`)
	assert.False(t, leads.MatchesTitles("Senior Engineer, Mechanical", titles), "levels and job words alone do not match")
	assert.True(t, leads.MatchesTitles("Anything", []string{"Executive", "Manager"}), "generic titles: no role filter")
}

func TestAListTypedWithCommas(t *testing.T) {
	t.Parallel()
	assert.Equal(t, []string{"SQL", "Python", "dbt"}, leads.SplitList(" SQL, Python;sql\n dbt ,", 10))
	assert.Equal(t, []string{"a", "b"}, leads.SplitList("a,b,c", 2))
}

func TestEachSiteGetsItsShareOfResults(t *testing.T) {
	t.Parallel()
	items := []string{"js1", "js2", "js3", "js4", "li1", "cc1", "cc2"}
	site := func(s string) string { return s[:2] }
	got := leads.BalancePortals(items, site, []string{"li", "js", "cc"}, 5)
	assert.Equal(t, []string{"li1", "js1", "cc1", "js2", "cc2"}, got, "one each in the order asked for, then again")
	assert.Equal(t, items[:4], leads.BalancePortals(items[:4], site, nil, 10), "one site: as they were")
}

func TestAnAdsHostSaysWhereItIsOnlyWhenItsLocationDoesNot(t *testing.T) {
	t.Parallel()
	ad := func(location, host string) leads.FinderAd {
		return leads.FinderAd{Location: location, URL: "https://" + host + "/jobs/view/1"}
	}
	for _, c := range []struct{ location, host, asked, want string }{
		{"Riyadh, Saudi Arabia", "ae.linkedin.com", "United Arab Emirates", ""},
		{"Riyadh, Saudi Arabia", "www.reed.co.uk", "United Kingdom", ""},
		{"Doha, Qatar", "in.linkedin.com", "India", ""},
		{"London", "in.linkedin.com", "India", ""},
		{"Riyadh, Saudi Arabia", "my.jobstreet.com", "Malaysia", ""},
		{"Jakarta", "careers.example.com.sg", "Singapore", ""},
		{"Riyadh, Saudi Arabia", "my.jobstreet.com", "APAC", ""},
		{"Riyadh, Saudi Arabia", "ae.linkedin.com", "Saudi Arabia", "Saudi Arabia"},
		{"Remote", "my.jobstreet.com", "Malaysia", "Malaysia"},
		{"Level 5, Contoh Tower", "sg.linkedin.com", "Singapore", "Singapore"},
		{"", "ae.linkedin.com", "United Arab Emirates", "United Arab Emirates"},
	} {
		assert.Equal(t, c.want, leads.Placed(ad(c.location, c.host), []string{c.asked}), "%s on %s, asked for %s", c.location, c.host, c.asked)
	}
}

func TestACityInAnAmericanStateIsNotInTheCountryItIsNamedAfter(t *testing.T) {
	t.Parallel()
	for place, elsewhere := range map[string]string{
		"Dublin, Ohio": "Ireland", "Dublin, OH": "Ireland", "Alexandria, Virginia": "Egypt", "Medina, Ohio": "Saudi Arabia", "Melbourne, FL": "Australia",
		"Laguna Beach, CA": "Philippines", "Clark, NJ": "Philippines", "Athens, GA": "Greece", "Paris, TX": "France", "Bethlehem, PA": "Palestine",
		"Vienna, VA": "Austria", "Georgetown, TX": "Malaysia", "Plano, TX": "APAC", "Irvine, CA": "Canada", "Hyderabad, NY": "APAC",
	} {
		assert.Empty(t, leads.Placed(at(place), []string{elsewhere}), place)
		assert.Equal(t, "United States", leads.Placed(at(place), []string{"United States"}), place)
	}
	assert.Empty(t, leads.Placed(at("Perth, Ontario"), []string{"Australia"}))
	assert.Equal(t, "Canada", leads.Placed(at("Perth, Ontario"), []string{"Canada"}))
	assert.Equal(t, "APAC", leads.Placed(at("Perth, WA"), []string{"APAC"}), "Western Australia")
	assert.Equal(t, "Texas", leads.Placed(at("Austin, Texas"), []string{"Texas"}), "a state typed in")
	assert.Equal(t, "remote", leads.Placed(leads.FinderAd{Location: "Columbus, OH (Remote)", Text: "Open to people based in Malaysia."}, []string{"Malaysia"}))
}
