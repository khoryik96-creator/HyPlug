package assistant

// The words recruiters ask a client's terms and benefits with (1.299.0), in
// English and Malay: bola_client_ask.go reads a question with them. To teach
// Bola another way to ask for something, add it here and to the tests.

import (
	"slices"
	"strings"
	"unicode"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/findquery"
)

// The words of such a question, a line for each thing asked: a benefit or
// step by its key in HyPlug's own list; "thing" is any other that a client
// may give (clientThings), looked for in what is saved.
var clientPhrases = phrasesOf(map[string]string{
	"terms": `terms of business, business terms, terms and conditions, terms, tob, rate, rates, rate card, fee, fees, placement fee, placement fees, recruitment fee,
		recruitment fees, agency fee, agency fees, service fee, service fees, success fee, professional fee, professional fees, search fee, fee structure, fee percentage,
		finder fee, finders fee, finder s fee, introduction fee, referral fee,
		commission rate, commission rates, retainer, retainer fee, percentage, percentages, percent, pricing, price,
		charge, charges, charged, charging, guarantee, guarantees, guarantee period, guaranteed period, replacement, replacement period, warranty, warranty period,
		rebate, payment, payment terms, payment term, credit terms, credit term, credit period, credit days, days credit, days of credit, payment period, payment days,
		kadar, yuran, caj, terma, jaminan, tempoh jaminan, tempoh bayaran`,
	"benefits": `benefits, benefit, staff benefits, employee benefits, company benefits, benefits package, benefit package, compensation and benefits, comp and ben, comp and benefits,
		perks, perk, entitlement, entitlements, faedah, manfaat, kemudahan,
		offer their staff, offer staff, offer their employees, offer employees, give their staff, give staff, give their employees, give employees`,
	"annual_leave": `annual leave, annual leaves, annual leave days, al, al days, leave days, days of leave, days leave, leave entitlement, leave policy, leave,
		leaves, vacation, vacation days, days off, pto, cuti tahunan, cuti`,
	"other_leave": `other leave, other leaves, miscellaneous leave`,
	"medical": `medical, medical card, medical coverage, medical cover, medical insurance, medical benefits, medical benefit, medical claim, medical claims, insurance,
		insurance coverage, insurance cover, health insurance, health coverage, health cover, hospitalisation, hospitalization, outpatient, panel clinic, panel clinics,
		clinic, gp, guarantee letter, coverage, ghs, gtl, gpa, hosp, perubatan, insurans, insuran`,
	"work_mode": `work mode, working mode, work arrangement, working arrangement, work arrangements, hybrid, hybrid work, hybrid working, hybrid arrangement, wfh, wfo, work from home,
		work from office, working from home, remote, remote work, remote working, onsite, on site, office days, days in office, days in the office, days a week in the office,
		days a week in office, in the office, in office, kerja dari rumah`,
	"working_hours": `working hours, work hours, office hours, working hour, working time, working days, flexi hours, flexible hours, flexi, flexitime, hours,
		work on saturday, work on saturdays, work saturdays, work on weekends, work weekends, work on weekend, day week, day work week, days a week, waktu kerja, waktu bekerja, masa kerja`,
	"dental_optical":    `dental, optical, dentist, dental benefits, dental coverage, dental and optical, glasses, spectacles, gigi`,
	"fixed_bonus":       `fixed bonus, contractual bonus, guaranteed bonus, 13th month, thirteenth month, aws`,
	"performance_bonus": `performance bonus, variable bonus`,
	"other_bonus":       `other bonus, other bonuses, miscellaneous bonus`,
	"bonus":             `bonus, bonuses, annual bonus, yearly bonus, bonus structure`,
	"commission":        `commission, commissions, commission structure, incentive, incentives, komisen`,
	"special":           `special benefits, special benefit, other benefits, other perks`,
	"reference_check":   `reference check, reference checks, reference checking`,
	"background_check":  `background check, background checks, background screening, background checking`,
	"health_screening":  `health screening, medical check up, medical checkup, medical check, health check, pre employment medical`,
	"payslips":          `payslip, payslips, pay slips, pay slip, slip gaji`,
	"identity":          `nric, passport copy`,
	"education":         `education certificate, education certificates, highest education certificate, certificates`,
	"pre_offer": `pre offer, pre offer process, pre offer steps, preoffer, process before an offer, process before offer, steps before an offer, steps before offer, before an offer,
		before offer, before the offer, offer process`,
})

