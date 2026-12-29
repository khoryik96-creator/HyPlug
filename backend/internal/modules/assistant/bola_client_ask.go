package assistant

// What a chat question asks of what is saved of a client (1.299.0): "what
// rate did we sign with Northwind?", "what are Northwind's benefits?", "how
// many days of annual leave do they give?". Pure: the words of such a
// question, and which client it names. bola_client_facts.go answers it.

import (
	"slices"
	"strings"
)

// NamedClient is a client a question may mean, and what is saved of them.
type NamedClient struct {
	ID, Name              string
	Core                  string // the name as compared: small letters, no accents, the legal form left out
	HasTerms, HasBenefits bool
}

// ClientAsk is what a question asks of what is saved of a client.
type ClientAsk struct {
	Terms, Benefits bool
	Items           []string // the benefits or steps asked for by name, by their keys
	Things          []string // anything else a client may give ("parking"), looked for in what is saved
	Outright        bool     // in words that ask for nothing else ("fee", "benefits"), not only by one that may be about a job ("hybrid")
	Fee             bool     // such words of the terms: only a client's can be meant
	Points          bool     // "their": the one asked about just before, or the one open
	Here            bool     // "this client", "this job": the one open
	Ours            bool     // "we", "our", "client": about a client, though none is named
	Rest            []string // the words that are more than such a question: HyPlug alone does not answer it
	restAt          []int    // where each of Rest stands in the question
}

// Any reports a question that asks for something of a client's.
func (a ClientAsk) Any() bool { return a.Terms || a.Benefits }

// Clear reports a question that surely asks it of the client it names: in
// words that ask for nothing else, or with nothing about a job or a person.
func (a ClientAsk) Clear() bool {
	return a.Any() && (a.Outright || !slices.ContainsFunc(a.Rest, func(w string) bool { return aboutAJob[w] }))
}

// The words of such a question, a line for each thing asked: a benefit or
// step by its key in HyPlug's own list; "thing" is any other that a client
// may give (clientThings), looked for in what is saved.
var clientPhrases = phrasesOf(map[string]string{
	"terms": `terms of business, business terms, terms and conditions, terms, tob, rate, rates, rate card, fee, fees, placement fee, placement fees, recruitment fee,
		recruitment fees, agency fee, agency fees, service fee, service fees, success fee, professional fee, professional fees, search fee, fee structure, fee percentage,
		commission rate, commission rates, retainer, retainer fee, percentage, percentages, percent, pricing, price,
		charge, charges, charged, charging, guarantee, guarantees, guarantee period, guaranteed period, replacement, replacement period, warranty, warranty period,
		rebate, payment, payment terms, payment term, credit terms, credit term, credit period, payment period, payment days, kadar, yuran, caj, terma, jaminan, tempoh jaminan, tempoh bayaran`,
	"benefits": `benefits, benefit, staff benefits, employee benefits, company benefits, perks, perk, entitlement, entitlements, faedah, manfaat, kemudahan,
		offer their staff, offer staff, offer their employees, offer employees, give their staff, give staff, give their employees, give employees`,
	"annual_leave": `annual leave, annual leaves, annual leave days, al, al days, leave days, days of leave, days leave, leave entitlement, leave policy, leave,
		leaves, vacation, vacation days, days off, pto, cuti tahunan, cuti`,
	"other_leave": `other leave, other leaves, miscellaneous leave`,
	"medical": `medical, medical card, medical coverage, medical cover, medical insurance, medical benefits, medical benefit, medical claim, medical claims, insurance,
		insurance coverage, insurance cover, health insurance, health coverage, health cover, hospitalisation, hospitalization, outpatient, panel clinic, panel clinics,
		clinic, gp, guarantee letter, coverage, perubatan, insurans, insuran`,
	"work_mode": `work mode, working mode, work arrangement, working arrangement, work arrangements, hybrid, wfh, wfo, work from home, work from office, working from home,
		remote, onsite, on site, office days, days in office, days in the office, kerja dari rumah`,
	"working_hours":     `working hours, work hours, office hours, working hour, working time, working days, flexi hours, flexible hours, flexi, flexitime, hours, waktu kerja, waktu bekerja, masa kerja`,
	"dental_optical":    `dental, optical, dentist, dental benefits, dental coverage, dental and optical, glasses, spectacles, gigi`,
	"fixed_bonus":       `fixed bonus, contractual bonus, guaranteed bonus, 13th month, thirteenth month, aws`,
	"performance_bonus": `performance bonus, variable bonus`,
	"other_bonus":       `other bonus, miscellaneous bonus, sign on bonus, signing bonus, joining bonus, retention bonus, referral bonus`,
	"bonus":             `bonus, bonuses, annual bonus, yearly bonus, bonus structure`,
	"commission":        `commission, commissions, commission structure, incentive, incentives, komisen`,
	"special":           `special benefits, special benefit, other benefits, other perks`,
	"reference_check":   `reference check, reference checks, reference checking`,
	"background_check":  `background check, background checks, background screening, background checking`,
	"health_screening":  `health screening, medical check up, medical checkup, medical check, health check, pre employment medical`,
	"payslips":          `payslip, payslips, pay slips, pay slip, slip gaji`,
	"identity":          `nric, passport copy`,
	"education":         `education certificate, education certificates, highest education certificate, certificates`,
	"pre_offer":         `pre offer, pre offer process, pre offer steps, preoffer, process before an offer, process before offer, steps before an offer, steps before offer, before an offer, before offer, offer process`,
})

