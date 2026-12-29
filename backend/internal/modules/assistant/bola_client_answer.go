package assistant

// What Bola says of a client's terms and benefits (1.299.0), what it shows
// under the answer, and what the AI is told where the question asks more.
// Never a figure of the terms: the web app reads those itself. Pure.

import (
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
	clientsToPick   = 5
	clientRowMax    = 600  // letters of one benefit for the AI
	clientSaidMax   = 6000 // of all of them
	preOfferSteps   = "pre_offer"
	clientFactTitle = "Clients: terms and benefits asked about"
)

// clientItemWords are the benefits and steps of HyPlug's own list, in words.
var clientItemWords = map[string]string{
	"annual_leave": "annual leave", "other_leave": "other leave", "medical": "medical and insurance", "work_mode": "work mode", "working_hours": "working hours",
	"dental_optical": "dental and optical", "fixed_bonus": "fixed bonus", "performance_bonus": "performance bonus", "other_bonus": "other bonuses", "commission": "commission",
	"special": "special benefits", "reference_check": "reference check", "background_check": "background check", "health_screening": "health screening",
	"payslips": "payslips", "identity": "NRIC or passport", "education": "education certificates", preOfferSteps: "the steps before an offer",
}

// asked is what is asked of a client's benefits, in words: "annual leave and parking".
func (a ClientAsk) asked() string {
	items := slices.Clone(a.Items)
	var out []string
	if !slices.ContainsFunc(bonusItems, func(b string) bool { return !slices.Contains(items, b) }) {
		items = slices.DeleteFunc(items, func(it string) bool { return slices.Contains(bonusItems, it) })
		out = append(out, "bonus")
	}
	for _, it := range items {
		if w := clientItemWords[it]; w != "" {
			out = append(out, w)
		}
	}
	return listOf(append(out, a.Things...), "and")
}

func (a ClientAsk) some() bool { return len(a.Items) > 0 || len(a.Things) > 0 }

// listOf is "A, B and C".
func listOf(of []string, last string) string {
	if len(of) < 2 {
		return strings.Join(of, "")
	}
	return strings.Join(of[:len(of)-1], ", ") + " " + last + " " + of[len(of)-1]
}

// rowsAsked are the keys of the benefits and steps of a client that are
// filled in and asked for: by name, or by a thing they mention.
func (f *clientFacts) rowsAsked(c NamedClient) []string {
	out := []string{}
	add := func(key string) {
		if !slices.Contains(out, key) {
			out = append(out, key)
		}
	}
	saved := f.saved[c.ID]
	for _, r := range slices.Concat(saved.Benefits, saved.Steps) {
		if slices.Contains(f.ask.Items, r.Key) {
			add(r.Key)
		}
		words := " " + strings.Join(findquery.Words(r.Label+" "+r.Text), " ")
		for _, thing := range f.ask.Things {
			if slices.ContainsFunc(clientThings[thing], func(stem string) bool { return strings.Contains(words, " "+stem) }) {
				add(r.Key)
			}
		}
	}
	if slices.Contains(f.ask.Items, preOfferSteps) {
		for _, r := range saved.Steps {
			add(r.Key)
		}
	}
	return out
}

