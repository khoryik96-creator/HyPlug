package assistant

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// By what a question sets all clients' terms side by side.
func TestAQuestionAboutAllClientsTermsIsKnown(t *testing.T) {
	t.Parallel()
	//nolint:misspell // Slips as a recruiter types them.
	for by, questions := range map[string][]string{
		"highest fee": {
			"what is the highest rate we sign so far", "whats the higest rate we signed", "highest fee?", "which client pays us the highest fee?", "what is the most we charge", "whats the highest percentage we get from clients",
			"which clients pay 25%", "how many clients pay 20%", "do we have any client above 25%", "who pays 25%?", "klien mana bayar 25%", "berapa kadar paling tinggi kita", "top 5 clients by rate",
			"list the rates of all clients", "all our clients rates", "what are the fees for all our clients?", "which clients have no terms", "compare our clients' rates", "rank our clients by fee",
			"what is the average rate we charge our clients", "what do we usually charge?", "what is our standard fee", "is 18% a normal fee?",
			"is northwind's rate the highest?", "how does northwind's rate compare with our other clients",
		},
		"lowest fee":         {"what is the lowest fee we accept", "what is the least we charge", "minimum fee?", "is their rate the lowest?"},
		"longest guarantee":  {"what's the longest guarantee we give", "which clients give 90 days guarantee", "guarantee of all clients", "whats the usual guarantee", "which client has 6 months replacement"},
		"shortest guarantee": {"shortest guarantee period"},
		"longest payment":    {"who has the longest payment terms", "which clients have 60 days credit"},
		"shortest payment":   {"fastest payment terms"},
		"newest signed":      {"who signed with us this year", "which clients have we signed", "which client signed most recently", "what is the latest rate we signed", "who was the last client we signed"},
		"": {
			"what is the rate?", "what's the latest rate?", "what is the rate with northwind", "what is their rate?", "what's the rate for this client", "northwind contract", "draft an email about our fee to the new client",
			"what's the highest fill rate", "what is the highest salary we placed", "biggest fee we earned this year", "what fees did we earn from all clients", "what is the average days to fill", "highest success rate",
			"rate the best candidate", "which client has the most jobs", "who is our best client", "how many clients do we have", "which clients give the best medical", "what are the benefits of all our clients", "remind me to send all clients our terms",
		},
	} {
		for _, q := range questions {
			said := askWords(q)
			_, taken := ClientsNamed(said, someClients)
			assert.Equal(t, by, AskOfClient(said, taken).By, q)
		}
	}
	for q, name := range map[string]string{ // a word that compares is no client's name, but beside one it is asked of that client
		"what is the highest rate": "", "highest fee?": "", "what is our average fee": "", "top 5 by fee": "", "nothwind's highest rate": "nothwind", "nothwind highest rate": "nothwind", "is nothwind's rate the highest?": "nothwind",
		"the rate with Best Contoh": "Best Contoh", "the rate with 3M": "3M",
	} {
		assert.Equal(t, name, factsOf(q).unknown(), q)
	}
}

// A question that compares all clients is the AI's, which is told them all;
// with the AI off HyPlug says why it does not.
func TestAllClientsTermsAreForTheAIToCompare(t *testing.T) {
	t.Parallel()
	settled := func(q string, looksUp bool) [2]bool {
		f := factsOf(q)
		f.looksUp = looksUp
		return [2]bool{f.settled(false), f.settled(true)}
	}
	for _, q := range []string{"what are the fees for all our clients?", "what is the highest rate we sign so far", "who signed with us this year"} {
		assert.Equal(t, [2]bool{false, true}, settled(q, true), q)
	}
	assert.Equal(t, [2]bool{true, true}, settled("what are the fees for all our clients?", false), "nobody there to look it up: HyPlug asks whose, as it did")
	assert.Equal(t, [2]bool{true, true}, settled("what are the benefits of all our clients", true), "nor are benefits compared")
	assert.Equal(t, [2]bool{true, true}, settled("what is the rate?", true))

	f := factsOf("what is the highest rate we sign so far")
	f.looksUp = true
	assert.Equal(t, "Only the AI compares all your clients' terms, and it is off, or its allowance is used up. Tell me whose you want to see, up to three clients at a time. The Companies page shows each client's fee.", f.answer())
	assert.False(t, f.tells(), "of no client there is anything to tell the AI")
	for q, tells := range map[string]bool{"the rate with Foobar": true, "is foobar's rate the highest?": true, "what is our average fee?": false} {
		assert.Equal(t, tells, factsOf(q).tells(), q)
	}
	assert.False(t, (*clientFacts)(nil).tells())
}