// clientThings are other things a client may give, by the word asked with,
// and what to look for in what is saved: words that begin so.
var clientThings = map[string][]string{
	"parking": {"park", "season pass"}, "car park": {"park", "season pass"},
	"allowance": {"allowance"}, "allowances": {"allowance"}, "elaun": {"allowance", "elaun"},
	"meal": {"meal", "lunch", "food"}, "meals": {"meal", "lunch", "food"}, "lunch": {"meal", "lunch", "food"},
	"phone": {"phone", "mobile", "handphone"}, "handphone": {"phone", "mobile", "handphone"}, "mobile": {"phone", "mobile", "handphone"},
	"laptop": {"laptop", "computer"}, "transport": {"transport", "travel", "petrol", "mileage", "toll"}, "transportation": {"transport", "travel", "petrol", "mileage", "toll"},
	"petrol": {"petrol", "fuel", "mileage"}, "mileage": {"mileage", "petrol"}, "toll": {"toll"}, "travel": {"travel", "transport"}, "travelling": {"travel", "transport"},
	"gym": {"gym", "fitness", "wellness", "sport"}, "wellness": {"wellness", "gym", "fitness"},
	"epf": {"epf", "kwsp"}, "kwsp": {"epf", "kwsp"}, "pension": {"pension", "epf", "retire"},
	"esop": {"esop", "esos", "share", "stock"}, "esos": {"esop", "esos", "share", "stock"}, "shares": {"esop", "esos", "share", "stock"},
	"training": {"training", "course", "learning"}, "overtime": {"overtime", "ot"}, "ot": {"overtime", "ot"},
	"shift": {"shift"}, "shifts": {"shift"}, "relocation": {"relocat"}, "housing": {"housing", "accommodation"}, "accommodation": {"housing", "accommodation"},
	"childcare": {"childcare", "child", "nursery"}, "public holiday": {"public holiday"}, "public holidays": {"public holiday"},
	"sick leave": {"sick", "medical leave", "mc"}, "medical leave": {"sick", "medical leave", "mc"}, "mc": {"sick", "medical leave", "mc"}, "cuti sakit": {"sick", "medical leave", "mc", "sakit"},
	"hospitalisation leave": {"hospitali"}, "hospitalization leave": {"hospitali"}, "maternity": {"matern"}, "maternity leave": {"matern"}, "cuti bersalin": {"matern", "bersalin"},
	"paternity": {"patern"}, "paternity leave": {"patern"}, "parental leave": {"parental", "matern", "patern"}, "compassionate leave": {"compassion", "bereave"},
	"marriage leave": {"marri", "wedding"}, "birthday leave": {"birthday"}, "study leave": {"study", "exam"}, "unpaid leave": {"unpaid"}, "replacement leave": {"replacement", "in lieu"},
}

