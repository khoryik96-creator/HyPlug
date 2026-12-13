package problems

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

// Nothing that could name or reach a person, or show money, is kept.
func TestRedactTakesOutWhatNamesAPersonOrShowsMoney(t *testing.T) {
	for in, want := range map[string]string{
		"No candidate farid.hassan@mail.example.my here": "No candidate [email removed] here",
		"Call failed for +60 12-345 6789 at noon":        "Call failed for [phone removed] at noon",
		"Offer RM 8,500 refused":                         "Offer [amount removed] refused",
		"budget 9k over":                                 "budget [amount removed] over",
		"total 12,500.50 left":                           "total [amount removed] left",
		"Expected salary: 9500 a month, notice 1 month":  "Expected [salary removed]",
		"order 1234567 failed":                           "order [number removed] failed",
		"code 7421 failed":                               "code [amount removed] failed",
		"eight thousand five hundred asked":              "[amount removed] asked",
		"born 1990-04-12 in Ipoh":                        "born [date] in Ipoh",
		"GET https://graph.example.com/v1.0/me/messages?$search=farid&token=abc failed": "GET https://graph.example.com/v1.0/me/messages failed",
		"opening /v1/candidates?q=nurul+huda&page=2 failed":                             "opening /v1/candidates failed",
		"candidate cand_01hzx3k4m5n6p7q8r9s0t1v2w3 not found":                           "candidate cand_[id] not found",
		`invalid input syntax for type integer: "Farid Hassan"`:                         `invalid input syntax for type integer: "[value removed]"`,
		"link https://hyplug.example/s/Zx9q2Lm4Np8Rt6Vw3Ky7Ab5Cd1Ef0Gh/cv":              "link https://hyplug.example/s/[token]/cv",
		"key Zq8vR2mT6yW1xK4nB7cD9fG3hJ5lP0sAuE used":                                   "key [token removed] used",
		"Cannot read properties of null (reading 'name')":                               "Cannot read properties of null (reading 'name')",
		"worked 2019-2021 then 2021 2023":                                               "worked 2019-2021 then 2021 2023",
	} {
		assert.Equal(t, want, Redact(in, maxMessage, false), in)
	}
}

// A link of any kind keeps no password, port or query; an address written
// in a link (%40) is an address; a control character (a NUL cannot even be
// kept) is dropped and cannot pass for a kept position.
func TestRedactTakesOutPasswordsInAnyLinkAndWrittenAddresses(t *testing.T) {
	for in, want := range map[string]string{
		"connect postgres://hp:s3cretPassw0rd@db.example:5432/hiringplug failed":             "connect postgres://db.example/hiringplug failed",
		"smtp://mailer:p!ss@smtp.example:587 refused":                                        "smtp://smtp.example refused",
		"redis://:Zq8vR2mT@cache.example:6379/0 down":                                        "redis://cache.example/[token] down",
		"GET https://graph.example.com/v1.0/users/nurul%40mail.example.my/messages: timeout": "GET https://graph.example.com/v1.0/users/[email removed]/messages: timeout",
		"no mailbox nurul%40mail.example.my":                                                 "no mailbox [email removed]",
		"bad\x00name \x00posa\x00 here\x1b[0m":                                               "badname posa here[0m",
	} {
		assert.Equal(t, want, Redact(in, maxMessage, false), in)
	}
	assert.Equal(t, "a b\nc", Redact("a\tb\nc", maxDetail, true), "lines stay, a tab is a space")
}

// Where in a script a stack frame is stays (a line and a column), and a
// link keeps no port.
func TestRedactKeepsWhereInTheCode(t *testing.T) {
	in := "at moveCard (http://localhost:15943/assets/JobDetail-Ck2rT8vW.js:88:14501)\nat x (https://app.example/assets/a.js?v=12345:3:4)"
	assert.Equal(t, "at moveCard (http://localhost/assets/JobDetail-Ck2rT8vW.js:88:14501)\nat x (https://app.example/assets/a.js)", Redact(in, maxDetail, true))
	assert.Equal(t, "call [phone removed] from a.js:1:2", Redact("call 60123456789 from a.js:1:2", maxDetail, false))
	assert.Equal(t, "at x.js:[phone removed]", Redact("at x.js:60123456789", maxDetail, false), "no position is a phone")
}

func TestRedactSqueezesAndCuts(t *testing.T) {
	assert.Equal(t, "a b", Redact("  a \n\t b ", 50, false))
	assert.Equal(t, "at Ab (x.js:12:345)\nat Cd (y.js:3:4)", Redact("at Ab (x.js:12:345)\n\n  at   Cd (y.js:3:4)  ", 100, true))
	long := strings.Repeat("word ", 200)
	got := Redact(long, 20, false)
	assert.Equal(t, 20, len([]rune(got)))
	assert.True(t, strings.HasSuffix(got, "…"))
	// Cut before cleaning at a space: half an email is never left behind.
	tail := strings.Repeat("x", 1190) + " farid.hassan@mail.example.my"
	assert.NotContains(t, Redact(tail, 300, false), "farid")
}