func tier(fee string, guarantee, payment int, limits ...string) api.CompanyTermsTier {
	t := api.CompanyTermsTier{Remarks: nullable.NewNullableWithValue("Ask Arif Rahman")} // people's words: never among them
	t.FeePercent.SetNull()
	t.GuaranteeDays.SetNull()
	t.PaymentTermsDays.SetNull()
	if fee != "" {
		t.FeePercent = nullable.NewNullableWithValue(fee)
	}
	if guarantee > 0 {
		t.GuaranteeDays = nullable.NewNullableWithValue(guarantee)
	}
	if payment > 0 {
		t.PaymentTermsDays = nullable.NewNullableWithValue(payment)
	}
	if len(limits) > 0 && limits[0] != "" {
		t.SalaryFrom = nullable.NewNullableWithValue(limits[0])
	}
	if len(limits) > 1 {
		t.SalaryBelow = nullable.NewNullableWithValue(limits[1])
	}
	return t
}

func termsOf(name, signed string, tiers ...api.CompanyTermsTier) api.CompanyTermsRow {
	r := api.CompanyTermsRow{CompanyId: "comp_" + name, CompanyName: name, Type: api.CompanyTypeClient, SalaryCurrency: "MYR", Tiers: tiers, OwnerId: nullable.NewNullableWithValue("user_1")}
	if day, err := time.Parse(time.DateOnly, signed); err == nil {
		r.SignedOn = nullable.NewNullableWithValue(openapi_types.Date{Time: day})
	}
	return r
}

// termsDoor has these companies' terms, and two colleagues.
type termsDoor []api.CompanyTermsRow

func (d termsDoor) Get(_ context.Context, _ authz.Principal, path string, _ url.Values, into any) error {
	switch out := into.(type) {
	case *api.CompanyTermsList:
		if path == "/v1/companies/terms" {
			out.Items = append(out.Items, d...)
		}
	case *api.UserList:
		out.Items = []api.UserSummary{{Id: "user_1", Name: "Farah Aziz"}, {Id: "user_2", Name: "Ben Tan"}}
	}
	return nil
}

func (termsDoor) Search(context.Context, authz.Principal, string, any, any) error { return nil }

func (termsDoor) Counts(context.Context, authz.Principal, string, any) ([]int, error) {
	return nil, nil
}

func (d termsDoor) rates(t *testing.T, line string) string {
	t.Helper()
	l := &looker{door: d, p: authz.NewPrincipal("t", "user_1", "", "Farah Aziz", api.RoleOwner), now: time.Date(2026, 12, 30, 4, 0, 0, 0, time.UTC), zone: time.UTC,
		names: map[string]string{}, called: map[string]string{}, needs: map[api.Permission]bool{}, find: func(context.Context, string) (inText, error) { return inText{}, nil }}
	got := l.readAll(t.Context(), []string{line})
	require.Len(t, got, 1)
	assert.True(t, l.needs[api.PermissionCompaniesRead] || strings.Contains(got[0].Text, "are not compared by") || strings.Contains(got[0].Text, "No one colleague"), "whoever may no longer see companies sees no such answer")
	return got[0].Text
}

var someTerms = termsDoor{
	termsOf("Bluewater Logistics", "2026-03-03", tier("20", 90, 30)),
	termsOf("Cahaya Pharma", "", tier("20", 90, 0)),
	termsOf("Harmoni Health", ""),
	termsOf("Maju Foods", "2025-11-20", tier("18", 60, 60)),
	termsOf("Northwind Trading", "2026-06-01", tier("18", 90, 30, "", "120000"), tier("25.5", 180, 30, "120000")),
	termsOf("Pelangi Retail", "2024-01-15", tier("", 30, 14)),
}