// maybeAJob are single words that may as well be about a job or a candidate
// ("find medical sales managers", "is she ok with hybrid?"): alone, they do
// not make a question one about a client.
var maybeAJob = wordSet(`medical hybrid remote onsite hours phone mobile handphone laptop training travel travelling shift shifts clinic gp coverage certificates shares transport
	transportation housing accommodation pension meal meals lunch commission commissions incentive incentives payslip payslips nric mc petrol mileage toll gym wellness price price percent
	percentage percentages warranty replacement payment charge charges relocation childcare flexi hospitalisation hospitalization outpatient glasses spectacles maternity paternity insurance insurans insuran`)

// bonusItems are what "the bonus" asks for.
var bonusItems = []string{"fixed_bonus", "performance_bonus", "other_bonus"}

// clientFiller are the words such a question is made of besides: they ask
// for nothing more.
var clientFiller = wordSet(`a about actually again agree agreed all allow allows also ah am an and any anything are as ask asking at available bagi be been before being berapa bisa boleh bola
	but by can check company confirm could current currently customer dan dapat de dengan details di did do does doing done each earlier exactly existing find for from full get gets getting
	give given gives giving got had has have having hello hey hi how i if in info information into is it its just kami kasi kat ke kindly kita know lah last latest let lets like list la
	look looking lookup long many may me mean might much my need no not now of offer offered offering offers ok okay on one or our ours out over pay paying per perm permanent placement placements period please pls plz provide provided
	provides quick quickly re right s saved say says see set share short should show shows sini so some staff employee employees employer still summarise summarize summary sure syarikat tell
	thank thanks that the their theirs them then there these they thing things this those to today told total type u under until up us use usually wanna want was we were what whats when where
	whether which who will with work working would yang year years yearly month monthly months day days d don dont doesn isn ll m t ve yes yet you your client clients klien apa ada adakah pelanggan mereka saya nak tahu tolong`)

// weakTerms ask for the terms when nothing else is asked ("what did we sign with Northwind?").
var weakTerms = wordSet(`sign signed signing agreement agreements contract contracts deal perjanjian kontrak`)

// otherRates are rates that are no fee ("fill rate"), said just before the word.
var otherRates = wordSet(`fill success conversion hit acceptance placement response exchange win retention turnover interview submission hourly daily day offer reply open click drop interest
	tax attrition closing growth show pass failure completion churn market salary going heart placed filled hiring rejection dropout inflation base`)

// moneyEarned are words of a question about fees earned, not agreed: the
// Revenue page's, or the AI's to say so.
var moneyEarned = wordSet(`earn earned earning earnings bill billed billing invoice invoices invoiced revenue collect collected owe owed owes owing outstanding forecast overdue unpaid paid received made profit hasil`)

// aboutAJob are words of a question about jobs or people, in which a word
// such as "medical" or "hybrid" names no benefit.
var aboutAJob = wordSet(`job jobs role roles position positions vacancy vacancies opening openings candidate candidates cv cvs resume resumes experience experienced skill skills
	find search source sourcing shortlist hire interview interviews him her he she his`)

// pointing are the words that mean a client named before, or the one open.
var pointing = wordSet(`their theirs they them mereka its`)

func wordSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[w] = true
	}
	return out
}

// clientPhrase is one way to ask for something.
type clientPhrase struct {
	words []string
	asks  string
}

// phrasesOf are the phrases by their first word, the longest first.
func phrasesOf(in map[string]string) map[string][]clientPhrase {
	out := map[string][]clientPhrase{}
	for thing := range clientThings {
		w := strings.Fields(thing)
		out[w[0]] = append(out[w[0]], clientPhrase{words: w, asks: "thing"})
	}
	for asks, list := range in {
		for _, one := range strings.Split(list, ",") {
			if w := strings.Fields(one); len(w) > 0 {
				out[w[0]] = append(out[w[0]], clientPhrase{words: w, asks: asks})
			}
		}
	}
	for _, list := range out {
		slices.SortFunc(list, func(a, b clientPhrase) int { return len(b.words) - len(a.words) })
	}
	return out
}

// phraseAt is the longest phrase that begins at i, none of its words taken.
func phraseAt(said []string, taken []bool, i int) (clientPhrase, bool) {
	for _, p := range clientPhrases[said[i]] {
		if i+len(p.words) <= len(said) && slices.Equal(said[i:i+len(p.words)], p.words) && !slices.Contains(taken[i:i+len(p.words)], true) {
			return p, true
		}
	}
	return clientPhrase{}, false
}