// clientThings are other things a client may give, by the word asked with,
// and what to look for in what is saved: words that begin so, or the whole
// word where a space ends it ("car " is no "card").
var clientThings = withAllowances(map[string][]string{
	"parking": {"park", "season pass"}, "car park": {"park", "season pass"}, "car": {"car ", "cars ", "vehicle"}, "company car": {"car ", "cars ", "vehicle"},
	"allowance": {"allowance", "elaun"}, "allowances": {"allowance", "elaun"}, "elaun": {"allowance", "elaun"},
	"meal": {"meal", "lunch", "food"}, "meals": {"meal", "lunch", "food"}, "lunch": {"meal", "lunch", "food"}, "food": {"meal", "lunch", "food"}, "snacks": {"snack", "pantry"}, "pantry": {"snack", "pantry"},
	"phone": {"phone", "mobile", "handphone"}, "handphone": {"phone", "mobile", "handphone"}, "mobile": {"phone", "mobile", "handphone"}, "internet": {"internet", "broadband"},
	"laptop": {"laptop", "computer"}, "transport": {"transport", "travel", "petrol", "mileage", "toll"}, "transportation": {"transport", "travel", "petrol", "mileage", "toll"},
	"petrol": {"petrol", "fuel", "mileage"}, "mileage": {"mileage", "petrol"}, "toll": {"toll"}, "travel": {"travel", "transport"}, "travelling": {"travel", "transport"}, "outstation": {"outstation", "travel"},
	"gym": {"gym", "fitness", "wellness", "sport"}, "wellness": {"wellness", "gym", "fitness"}, "uniform": {"uniform"}, "discount": {"discount"}, "loan": {"loan"},
	"epf": {"epf", "kwsp"}, "kwsp": {"epf", "kwsp"}, "socso": {"socso", "perkeso"}, "pension": {"pension", "epf", "retire"}, "increment": {"increment"}, "increments": {"increment"},
	"esop": {"esop", "esos", "shares ", "stock"}, "esos": {"esop", "esos", "shares ", "stock"}, "shares": {"esop", "esos", "shares ", "stock"},
	"training": {"training", "course", "learning"}, "overtime": {"overtime", "ot "}, "ot": {"overtime", "ot "},
	"shift": {"shift"}, "shifts": {"shift"}, "relocation": {"relocat"}, "housing": {"housing", "accommodation"}, "accommodation": {"housing", "accommodation"},
	"visa": {"visa", "work permit", "work pass", "employment pass"}, "work permit": {"visa", "work permit", "work pass", "employment pass"}, "work pass": {"visa", "work permit", "work pass", "employment pass"},
	"sign on bonus": {"sign on", "signing", "joining"}, "signing bonus": {"sign on", "signing", "joining"}, "joining bonus": {"sign on", "signing", "joining"},
	"retention bonus": {"retention"}, "referral bonus": {"referral"}, "childcare": {"childcare", "child", "nursery"}, "company trip": {"trip"}, "notice period": {"notice"}, "probation": {"probation"}, "probation period": {"probation"},
	"public holiday": {"public holiday"}, "public holidays": {"public holiday"},
	"sick leave": {"sick", "medical leave", "mc "}, "medical leave": {"sick", "medical leave", "mc "}, "mc": {"sick", "medical leave", "mc "}, "cuti sakit": {"sick", "medical leave", "mc ", "sakit"},
	"hospitalisation leave": {"hospitali"}, "hospitalization leave": {"hospitali"}, "maternity": {"matern"}, "maternity leave": {"matern"}, "cuti bersalin": {"matern", "bersalin"},
	"paternity": {"patern"}, "paternity leave": {"patern"}, "parental leave": {"parental", "matern", "patern"}, "compassionate leave": {"compassion", "bereave"},
	"marriage leave": {"marri", "wedding"}, "birthday leave": {"birthday"}, "study leave": {"study", "exam "}, "unpaid leave": {"unpaid"}, "replacement leave": {"replacement", "in lieu"},
})

// withAllowances adds "travel allowance" and the like, one thing each.
func withAllowances(things map[string][]string) map[string][]string {
	for _, kind := range strings.Fields(`car transport transportation travel travelling outstation petrol mileage toll meal meals food lunch phone handphone mobile internet
		housing accommodation parking laptop shift overtime ot relocation childcare gym wellness uniform training`) {
		things[kind+" allowance"] = things[kind]
	}
	return things
}

// maybeAJob are ways of asking that may as well be about a job or a person
// ("find medical sales managers", "is she ok with hybrid?"): alone, they do
// not make a question one about a client.
var maybeAJob = phraseSet(`medical, hybrid, hybrid work, hybrid working, hybrid arrangement, remote, remote work, remote working, onsite, on site, in the office, in office, hours, day week, days a week,
	work on saturday, work on saturdays, work saturdays, work on weekends, work weekends, work on weekend, phone, mobile, handphone, laptop, internet, training, travel, travelling, outstation, shift, shifts, clinic, gp,
	coverage, certificates, shares, transport, transportation, housing, accommodation, pension, meal, meals, food, lunch, snacks, pantry, car, uniform, discount, loan, visa, work permit, work pass, notice period,
	probation, probation period, commission, commissions, incentive, incentives, payslip, payslips, nric, mc, aws, petrol, mileage, toll, gym, wellness, price, percent, percentage, percentages, warranty,
	replacement, payment, charge, charges, relocation, childcare, flexi, hospitalisation, hospitalization, outpatient, glasses, spectacles, maternity, paternity, insurance, insurans, insuran, increment, increments`)