func TestAllClientsTermsSideBySide(t *testing.T) {
	t.Parallel()
	assert.Equal(t, `Clients with rates saved: 5.
Clients with no rate saved: 1: Harmoni Health.
Fee: highest 25.5%: Northwind Trading (yearly salary from MYR 120,000). Lowest 18%: Maju Foods; Northwind Trading (yearly salary below MYR 120,000). On average 19.9% (each company's own rates averaged first). How many companies have each: 25.5%: 1, 20%: 2, 18%: 2. Not saved for 1: Pelangi Retail.
Guarantee: longest 180 days: Northwind Trading (yearly salary from MYR 120,000). Shortest 30 days: Pelangi Retail. On average 81 days (each company's own rates averaged first). How many companies have each: 180 days: 1, 90 days: 3, 60 days: 1, 30 days: 1.
Time to pay after the invoice: longest 60 days: Maju Foods. Shortest 14 days: Pelangi Retail. On average 33.5 days (each company's own rates averaged first). How many companies have each: 60 days: 1, 30 days: 2, 14 days: 1. Not saved for 1: Cahaya Pharma.
The terms of each, highest fee first (a fee is a share of the yearly salary; from and below are yearly salaries too):
- Northwind Trading: Fee: 18% below MYR 120,000, 25.5% from MYR 120,000; Guarantee: 90 to 180 days; Payment within: 30 days; Signed: 1 Jun 2026
- Bluewater Logistics: Fee: 20%; Guarantee: 90 days; Payment within: 30 days; Signed: 3 Mar 2026
- Cahaya Pharma: Fee: 20%; Guarantee: 90 days
- Maju Foods: Fee: 18%; Guarantee: 60 days; Payment within: 60 days; Signed: 20 Nov 2025
- Pelangi Retail: Fee: no percentage saved; Guarantee: 30 days; Payment within: 14 days; Signed: 15 Jan 2024`, someTerms.rates(t, "rates"))
}

// firsts are the names in the order the terms of each are listed.
func firsts(text string) string {
	var out []string
	for _, line := range strings.Split(text, "\n") {
		if name, ok := strings.CutPrefix(line, "- "); ok {
			name, _, _ = strings.Cut(name, " ")
			out = append(out, strings.TrimSuffix(name, ":"))
		}
	}
	return strings.Join(out, " ")
}

func TestAllClientsTermsInTheOrderAskedFor(t *testing.T) {
	t.Parallel()
	for by, want := range map[string][2]string{ // what it is taken for, and who comes first
		"highest fee":                      {"highest fee", "Northwind Bluewater Cahaya Maju Pelangi"},
		"lowest fee":                       {"lowest fee", "Maju Northwind Bluewater Cahaya Pelangi"},
		"fee ascending":                    {"lowest fee", "Maju Northwind Bluewater Cahaya Pelangi"},
		"longest guarantee":                {"longest guarantee", "Northwind Bluewater Cahaya Maju Pelangi"},
		"shortest guarantee":               {"shortest guarantee", "Pelangi Maju Bluewater Cahaya Northwind"},
		"longest payment":                  {"longest payment", "Maju Bluewater Northwind Pelangi Cahaya"},
		"shortest payment":                 {"shortest payment", "Pelangi Bluewater Northwind Maju Cahaya"},
		"who pays the slowest":             {"longest payment", "Maju Bluewater Northwind Pelangi Cahaya"},
		"newest signed":                    {"newest signed", "Northwind Bluewater Maju Pelangi Cahaya"},
		"signed":                           {"newest signed", "Northwind Bluewater Maju Pelangi Cahaya"},
		"oldest signed":                    {"oldest signed", "Pelangi Maju Bluewater Northwind Cahaya"},
		"fee, latest first":                {"newest signed", "Northwind Bluewater Maju Pelangi Cahaya"},
		"25% fee, longest guarantee first": {"longest guarantee", "Northwind Bluewater Cahaya Maju Pelangi"},
	} {
		got := someTerms.rates(t, "rates | by: "+by)
		assert.Contains(t, got, "\nThe terms of each, "+want[0]+" first (", by)
		assert.Equal(t, want[1], firsts(got), by)
	}
	assert.Equal(t, `Terms are not compared by "city", but by: highest or lowest fee, longest or shortest guarantee, longest or shortest payment, newest or oldest signed.`, someTerms.rates(t, "rates | by: city"))
	assert.Contains(t, someTerms.rates(t, "rates | sort: newest signed"), "The terms of each, newest signed first")
}