// AskOfClient is what the words of a question (findquery.Words) ask of what
// is saved of a client; taken are those of the clients' names.
func AskOfClient(said []string, taken []bool) ClientAsk {
	if taken == nil {
		taken = make([]bool, len(said))
	}
	at := func(i int) string {
		switch {
		case i < 0 || i >= len(said):
			return ""
		case taken[i]:
			return nameWord
		}
		return said[i]
	}
	var a ClientAsk
	we := slices.ContainsFunc(said, func(w string) bool {
		return w == "we" || w == "our" || w == "us" || w == "ours" || w == "kita" || w == "kami"
	})
	a.Ours = we || slices.ContainsFunc(said, func(w string) bool { return w == "client" || w == "customer" || w == "klien" || w == "pelanggan" })
	weak := false
	for i := 0; i < len(said); i++ {
		if taken[i] || slices.Contains(legalWords, said[i]) {
			continue
		}
		p, ok := phraseAt(said, taken, i)
		if ok && !meansOther(p, at, i) {
			said, asks := strings.Join(p.words, " "), p.asks
			if asks == "commission" && we { // "what commission do we get from Northwind?": our fee
				asks = "terms"
			}
			switch asks {
			case "terms":
				a.Terms = true
			case "benefits":
				a.Benefits = true
			case "bonus":
				a.Benefits = true
				a.add(bonusItems...)
			case "thing":
				a.Benefits = true
				if !slices.Contains(a.Things, said) {
					a.Things = append(a.Things, said)
				}
			default:
				a.Benefits = true
				a.add(asks)
			}
			a.Outright = a.Outright || !maybeAJob[said]
			a.Fee = a.Fee || asks == "terms" && !maybeAJob[said]
			i += len(p.words) - 1
			continue
		}
		switch w := said[i]; {
		case isOneOf(w, "this", "that", "the") && isOneOf(at(i+1), "job", "role", "position", "vacancy", "client", "company", "customer"):
			a.Here = true
			i++
		case isOneOf(w, "this", "that") && at(i+1) == "one":
			a.Here = true
			i++
		case w == "here" || w == "sini":
			a.Here = true
		case w == "remind" && at(i+1) == "me" && isOneOf(at(i+2), "what", "whats", "how", "which", "of"): // never "remind me to send them the terms"
			i++
		case pointing[w]:
			a.Points = true
		case weakTerms[w]:
			weak = true
		case clientFiller[w]:
		default:
			a.Rest, a.restAt = append(a.Rest, w), append(a.restAt, i)
		}
	}
	if weak && !a.Any() && len(a.Rest) == 0 && (a.Ours || slices.Contains(taken, true)) {
		a.Terms, a.Outright, a.Fee = true, true, true
	}
	if a.Terms && slices.ContainsFunc(said, func(w string) bool { return moneyEarned[w] }) { // "what fees did we earn from Northwind?"
		a.Terms, a.Fee = false, false
	}
	if slices.ContainsFunc(a.Rest, func(w string) bool { return isOneOf(w, "remind", "reminder", "ingatkan", "note") }) { // "remind me to send them our terms": something to do, for the AI
		a.Terms, a.Benefits, a.Fee, a.Outright = false, false, false, false
	}
	return a
}

func (a *ClientAsk) add(items ...string) {
	for _, it := range items {
		if !slices.Contains(a.Items, it) {
			a.Items = append(a.Items, it)
		}
	}
}

// nameWord stands for a word of a client's name.
const nameWord = "\x00name"

func isOneOf(w string, of ...string) bool { return w != "" && slices.Contains(of, w) }