// bonusItems are what "the bonus" asks for.
var bonusItems = []string{"fixed_bonus", "performance_bonus", "other_bonus"}

// clientFiller are the words such a question is made of besides: they ask
// for nothing more.
//
//nolint:misspell // "teh" is how it is typed.
var clientFiller = wordSet(`a about actual actually again agree agreed all allow allows also ah am an and any anything are as ask asking at available be been before being bola but by can check company confirm
	correct could current currently customer de detail details did do does doing done each earlier every everything exactly existing fetch for from full get gets getting give given gives giving got had has have having
	hello hey hi how i if in info information into is it just kindly know last latest let lets like list look looking lookup long many may me mean might much my need no not now of offer offered offering offers ok okay
	on one only or our ours out over pay paying pays per perm permanent placement placements period please provide provided provides pull quick quickly re right s saved say says see set share short should show shows
	so some staff employee employees employer still summarise summarize summary sure tell thank thanks that the theirs then there these thing things this those to today told total type under until up us use
	usually want was we were what whats when where whether which who will with work working would year years yearly month monthly months day days don doesn isn ll t ve yes yet you your client clients customers companies
	example instance pls plz abt btw bro cud da eh gimme hmm hows hw la lah lemme m shud teh thx tis tq ty u wanna wat wht wif wit wud d r
	ada adakah apa apakah bagi berapa berapakah bisa boleh bulan dan dapat dari dengan di hari ini itu kami kasi kat ke kita klien mereka nak ni pekerja pelanggan punya saya sini staf syarikat tahu tahun tolong tu untuk yang`)

// everyDetail are words that ask for all that is saved of the benefits, not
// for it in short: "show me the full list".
var everyDetail = wordSet(`full complete detailed everything extensive extended entire whole lengkap penuh terperinci`)

// besideDetail go with them alone: "the longer version please".
var besideDetail = wordSet(`version listing breakdown button`)

// goesOn are the words that beside a client's name ask the same again: "and
// Bluewater?", "what about Northwind", "for Northwind please".
var goesOn = wordSet(`and also plus then dan what about how for with at the same too as well ok okay please pls plz ah lah one client company now untuk bagi dengan pula hey bola`)

// The words that go with what is asked, and ask for nothing more beside it.
var (
	besideTerms    = wordSet(`find quote salary salaries above below less more than between range band tier tiers bracket brackets basic gross`)
	besideBenefits = wordSet(`find grade grades level levels policy policies package contribution contributions free paid entitled eligible scheme plan amount amounts
		cover covers covered include includes included`)
	besideMedical  = wordSet(`cover covers covered including claim claims limit limits panel family spouse spouses wife husband child children kids parents dependant dependants dependent dependents`)
	besideHours    = wordSet(`time start starts starting finish finishes end ends close closes open opens begin begins 5 five 6 six`)
	besideSteps    = wordSet(`document documents docs paperwork needs needed require requires required proof submit`)
	besideCompared = wordSet(`compare comparison difference different versus vs between higher lower highest lowest cheaper better more same`)
	familyWords    = wordSet(`family spouse spouses children kids parents dependants dependents`)
)

// weakTerms ask for the terms when nothing else is asked ("what did we sign with Northwind?").
var weakTerms = wordSet(`sign signed signing agreement agreements contract contracts perjanjian kontrak`)

// otherRates are rates that are no fee ("fill rate"), said just before the word.
var otherRates = wordSet(`fill success conversion hit acceptance placement response exchange win retention turnover interview submission hourly daily day offer reply open click drop interest
	tax attrition closing growth show pass failure completion churn market salary going heart placed filled hiring rejection dropout inflation base`)

// otherFees are fees that are not the agency's, said just before the word.
var otherFees = wordSet(`training tuition application visa membership entry course processing late legal school registration exam subscription licence license parking`)

// moneyEarned are words of a question about fees earned, not agreed: the
// Revenue page's, or the AI's to say so.
var moneyEarned = wordSet(`earn earned earning earnings bill billed billing invoice invoices invoiced revenue collect collected owe owed owes owing outstanding forecast overdue unpaid paid received made profit hasil`)