// unknown is the name of a client asked about that HyPlug does not know,
// when the question has only it besides what is asked ("").
func (f *clientFacts) unknown() string {
	if runs := f.ask.runs(); len(f.of) == 0 && len(f.pick) == 0 && f.ask.Outright && len(runs) == 1 && runs[0].to-runs[0].from == len(f.ask.Rest) {
		return f.typed(runs[0])
	}
	return ""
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
	case len(f.ask.Rest) == 0: // "what is the rate?", never "what is the EPF percentage?"
		return f.ask.Fee || f.ask.Ours || f.ask.Points || f.ask.Here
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
		case name != "":
			return `No client in HyPlug is called "` + name + `". Ask me with the name as it is in HyPlug, or open the client's page and ask again.`
		}
		return whichClient + "? Tell me the name, or open the client's page and ask again."
	}
	var says, missing []string
	who := func(of []NamedClient) string { return listOf(names(of), "and") }
	if f.called != "" {
		says = append(says, `No client is called "`+f.called+`". The closest name is `+f.of[0].Name+".")
	}
	var terms, all, some, none, other []NamedClient
	for _, c := range f.of {
		if f.ask.Terms && c.HasTerms {
			terms = append(terms, c)
		}
		switch {
		case !f.ask.Benefits:
		case !c.HasBenefits:
			none = append(none, c)
		case !f.ask.some():
			all = append(all, c)
		case len(f.rowsAsked(c)) > 0:
			some = append(some, c)
		default:
			other = append(other, c)
		}
	}
	if f.ask.Terms && len(terms) < len(f.of) {
		without := slices.DeleteFunc(slices.Clone(f.of), func(c NamedClient) bool { return c.HasTerms })
		missing = append(missing, "No terms of business are saved for "+who(without)+" yet.")
	}
	if len(none) > 0 {
		missing = append(missing, "No benefits are saved for "+who(none)+" yet.")
	}
	if len(other) > 0 {
		missing = append(missing, "Nothing saved for "+who(other)+" says anything about "+f.ask.asked()+".")
		all = append(all, other...)
	}
	says = append(says, missing...)
	switch {
	case len(terms) > 0 && slices.Equal(terms, all):
		says = append(says, "Here are the terms of business and the benefits saved for "+who(terms)+":")
	case len(terms) > 0:
		says = append(says, "Here are the terms of business saved for "+who(terms)+":")
	}
	if len(some) > 0 {
		what := []rune(f.ask.asked())
		says = append(says, strings.ToUpper(string(what[:1]))+string(what[1:])+" at "+who(some)+":")
	}
	if len(all) > 0 && !slices.Equal(terms, all) {
		says = append(says, "Here is all that is saved of the benefits at "+who(all)+":")
	}
	if len(f.more) > 0 {
		says = append(says, "I show three clients at a time: ask me again for "+who(f.more)+".")
	}
	if len(pick) > 0 {
		says = append(says, "Another client you named may be "+listOf(pick, "or")+": ask me again with the full name.")
	}
	return strings.Join(says, " ")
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
			}
			out = append(out, card)
		}
	}
	return out
}

// maxClientItems is how many rows a card names; more: it shows all.
const maxClientItems = 12

// section is what the AI is told, for a question that asks more: a client's
// benefits in words, without any amount, and never a rate.
func (f *clientFacts) section() Section {
	var b strings.Builder
	line := func(s string) { b.WriteString(s + "\n") }
	switch {
	case f.notRead:
		line("The recruiter's role does not let them see companies: a client's terms of business and benefits cannot be shown to them. Say so if they ask for one.")
	case len(f.pick) > 0:
		names := make([]string, 0, clientsToPick)
		for _, c := range f.pick[:min(len(f.pick), clientsToPick)] {
			names = append(names, c.Name)
		}
		line("The question may mean more than one client: " + listOf(names, "or") + ". Ask which one.")
	case len(f.of) == 0:
		line("The question seems to ask for a client's terms of business (the fee agreed, the guarantee, when they pay) or the benefits they give, and no client in HyPlug has the name it uses, or it names none. If so, say that you find no such client, and that they can ask with the client's name as it is in HyPlug or with its page open. Never guess a fee or a benefit.")
	default:
		line("HyPlug shows these to the recruiter itself, right under your answer, with every figure: do not repeat them line by line. You are not told any fee, rate or amount: never give, guess or work out one; say it is shown below.")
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
			text := clipRunes(strings.Join(strings.Fields(redact.WithoutMoney(r.Text)), " "), min(clientRowMax, left))
			if text == "" {
				continue
			}
			left -= len([]rune(text))
			line("- " + r.Label + ": " + text)
		}
	}
	return Section{Title: clientFactTitle, Text: strings.TrimSpace(b.String())}
}