// meansOther reports words that mean something else here: "fill rate", "rate
// this candidate", "in terms of", "who is in charge", "why did she leave?".
func meansOther(p clientPhrase, at func(int) string, i int) bool {
	if len(p.words) > 1 {
		return false
	}
	before, after := at(i-1), at(i+1)
	switch p.words[0] {
	case "rate", "rates":
		if otherRates[before] || isOneOf(before, "you", "to", "please", "would", "should", "could", "can", "i", "they", "client", "clients", "did", "u") {
			return true
		}
		return isOneOf(after, "this", "that", "these", "him", "her", "them", "my", "the", "candidate", "candidates", "cv", "of")
	case "terms":
		return before == "in" && after == "of"
	case "charge", "charges":
		return before == "in" || after == "of"
	case "leave", "leaves": // "why did she leave Northwind?"
		return isOneOf(before, "to", "did", "does", "do", "they", "people", "who", "why", "he", "she", "i", "we", "you", "will", "would", "can", "could", "not", "staff", "employees", "it") ||
			after == nameWord && !isOneOf(before, "much", "many", "the", "of", "paid", "what", "which") ||
			after != "" && after != nameWord && !clientFiller[after] || isOneOf(after, "the", "my", "a", "their", "this", "it", "here")
	}
	return false
}

// clientSpan is where a question names a client: the words said[from:to],
// and which clients they may mean (more than one: it cannot be told).
type clientSpan struct {
	from, to int
	of       []NamedClient
}

// ClientsNamed are the clients a question names, by their whole name without
// the legal form or by the words it begins with ("Northwind" is Northwind
// Trading Sdn Bhd), the longest name first where they overlap; and which
// words of the question those are.
func ClientsNamed(said []string, found []NamedClient) ([]clientSpan, []bool) {
	type match struct {
		clientSpan
		whole bool
	}
	var all []match
	for i := range said {
		best, whole := 0, false
		var of []NamedClient
		for _, c := range found {
			core := strings.Fields(c.Core)
			k := 0
			for k < len(core) && i+k < len(said) && core[k] == said[i+k] {
				k++
			}
			if k == 0 || !tellsAClient(core[:k], k == len(core)) {
				continue
			}
			switch w := k == len(core); {
			case k > best || k == best && w && !whole:
				best, whole, of = k, w, []NamedClient{c}
			case k == best && w == whole:
				of = append(of, c)
			}
		}
		if best > 0 {
			all = append(all, match{clientSpan{i, i + best, of}, whole})
		}
	}
	slices.SortStableFunc(all, func(a, b match) int { return (b.to - b.from) - (a.to - a.from) })
	taken := make([]bool, len(said))
	var out []clientSpan
	for _, m := range all {
		if slices.Contains(taken[m.from:m.to], true) {
			continue
		}
		for i := m.from; i < m.to; i++ {
			taken[i] = true
		}
		out = append(out, m.clientSpan)
	}
	slices.SortFunc(out, func(a, b clientSpan) int { return a.from - b.from })
	return out, taken
}

// notAName are words that begin many names, or stand for none.
var notAName = wordSet(`hr kumpulan syarikat pt cv it ai kl my sg job jobs role one new top best the of and for`)

// tellsAClient reports words that name a client: never only words such a
// question is made of ("Medical Supplies" in "their medical cover"), and for
// the beginning of a longer name, not only common ones ("Global").
func tellsAClient(w []string, whole bool) bool {
	own := slices.ContainsFunc(w, func(x string) bool {
		return !clientFiller[x] && !notAName[x] && len(clientPhrases[x]) == 0 && !weakTerms[x]
	})
	if whole || !own {
		return own
	}
	return len(w) > 1 || len([]rune(w[0])) >= 3 && !slices.Contains(commonWords, w[0])
}

// oneOf are the clients a span may mean, those with what is asked for saved
// first in line: "Northwind" is Northwind Trading when it alone of the
// Northwinds has terms saved. One left: that one.
func (s clientSpan) oneOf(ask ClientAsk) []NamedClient {
	if len(s.of) < 2 {
		return s.of
	}
	var saved []NamedClient
	for _, c := range s.of {
		if ask.Terms && c.HasTerms || ask.Benefits && c.HasBenefits {
			saved = append(saved, c)
		}
	}
	if len(saved) > 0 {
		return sameName(saved)
	}
	return sameName(s.of)
}

// sameName keeps the first of clients that all have the same name: asking
// which one is meant would name it twice.
func sameName(of []NamedClient) []NamedClient {
	for _, c := range of[1:] {
		if c.Core != of[0].Core {
			return of
		}
	}
	return of[:1]
}