// aboutAJob are words of a question about jobs or people, in which a word
// such as "medical" or "hybrid" names no benefit.
var aboutAJob = wordSet(`job jobs role roles position positions vacancy vacancies opening openings candidate candidates cv cvs resume resumes experience experienced skill skills
	find search source sourcing shortlist hire interview interviews him her he she his`)

// pointing are the words that mean a client named before, or the one open.
var pointing = wordSet(`their theirs they them mereka its`)

// legalForms are the words of a company's legal form, those the database
// leaves out of a name to compare it (app_company_name_core) too.
var legalForms = wordSet(strings.Join(legalWords, " ") + ` sendirian incorporated llp bv sa ag tbk`)

// commonSlips are words that a question turns on and that are often
// mistyped ("beenftis", "hybird"): a slip or two away is still that word.
var commonSlips = strings.Fields(`benefits benefit guarantee percentage replacement insurance allowance commission entitlement agreement medical hybrid dental annual maternity paternity highest lowest average`)

// ownWords are words as near to one of those that are no slip of it: "the
// rate with Alliance" asks for no allowance.
var ownWords = wordSet(`alliance allowable commissioned commissioner compassion denial enticement guarantor issuance maturity medica modernity parentage percentile`)

// swapped are such words too short for that: only two letters the wrong way
// round ("rtae"), never another word ("change" for "charge").
var swapped = strings.Fields(`rate rates terms fees leave bonus charge charges parking payment optical`)

// knownWords are all the words above: none of them is a slip of another.
var knownWords = func() map[string]bool {
	out := map[string]bool{}
	for _, set := range []map[string]bool{
		clientFiller, goesOn, besideTerms, besideBenefits, besideMedical, besideHours, besideSteps, besideCompared, weakTerms, otherRates, otherFees, moneyEarned, aboutAJob, pointing,
		everyDetail, besideDetail, askedBeside, mostWords, leastWords, againstWords, signedFirst,
	} {
		for w := range set {
			out[w] = true
		}
	}
	for _, list := range clientPhrases {
		for _, p := range list {
			for _, w := range p.words {
				out[w] = true
			}
		}
	}
	return out
}()

// unslipped are the words of a question without their slips of typing. A word
// that stands where a client's name does is left as it was typed when no
// client is named: "the rate with Medicap" asks for no medical cover.
func unslipped(said []string, taken []bool) []string {
	out := slices.Clone(said)
	named := slices.Contains(taken, true)
	for i, w := range said {
		if !taken[i] && (named || !likeAName(said, i)) {
			out[i] = asMeant(w)
		}
	}
	return out
}

// likeAName reports that said[i] stands where a client's name does: "with X",
// "X's rate" and, in a question about the terms, "for X".
func likeAName(said []string, i int) bool {
	if i+1 < len(said) && said[i+1] == "s" {
		return true
	}
	if i == 0 || !isOneOf(said[i-1], "for", "of", "from", "to", "untuk", "bagi", "dari") {
		return i > 0 && isOneOf(said[i-1], "with", "at", "by", "dengan", "di", "kat")
	}
	return slices.ContainsFunc(said, func(w string) bool {
		return slices.ContainsFunc(clientPhrases[asMeant(w)], func(p clientPhrase) bool { return p.asks == "terms" && len(p.words) == 1 })
	})
}

// asMeant is a word of a question without its slips of typing.
func asMeant(w string) string {
	if knownWords[w] || ownWords[w] || len(w) < 4 {
		return w
	}
	for _, key := range commonSlips {
		if n := findquery.Slips(w, key); w[0] == key[0] && (n == 1 || n == 2 && len(key) >= 8) {
			return key
		}
	}
	for _, key := range swapped {
		if len(w) == len(key) && w[0] == key[0] && findquery.Slips(w, key) == 1 && sameLetters(w, key) {
			return key
		}
	}
	return w
}

func sameLetters(a, b string) bool {
	x, y := []byte(a), []byte(b)
	slices.Sort(x)
	slices.Sort(y)
	return slices.Equal(x, y)
}

// askWords are the words of a question, a % sign one too.
func askWords(question string) []string { return findquery.Words(withPercent(question)) }

func withPercent(s string) string { return strings.ReplaceAll(s, "%", " percent ") }

// isAmount reports a number, with what may stand beside it: "20", "12k", "rm8000".
func isAmount(w string) bool {
	beside := strings.TrimFunc(w, unicode.IsDigit)
	return beside == "" || beside != w && isOneOf(beside, "k", "rm", "myr", "sgd", "usd", "m")
}

func wordSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(s) {
		out[w] = true
	}
	return out
}

func phraseSet(s string) map[string]bool {
	out := map[string]bool{}
	for _, p := range strings.Split(s, ",") {
		out[strings.Join(strings.Fields(p), " ")] = true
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
