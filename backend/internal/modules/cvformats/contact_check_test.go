package cvformats

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

const (
	phoneK, emailK = api.CvContactKindPhone, api.CvContactKindEmail
	linkedInK      = api.CvContactKindLinkedin
	messagingK     = api.CvContactKindMessaging
)

// dana is a made-up candidate: her number, address and profile are known.
func dana() theirs {
	return theirs{id: redact.IdentityOf("Dana Lim", "dana.lim@example.com", "012-345 6789"), handles: []string{"dana-lim-4821"}}
}

func bluewaters(email string) bool {
	return strings.HasSuffix(strings.ToLower(email), "@bluewater.example")
}

func kinds(ks ...api.CvContactKind) []api.CvContactKind { return ks }

func TestWhatAFormattedCVShowsOfHowToReachTheCandidate(t *testing.T) {
	for text, want := range map[string][]api.CvContactKind{
		// The candidate's own, however written.
		"Call me on 0123456789":        kinds(phoneK),
		"+60 12 to 345 6789":           kinds(phoneK),
		"(+60) 12.345.6789":            kinds(phoneK),
		"Dana.Lim@Example.com":         kinds(emailK),
		"LinkedIn: dana-lim-4821":      kinds(linkedInK),
		"linkedin.com/in/dana-lim-":    kinds(linkedInK),
		"https://my.linkedin.com/in/x": kinds(linkedInK),
		// Not on their profile: still a way to reach them.
		"d.lim.other@example.com":        kinds(emailK),
		"wa.me/60112345678":              kinds(messagingK),
		"Telegram: https://t.me/danalim": kinds(messagingK),
		"+60 12-345 6789 | dana.lim@example.com | linkedin.com/in/dana-lim-48": kinds(phoneK, emailK, linkedInK),
		// A number CV Studio wrote as a job's dates.
		"+60 11 to 1234 5678": kinds(phoneK),
		"011 to 1234 5678":    kinds(phoneK),
		// The agency's own number and address, on its letterhead.
		"Mei Tan, Bluewater Logistics | mei@bluewater.example | +60 3-2161 0000": nil,
		"Tel: 03-2161 0000": nil,
		// Dates, amounts, versions and products are not.
		"2019 to 2021":                                 nil,
		"03/2019 to 05/2021":                           nil,
		"15-03-2019 to 31-12-2020":                     nil,
		"20190301 to 20210630":                         nil,
		"Jan 2019 to Present":                          nil,
		"Grew sales +35 2019 to 2021":                  nil,
		"12 500 000 to 15 000 000.":                    nil,
		"Closed RM 12,500,000 to 15,000,000 a year":    nil,
		"Budget of 120000000 for 2019 to 2021":         nil,
		"Raised revenue from 1 200 000 to 3 400 000":   nil,
		"SAP S/4HANA 1909 to 2021, Oracle 11.2.0.4":    nil,
		"Handled 10 to 15 accounts a month":            nil,
		"LinkedIn Recruiter, LinkedIn Sales Navigator": nil,
		"linkedin.com/company/northwind-trading":       nil,
		"Ran the chat.me/ and team.me/ pilots":         nil,
		"Managed phone systems 2019 to 2021":           nil,
		"ISO 9001:2015, ISO 27001:2013":                nil,
		"Office hours 0900 to 1800":                    nil,
		"Reference no. 20230101 to 20230131":           nil,
	} {
		assert.Equal(t, want, contactsIn(agencyOwn{address: bluewaters}.takenOut(text, dana()), dana()), text)
	}
}

// In the place of a job's dates, a run of digits that is no date is a number.
func TestADatesCellThatIsReallyAPhone(t *testing.T) {
	for text, want := range map[string]bool{
		"+60 12 to 345 6789": true, "012 to 345 6789": true, "012-345 6789": true, "03 to 2161 0000": true, "03-2012 5678": true, "HP: 0123456789": true,
		"2019 to 2021": false, "2019 to Present": false, "03/2019 - 05/2021": false, "201903 to 202106": false, "2019-03 to 2021-06": false,
		"15/03/2019 to 31/12/2020": false, "03/19 to 05/21": false, "2015, 2017, 2019": false, "Mar 2019": false, "": false, "2019": false, "20190301 to 20210630": false,
	} {
		assert.Equal(t, want, numberNotDate(text), text)
	}
}

// What the agency's own Word template says is the agency's, however the CV
// has it: not the candidate's, unless it is theirs.
func TestWhatTheAgencysTemplateSaysIsTheAgencys(t *testing.T) {
	own := agencyOwn{address: bluewaters, says: map[string]bool{}}
	for _, said := range saidIn("{{name}} {{phone}}\nTel +60 3-2161 0000 | hello@contoh-talent.example | https://www.linkedin.com/in/contoh-talent/\n" +
		"WhatsApp wa.me/60321610000 | Telegram @contoh_talent | dana.lim@example.com") {
		own.says[said] = true
	}
	for text, want := range map[string]string{
		"Tel (+60) 3 2161 0000 | Hello@Contoh-Talent.example": "Tel   |  ",
		"linkedin.com/in/contoh-talent | wa.me/60321610000":   "  |  ",
		"Telegram: @contoh_talent":                            "Telegram:  ",
		"mei@bluewater.example":                               " ",
		// Not on it, or the candidate's own.
		"+60 3-2161 0001 | linkedin.com/in/contoh-talent-2": "+60 3-2161 0001 | linkedin.com/in/contoh-talent-2",
		"dana.lim@example.com":                              "dana.lim@example.com",
		"2019 to 2021 | 03/2019 - 05/2021":                  "2019 to 2021 | 03/2019 - 05/2021",
	} {
		assert.Equal(t, want, own.takenOut(text, dana()), text)
	}
	hers := theirs{id: redact.IdentityOf("Dana Lim", "dana@bluewater.example", "")}
	assert.Equal(t, "dana@bluewater.example", own.takenOut("dana@bluewater.example", hers), "a colleague once, a candidate now")
}

// A CV's sends as they were when it was found, brought up to date.
func TestWhereACVWentIsBroughtUpToDate(t *testing.T) {
	at := func(day int) time.Time { return time.Date(2026, 12, day, 9, 0, 0, 0, time.UTC) }
	opened := at(24)
	link := SentCV{How: "link", At: at(3), To: "Northwind Trading Sdn Bhd", By: "mei"}
	email := SentCV{How: "email", At: at(4), To: "hr@example.com", By: "mei", MadeAt: at(4)}
	openedLink, newLink := link, SentCV{How: "link", At: at(25), To: "Bluewater Logistics", By: "arif"}
	openedLink.OpenedAt = &opened
	newEmail := SentCV{How: "email", At: at(26), To: "hr@example.com", By: "arif", MadeAt: at(26)}
	sentLate := SentCV{How: "email", At: at(24), To: "hr@example.com", By: "mei", MadeAt: at(4)} // the first, which waited to be sent
	assert.Equal(t, []SentCV{openedLink, newLink, email, newEmail},
		broughtUpToDate([]SentCV{link, email}, []SentCV{openedLink, newLink, sentLate, newEmail}, at(23)))
	assert.Equal(t, []SentCV{link, email}, broughtUpToDate([]SentCV{link, email}, nil, at(23)), "the link's job is gone: it had gone out all the same")
}
