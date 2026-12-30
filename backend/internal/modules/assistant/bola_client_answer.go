package assistant

// What Bola says of a client's terms and benefits (1.299.0), what it shows
// under the answer, and what the AI is told where the question asks more.
// Never a figure of the terms: the web app reads those itself. Pure.

import (
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/findquery"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

const (
	// whichClient begins every answer that asks which client is meant: what
	// is typed next is the client, for the same question.
	whichClient     = "Which client do you mean"
	onlyAICompares  = "Only the AI compares all your clients' terms" // begins one too: with the AI off, HyPlug shows a client's own
	clientsToPick   = 5
	clientRowMax    = 600  // letters of one benefit for the AI
	clientSaidMax   = 6000 // of all of them
	preOfferSteps   = "pre_offer"
	clientFactTitle = "Clients: terms and benefits asked about"
)

// clientItemWords are the benefits and steps of HyPlug's own list, in words.
var clientItemWords = map[string]string{
	"annual_leave": "annual leave", "other_leave": "other leave", "medical": "medical cover", "work_mode": "work mode", "working_hours": "working hours",
	"dental_optical": "dental & optical", "fixed_bonus": "fixed bonus", "performance_bonus": "performance bonus", "other_bonus": "other bonuses", "commission": "commission",
	"special": "special benefits", "reference_check": "reference check", "background_check": "background check", "health_screening": "health screening",
	"payslips": "payslips", "identity": "NRIC or passport", "education": "education certificates", preOfferSteps: "the steps before an offer",
}

// askedUnit is one thing asked of a client's benefits: rows by their keys, or
// a thing that the rows may mention.
type askedUnit struct {
	words string // "annual leave", "MC"
	keys  []string
	thing string
}

// units are the things asked of a client's benefits, in the question's order.
func (a ClientAsk) units() []askedUnit {
	var out []askedUnit
	bonus := !slices.ContainsFunc(bonusItems, func(b string) bool { return !slices.Contains(a.Items, b) })
	for _, it := range a.Items {
		switch {
		case !bonus || !slices.Contains(bonusItems, it):
			out = append(out, askedUnit{words: clientItemWords[it], keys: []string{it}})
		case it == bonusItems[0]:
			out = append(out, askedUnit{words: "bonus", keys: bonusItems})
		}
	}
	for _, th := range a.Things {
		words := th
		if shortNames[th] {
			words = strings.ToUpper(th)
		}
		out = append(out, askedUnit{words: words, thing: th})
	}
	return out
}

// shortNames are things written in capitals.
var shortNames = wordSet(`mc ot epf kwsp socso esop esos`)

func wordsOf(units []askedUnit) string {
	out := make([]string, len(units))
	for i, u := range units {
		out[i] = u.words
	}
	return listOf(out, "and")
}

// in reports a row that answers it; step: the row is a step before an offer.
func (u askedUnit) in(r SavedOfClient, step bool) bool {
	if slices.Contains(u.keys, r.Key) || step && slices.Contains(u.keys, preOfferSteps) {
		return true
	}
	words := " " + strings.Join(findquery.Words(r.Label+" "+r.Text), " ") + " "
	return slices.ContainsFunc(clientThings[u.thing], func(stem string) bool { return strings.Contains(words, " "+stem) })
}

// rowsOf are the keys of the benefits and steps of a client that are filled
// in and answer one of units.
func (f *clientFacts) rowsOf(c NamedClient, units ...askedUnit) []string {
	out := []string{}
	saved := f.saved[c.ID]
	for i, r := range slices.Concat(saved.Benefits, saved.Steps) {
		if !slices.Contains(out, r.Key) && slices.ContainsFunc(units, func(u askedUnit) bool { return u.in(r, i >= len(saved.Benefits)) }) {
			out = append(out, r.Key)
		}
	}
	return out
}

func (f *clientFacts) rowsAsked(c NamedClient) []string { return f.rowsOf(c, f.ask.units()...) }

// listOf is "A, B and C".
func listOf(of []string, last string) string {
	if len(of) < 2 {
		return strings.Join(of, "")
	}
	return strings.Join(of[:len(of)-1], ", ") + " " + last + " " + of[len(of)-1]
}

// unknown is the name of a client asked about that HyPlug does not know
// ("the rate we signed with Foobar"), "" when the question has none.
func (f *clientFacts) unknown() string {
	if f == nil {
		return ""
	}
	if run, ok := f.nameLeft(); ok && len(f.of) == 0 && len(f.pick) == 0 && !f.notRead && f.ask.Outright {
		return f.typed(run)
	}
	return ""
}

// compares reports a question that sets all clients' terms side by side: the
// AI answers it, told all of them (lookUpRates).
func (f *clientFacts) compares() bool { return f.looksUp && f.ask.By != "" && f.unknown() == "" }

// tells reports whether the AI is to be told of the clients asked about.
func (f *clientFacts) tells() bool {
	return f != nil && (len(f.of) > 0 || len(f.pick) > 0 || f.notRead || f.unknown() != "")
}

// settled reports a question HyPlug answers itself. With the AI off, also
// one that asks more, as far as it goes.
func (f *clientFacts) settled(aiOff bool) bool {
	switch {
	case f == nil:
		return false
	case len(f.of) > 0 || len(f.pick) > 0:
		return aiOff || len(f.ask.Rest) == 0
	case f.notRead:
		return len(f.ask.Rest) == 0 && (f.ask.Fee || f.ask.Ours)
	case f.compares() || f.several:
		return aiOff
	case len(f.ask.Rest) == 0: // "what is the rate?", never "what is the EPF percentage?"
		return f.ask.Fee || f.ask.Ours || f.ask.Many || f.ask.Points || f.ask.Here
	}
	return aiOff && f.unknown() != ""
}

// answer is Bola's answer, in words. It ends with what is shown under it.
func (f *clientFacts) answer() string {
	names := func(of []NamedClient) []string {
		out := make([]string, len(of))
		for i, c := range of {
			out[i] = c.Name
		}
		return out
	}
	if f.notRead {
		return "Your role does not include seeing companies, so I cannot show you a client's terms or benefits."
	}
	pick := names(f.pick[:min(len(f.pick), clientsToPick)])
	if len(f.pick) > clientsToPick {
		pick = append(pick, "another one")
	}
	if len(f.of) == 0 {
		switch name := f.unknown(); {
		case len(pick) > 0:
			return whichClient + ": " + listOf(pick, "or") + "?"
		case f.compares():
			return onlyAICompares + ", and it is off, or its allowance is used up. Tell me whose you want to see, up to three clients at a time. The Companies page shows each client's fee."
		case f.ask.Many:
			return whichClient + "? I show up to three at a time: tell me their names."
		case name != "":
			return `No client in HyPlug is called "` + name + `". Ask me with the name as it is in HyPlug, or open the client's page and ask again.`
		}
		return whichClient + "? Tell me the name, or open the client's page and ask again."
	}
	var says []string
	who := func(of []NamedClient) string { return listOf(names(of), "and") }
	if len(f.ask.Rest) > 0 { // it asks more, and only the AI could do it
		says = append(says, "Without the AI (it is off, or its allowance is used up) I can only show what is saved.")
	}
	if f.called != "" {
		says = append(says, `No client is called "`+f.called+`". The closest name is `+f.of[0].Name+".")
	}
	var terms, without, all, none []NamedClient
	var some, lacking []saidOf
	for _, c := range f.of {
		switch {
		case !f.ask.Terms:
		case c.HasTerms:
			terms = append(terms, c)
		default:
			without = append(without, c)
		}
		if !f.ask.Benefits {
			continue
		}
		if !c.HasBenefits {
			none = append(none, c)
			continue
		}
		var has, not []askedUnit
		for _, u := range f.ask.units() {
			if len(f.rowsOf(c, u)) > 0 {
				has = append(has, u)
			} else {
				not = append(not, u)
			}
		}
		if len(not) > 0 {
			lacking = sayOf(lacking, wordsOf(not), c)
		}
		if len(has) > 0 {
			some = sayOf(some, wordsOf(has), c)
		} else {
			all = append(all, c)
		}
	}
	if len(without) > 0 {
		says = append(says, "No terms of business are saved for "+who(without)+" yet.")
	}
	if len(none) > 0 {
		says = append(says, "No benefits are saved for "+who(none)+" yet.")
	}
	for _, l := range lacking {
		says = append(says, "Nothing saved for "+who(l.of)+" says anything about "+l.what+".")
	}
	switch {
	case len(terms) > 0 && slices.Equal(terms, all) && !f.ask.Full:
		says = append(says, "Here are the terms of business saved for "+who(terms)+", and the benefits in short:")
	case len(terms) > 0 && slices.Equal(terms, all):
		says = append(says, "Here are the terms of business and all the benefits saved for "+who(terms)+":")
	case len(terms) > 0:
		says = append(says, "Here are the terms of business saved for "+who(terms)+":")
	}
	for _, s := range some {
		what := []rune(s.what)
		says = append(says, strings.ToUpper(string(what[:1]))+string(what[1:])+" at "+who(s.of)+":")
	}
	switch {
	case len(all) == 0 || slices.Equal(terms, all):
	case f.ask.Full:
		says = append(says, "Here is all that is saved of the benefits at "+who(all)+":")
	default: // the web app draws a line for each, and a button for all of it (1.300.0)
		says = append(says, "The benefits at "+who(all)+", in short:")
	}
	if len(f.more) > 0 {
		says = append(says, "I show three clients at a time: ask me again for "+who(f.more)+".")
	}
	if len(pick) > 0 {
		says = append(says, "Another client you named may be "+listOf(pick, "or")+": ask me again with the full name.")
	}
	return strings.Join(says, " ")
}

// saidOf is what is said of some clients.
type saidOf struct {
	what string
	of   []NamedClient
}

// sayOf adds a client to those the same is said of.
func sayOf(list []saidOf, what string, c NamedClient) []saidOf {
	for i := range list {
		if list[i].what == what {
			list[i].of = append(list[i].of, c)
			return list
		}
	}
	return append(list, saidOf{what, []NamedClient{c}})
}

// offers are the terms and benefits shown under the answer, a card each,
// also where nothing is saved (its link leads to the client's page).
func (f *clientFacts) offers() []api.AssistantAction {
	out := []api.AssistantAction{}
	if f == nil {
		return out
	}
	for _, c := range f.of {
		card := api.AssistantAction{Company: ptr(clipRunes(c.Name, maxJob)), CompanyId: ptr(c.ID)}
		if f.ask.Terms {
			card.Kind = api.AssistantActionKindClientTerms
			out = append(out, card)
		}
		if f.ask.Benefits {
			card.Kind = api.AssistantActionKindClientBenefits
			if rows := f.rowsAsked(c); len(rows) > 0 && len(rows) <= maxClientItems {
				card.Items = &rows
			} else if f.ask.Full {
				card.Full = ptr(true)
			}
			out = append(out, card)
		}
	}
	return out
}

// maxClientItems is how many rows a card names; more: it shows all.
const maxClientItems = 12

// section is what the AI is told, for a question that asks more: a client's
// benefits in words, without any amount. A rate or an amount it gets only from
// what is looked up (1.301.0).
func (f *clientFacts) section() Section {
	var b strings.Builder
	line := func(s string) { b.WriteString(s + "\n") }
	switch {
	case f.notRead:
		line("The recruiter's role does not let them see companies: a client's terms of business and benefits cannot be shown to them. Say so if they ask for one.")
	case len(f.of) > 0:
		line("HyPlug shows these to the recruiter itself, right under your answer, with every figure (the benefits in short, with a button for the full list): never say that they are not shown, and do not repeat them line by line. Give a fee, a rate or an amount only as something looked up for you says it: never guess one.")
	case len(f.pick) == 0:
		line(`No client in HyPlug is called "` + f.unknown() + `". If the question asks for the terms of business agreed with a client of that name or the benefits they give, say so, and that they can ask with the name as it is in HyPlug or with the client's page open: never guess a fee or a benefit. Any other question, answer as usual.`)
	}
	if len(f.pick) > 0 && !f.notRead {
		names := make([]string, 0, clientsToPick)
		for _, c := range f.pick[:min(len(f.pick), clientsToPick)] {
			names = append(names, c.Name)
		}
		line("The question may mean more than one client: " + listOf(names, "or") + ". Ask which one.")
	}
	if f.called != "" && len(f.of) > 0 {
		line("The client's name was typed a little differently in the question: " + f.of[0].Name + " is the closest name in HyPlug, and the one meant here.")
	}
	left := clientSaidMax
	for _, c := range f.of {
		if f.ask.Terms {
			line(c.Name + ", terms of business: " + map[bool]string{true: "saved, shown below your answer.", false: "none saved yet."}[c.HasTerms])
		}
		if !f.ask.Benefits {
			continue
		}
		rows := slices.Concat(f.saved[c.ID].Benefits, f.saved[c.ID].Steps)
		if len(rows) == 0 {
			line(c.Name + ", benefits: none saved yet.")
			continue
		}
		line(c.Name + ", benefits as saved, amounts left out (shown below your answer):")
		asked := f.rowsAsked(c)
		for _, r := range rows {
			if len(asked) > 0 && !slices.Contains(asked, r.Key) {
				continue
			}
			text := clipRunes(strings.Join(strings.Fields(r.withoutAmounts()), " "), min(clientRowMax, left))
			if text == "" {
				continue
			}
			left -= len([]rune(text))
			line("- " + r.Label + ": " + text)
		}
	}
	return Section{Title: clientFactTitle, Text: strings.TrimSpace(b.String())}
}

// countedWord tells a count from an amount typed without its currency: "120 hours".
const countedWord = `%|(?:x|percent|staff|employees|days?|hours?|hrs?|minutes?|mins?|weeks?|months?|years?|hari|jam|minit|minggu|bulan|tahun)\b`

var (
	// amountAlone is such an amount: "Season parking 155", "0.70 per km", "meals 15 a day".
	amountAlone = regexp.MustCompile(`(?i)\b(?:\d{3,}(?:\.\d+)?|\d+\.\d\d|\d\d\s*(?:/|a\b|per\b)\s*(?:day|night|month|visit|meal|trip|claim|session|person|head|pax|child))\b(?:\s*(?:` + countedWord + `))?`)
	counted     = regexp.MustCompile(`(?i)^20[1-4]\d$|\d\s*(?:` + countedWord + `)$`) // or a year
	// dottedTime is a time of day ("9.30 am") in a benefit about such, no
	// amount: but for what counts something ("1.33 days", "12.50 per hour").
	dottedTime = regexp.MustCompile(`(?i)\b(?:[01]?\d|2[0-3])\.[0-5]\d\b(?:\s*(?:/|per\b|` + countedWord + `))?`)
	aboutTimes = regexp.MustCompile(`(?i)\d\s*[ap]\.?m\b|\b(?:hours|hrs)\b`)
)

// withoutAmounts is what is saved of a benefit without its amounts of money,
// for the AI: those typed without a currency are taken out too.
func (r SavedOfClient) withoutAmounts() string {
	text := redact.WithoutMoney(r.Text)
	if aboutTimes.MatchString(r.Label + ": " + text) {
		text = dottedTime.ReplaceAllStringFunc(text, func(at string) string {
			if last := at[len(at)-1]; last < '0' || last > '9' {
				return at
			}
			return strings.Replace(at, ".", ":", 1)
		})
	}
	return amountAlone.ReplaceAllStringFunc(redact.WithoutAmounts(text), func(figure string) string {
		if counted.MatchString(figure) {
			return figure
		}
		return redact.AmountRemoved
	})
}