func TestAllClientsTermsOfSomeTimeOrSomeone(t *testing.T) {
	t.Parallel()
	for line, want := range map[string]string{
		"rates | from: 2026-01-01":                  "Clients with rates saved that were signed since 1 Jan 2026: 2. Not counted: 1 with no signing date saved.",
		"rates | to: 2025-12-31":                    "Clients with rates saved that were signed up to 31 Dec 2025: 2. Not counted: 1 with no signing date saved.",
		"rates | from: 2026-03-03 | to: 2026-03-03": "Clients with rates saved that were signed from 3 Mar 2026 to 3 Mar 2026: 1. Not counted: 1 with no signing date saved.",
		"rates | from: 2027-01-01":                  "Clients with rates saved that were signed since 1 Jan 2027: 0. Not counted: 1 with no signing date saved.",
		"rates | owner: me":                         "Clients with rates saved: 5.",
		"rates | owner: Ben Tan":                    "Clients with rates saved: 0.",
		"rates | owner: none":                       "Clients with rates saved: 0.",
	} {
		got, _, _ := strings.Cut(someTerms.rates(t, line), "\n")
		assert.Equal(t, want, got, line)
	}
	assert.NotContains(t, someTerms.rates(t, "rates | from: 2026-01-01"), "no rate saved", "those without terms were signed at no time")
	assert.Contains(t, someTerms.rates(t, "rates | owner: Ben"), "Clients with rates saved: 0.")

	prospect, usd := termsOf("Suria Foods", "", tier("30", 0, 0)), termsOf("Rimbun Digital", "", tier("22", 0, 0, "", "50000"), tier("24", 0, 0, "50000", "90000"), tier("", 0, 0, "90000"))
	prospect.Type, prospect.OwnerId, usd.SalaryCurrency = api.CompanyTypeProspect, nullable.NewNullNullable[string](), "USD"
	two := termsDoor{prospect, usd}
	got := two.rates(t, "rates")
	assert.Contains(t, got, "Companies with rates saved: 2 (1 client, 1 prospect).")
	assert.Contains(t, got, "highest 30%: Suria Foods. Lowest 22%: Rimbun Digital (yearly salary below USD 50,000).")
	assert.Contains(t, got, "Guarantee: saved for none of these.")
	assert.Contains(t, got, "- Suria Foods (prospect): Fee: 30%")
	assert.Contains(t, got, "- Rimbun Digital: Fee: 22% below USD 50,000, 24% from USD 50,000 to below USD 90,000")
	assert.Contains(t, two.rates(t, "rates | owner: none"), "Companies with rates saved: 1 (1 prospect).")
	assert.Contains(t, two.rates(t, "rates | owner: none"), "Fee: the same with all 1 of them that have it, 30%: Suria Foods.")
}

// With many clients the figures are of them all, and only some are listed.
func TestManyClientsTermsAreCountedInAll(t *testing.T) {
	t.Parallel()
	var many termsDoor
	for i := range 60 {
		many = append(many, termsOf("Contoh Client "+string(rune('A'+i/26))+string(rune('A'+i%26)), "2026-01-01", tier([]string{"15", "20", "25"}[i%3], 90, 30)))
	}
	many[50].Tiers[0].FeePercent = nullable.NewNullableWithValue("33")
	for i := range 12 {
		many = append(many, termsOf("Contoh None "+string(rune('A'+i)), ""))
	}
	got := many.rates(t, "rates")
	assert.Contains(t, got, "Clients with rates saved: 60.")
	assert.Contains(t, got, "Clients with no rate saved: 12: Contoh None A; Contoh None B; Contoh None C; Contoh None D; Contoh None E; Contoh None F; Contoh None G; Contoh None H; Contoh None I; Contoh None J; and 2 more.")
	assert.Contains(t, got, "Fee: highest 33%: Contoh Client BY. Lowest 15%: Contoh Client AA; Contoh Client AD;")
	assert.Contains(t, got, "; and 10 more. On average 20.1%")
	assert.Contains(t, got, "How many companies have each: 33%: 1, 25%: 19, 20%: 20, 15%: 20.")
	assert.Contains(t, got, "Guarantee: the same with all 60 of them that have it, 90 days: Contoh Client AA;")
	assert.Contains(t, got, "\n- Contoh Client BY: Fee: 33%;")
	assert.Equal(t, 25, strings.Count(got, "\n- "))
	assert.True(t, strings.HasSuffix(got, "\n(the first 25 of 60; HyPlug's Companies page shows every client's fee beside its name)"), got[len(got)-120:])
	assert.Less(t, len(got), lookUpChars, "none of it is cut")
}