func TestRouteIsThePageWithoutRecordsOrQuery(t *testing.T) {
	for in, want := range map[string]string{
		"#/candidates/cand_01hzx3k4m5n6p7q8r9s0t1v2w3?hl=SAP": "#/candidates/:id",
		"#/jobs/jo_01hzx3k4m5n6p7q8r9s0t1v2w3/pipeline":       "#/jobs/:id/pipeline",
		"GET /v1/candidates/{candidateId}":                    "GET /v1/candidates/{candidateId}",
		"#/candidates?q=farid@mail.example.my":                "#/candidates",
		"#/settings/lists":                                    "#/settings/lists",
		"/v1/things/12345/x":                                  "/v1/things/:id/x",
	} {
		assert.Equal(t, want, Route(in), in)
	}
}

// The same problem on another record, or with other numbers, is one
// problem; on another page, of another kind or on another version, it is
// another (on another version it keeps its signature: it is not new).
func TestKeysGroupTheSameProblem(t *testing.T) {
	a := Clean(Sighting{Kind: KindPageCrash, Message: "Cannot read cand_01hzx3k4m5n6p7q8r9s0t1v2w3 at row 3", Route: "#/candidates/cand_01hzx3k4m5n6p7q8r9s0t1v2w3", Version: "1.185.0"}, nil)
	b := Clean(Sighting{Kind: KindPageCrash, Message: "Cannot read cand_01hzx3k4m5n6p7q8r9s0t1v2w4 at row 7", Route: "#/candidates/cand_01hzx3k4m5n6p7q8r9s0t1v2w4?hl=x", Version: "1.185.0"}, nil)
	sigA, fpA := Keys(a)
	sigB, fpB := Keys(b)
	assert.Equal(t, fpA, fpB)
	assert.Equal(t, sigA, sigB)

	other := a
	other.Route = "#/jobs/:id"
	_, fp := Keys(other)
	assert.NotEqual(t, fpA, fp, "another page")
	other = a
	other.Kind = KindPageError
	_, fp = Keys(other)
	assert.NotEqual(t, fpA, fp, "another kind")
	other = a
	other.Version = "1.186.0"
	sig, fp := Keys(other)
	assert.NotEqual(t, fpA, fp, "another version")
	assert.Equal(t, sigA, sig, "the same problem, seen before")
}

func TestCleanKeepsWhatIsAllowed(t *testing.T) {
	s := Clean(Sighting{Kind: KindPageError, Message: "", Route: "#/", Version: "1.185.0; DROP",
		Detail: strings.Repeat("at f (a.js:1:2)\n", 20)}, nil)
	assert.Equal(t, "(no message)", s.Message)
	assert.Equal(t, "unknown", s.Version, "a version is only figures, letters, dots and dashes")
	assert.Len(t, strings.Split(s.Detail, "\n"), maxLines)

	// A companion read: made from its action, version and failure alone.
	c := Clean(Sighting{Kind: KindCompanion, Message: "Farid Hassan's profile", Route: "#/contacts/cont_01hzx3k4m5n6p7q8r9s0t1v2w3", Version: "1.185.0"},
		&Companion{Action: "readProfile", Version: "1.20.1", Failure: "not_read"})
	assert.Equal(t, "LinkedIn companion 1.20.1: readProfile could not read the page", c.Message)
	assert.Equal(t, "#/contacts/:id", c.Route)
	c = Clean(Sighting{Kind: KindCompanion}, &Companion{Action: "<b>", Version: "x", Failure: "?"})
	assert.Equal(t, "LinkedIn companion (version unknown): a read failed", c.Message)
	c = Clean(Sighting{Kind: KindCompanion}, &Companion{Action: "readProfile", Version: "0", Failure: "no_answer"})
	assert.Equal(t, "LinkedIn companion (version unknown): readProfile the companion did not answer", c.Message, `the app sends "0" when it does not know the version`)

	// A server error keeps its request's ID (the server's own), to find in the logs.
	srv := Clean(ServerSighting("GET", "/v1/documents/{documentId}/file", "/v1/documents/doc_x/file", "req_8f3k2m9q4r7t1v6w0x5y2z8a3b",
		"open /data/files/ten_01hzx3k4m5n6p7q8r9s0t1v2w3/doc_01hzx3k4m5n6p7q8r9s0t1v2w3: too many levels of symbolic links", "1.185.0"), nil)
	assert.Equal(t, "GET /v1/documents/{documentId}/file", srv.Route)
	assert.Equal(t, "Request req_8f3k2m9q4r7t1v6w0x5y2z8a3b", srv.Detail)
	assert.Equal(t, "open /data/files/ten_[id]/doc_[id]: too many levels of symbolic links", srv.Message)
	srv = Clean(ServerSighting("POST", "", "/files/x", "60123456789", "boom", "1.185.0"), nil)
	assert.Equal(t, "POST /files/x", srv.Route)
	assert.Empty(t, srv.Detail, "a request ID the client chose is not kept")
}
