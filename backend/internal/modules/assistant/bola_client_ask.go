package assistant

// What a chat question asks of what is saved of a client (1.299.0): "what
// rate did we sign with Northwind?", "what are Northwind's benefits?", "how
// many days of annual leave do they give?". Pure: what the words of such a
// question mean (bola_client_words.go holds them), and which client it
// names. bola_client_facts.go answers it.

import (
	"maps"
	"slices"
	"strings"
	"unicode/utf8"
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
	Many            bool     // "all our clients": not one of them
	Full            bool     // "the full list of benefits": every detail, not in short
	By              string   // all clients' terms side by side, and by what: "highest fee"; "" for some client's own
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

// asksForMore reports a message that only asks for the rest of what was just
// shown in short: "show me the full list", "more details please", "show all".
// Not "no more", "too much detail" or "that is all".
func asksForMore(said []string) bool {
	more, shows := false, false
	for i, w := range said {
		before := ""
		if i > 0 {
			before = said[i-1]
		}
		switch {
		case before == "too" && isOneOf(w, "much", "many", "long", "detailed"):
			return false
		case everyDetail[w] || isOneOf(w, "detail", "details", "more", "longer", "rest") || w == "all" && (i == 0 || shows):
			if isOneOf(before, "no", "not", "without", "any") {
				return false
			}
			more = true
		case !clientFiller[w] && !goesOn[w] && !pointing[w] && !besideDetail[w]:
			return false
		}
		shows = shows || isOneOf(w, "show", "list", "see", "give", "tell", "get", "want", "need")
	}
	return more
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

// AskOfClient is what the words of a question (askWords) ask of what is
// saved of a client; taken are those of the clients' names.
func AskOfClient(said []string, taken []bool) ClientAsk {
	if taken == nil {
		taken = make([]bool, len(said))
	}
	said = unslipped(said, taken)
	at := func(i int) string {
		switch {
		case i < 0 || i >= len(said):
			return ""
		case taken[i]:
			return nameWord
		}
		return said[i]
	}
	has := func(of ...string) bool {
		return slices.ContainsFunc(said, func(w string) bool { return isOneOf(w, of...) })
	}
	var a ClientAsk
	we := has("we", "our", "us", "ours", "kita", "kami")
	a.Ours = we || has("client", "clients", "customer", "customers", "klien", "pelanggan")
	a.Many = has("clients", "customers", "companies")
	weak, soon := false, has("when") || slices.Equal(followedBy(said, "how"), []string{"long"}) || slices.Equal(followedBy(said, "how"), []string{"soon"})
	for i := 0; i < len(said); i++ {
		if taken[i] || legalForms[said[i]] {
			continue
		}
		if everyDetail[said[i]] || isOneOf(said[i], "detail", "details") && (isOneOf(at(i-1), "in", "all", "every", "more") || at(i-1) == "the" && at(i-2) == "all") {
			a.Full = true
			continue
		}
		p, ok := phraseAt(said, taken, i)
		if ok && !meansOther(p, at, i) {
			a.asksFor(p, we)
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
		case isOneOf(w, "all", "every", "each") && isOneOf(at(i+1), "client", "customer", "company", "our", "my"):
			a.Many = true
		case w == "remind" && at(i+1) == "me" && isOneOf(at(i+2), "what", "whats", "how", "which", "of"): // never "remind me to send them the terms"
			i++
		case w == "terms": // "what do they offer in terms of leave?"
		case isOneOf(w, "role", "roles", "hires", "positions") && isOneOf(at(i-1), "perm", "permanent", "contract", "temp", "temporary", "all", "any", "every"):
		case w == "pay" && (soon || at(i+1) == "us") && !has("staff", "employees", "salary", "salaries"): // "when do they pay?"
			weak = true
		case pointing[w]:
			a.Points = true
		case weakTerms[w] && (w != "contract" || !isOneOf(at(i+1), "staff", "workers", "role", "roles", "job", "jobs", "position", "positions")):
			weak = true
		case w == "deal" && we:
			weak = true
		case clientFiller[w]:
		default:
			a.Rest, a.restAt = append(a.Rest, w), append(a.restAt, i)
		}
	}
	if weak && !a.Any() && !slices.ContainsFunc(a.Rest, func(w string) bool { return !compared(w) && !signedFirst[w] }) && !has("offer", "offers") && (a.Ours || a.Points || slices.Contains(taken, true)) {
		a.Terms, a.Outright, a.Fee = true, true, true
	}
	if !a.Any() && has("cover", "covers", "covered") && has(slices.Collect(maps.Keys(familyWords))...) { // "do they cover the family?"
		a.Benefits = true
		a.add("medical")
	}
	if !a.Any() && has("time") && has("start", "starts", "finish", "finishes", "end", "ends", "open", "opens", "close", "closes") { // "what time do they start work?"
		a.Benefits = true
		a.add("working_hours")
	}
	if a.Terms && slices.ContainsFunc(said, func(w string) bool { return moneyEarned[w] }) { // "what fees did we earn from Northwind?"
		a.Terms, a.Fee = false, false
	}
	if a.Benefits && !a.Fee { // "EPF 13%"
		a.Terms = false
	}
	if slices.ContainsFunc(a.Rest, func(w string) bool { return isOneOf(w, "remind", "reminder", "ingatkan", "note") }) { // "remind me to send them our terms": something to do, for the AI
		a.Terms, a.Benefits, a.Fee, a.Outright = false, false, false, false
	}
	if a.Terms && (a.Ours || a.Fee || has("who")) {
		var free []string
		for i, w := range said {
			if !taken[i] {
				free = append(free, w)
			}
		}
		a.By = sideBySide(free, a.Many)
	}
	a.leaveOutBeside()
	return a
}

// followedBy is the word after the first w.
func followedBy(said []string, w string) []string {
	if i := slices.Index(said, w); i >= 0 && i+1 < len(said) {
		return said[i+1 : i+2]
	}
	return nil
}

// asksFor adds what a phrase asks for; we: it is asked of the agency's side.
func (a *ClientAsk) asksFor(p clientPhrase, we bool) {
	said, asks := strings.Join(p.words, " "), p.asks
	if asks == "commission" && we { // "what commission do we get from Northwind?": our fee
		asks = "terms"
	}
	a.Outright = a.Outright || !maybeAJob[said]
	switch asks {
	case "terms":
		a.Terms, a.Fee = true, a.Fee || !maybeAJob[said] || we && strings.HasPrefix(said, "charg")
		return
	case "benefits":
	case "bonus":
		a.add(bonusItems...)
	case "thing":
		if !slices.Contains(a.Things, said) {
			a.Things = append(a.Things, said)
		}
	default:
		a.add(asks)
	}
	a.Benefits = true
}

func (a *ClientAsk) add(items ...string) {
	for _, it := range items {
		if !slices.Contains(a.Items, it) {
			a.Items = append(a.Items, it)
		}
	}
}

// leaveOutBeside takes from the left-over words those that only go with what
// is asked: "what time do they start?", "the fee for salaries above 10k".
func (a *ClientAsk) leaveOutBeside() {
	has := func(items ...string) bool {
		return slices.ContainsFunc(items, func(it string) bool { return slices.Contains(a.Items, it) })
	}
	if a.Fee {
		a.leaveOut(func(w string) bool { return besideTerms[w] })
	}
	if a.Benefits {
		a.leaveOut(func(w string) bool {
			return a.Outright && besideBenefits[w] || besideMedical[w] && has("medical") || besideHours[w] && has("working_hours") ||
				besideSteps[w] && has(preOfferSteps, "reference_check", "background_check", "health_screening", "payslips", "identity", "education")
		})
	}
}

// leaveOutRun takes the words that stand together at r from those left over.
func (a *ClientAsk) leaveOutRun(r wordRun) {
	var rest []string
	var at []int
	for i, w := range a.Rest {
		if a.restAt[i] < r.from || a.restAt[i] >= r.to {
			rest, at = append(rest, w), append(at, a.restAt[i])
		}
	}
	a.Rest, a.restAt = rest, at
}

// leaveOut takes words from those left over.
func (a *ClientAsk) leaveOut(drop func(string) bool) {
	var rest []string
	var at []int
	for i, w := range a.Rest {
		if !drop(w) {
			rest, at = append(rest, w), append(at, a.restAt[i])
		}
	}
	a.Rest, a.restAt = rest, at
}

// nameWord stands for a word of a client's name.
const nameWord = "\x00name"

func isOneOf(w string, of ...string) bool { return w != "" && slices.Contains(of, w) }

// meansOther reports words that mean something else here: "fill rate", "rate
// this candidate", "in terms of", "who is in charge", "why did she leave?".
func meansOther(p clientPhrase, at func(int) string, i int) bool {
	before, after := at(i-1), at(i+len(p.words))
	if isOneOf(before, "this", "that", "these", "those") { // "is this fee normal?": the one just talked about, or pasted
		return true
	}
	if len(p.words) > 1 {
		return false
	}
	switch p.words[0] {
	case "rate", "rates":
		if otherRates[before] || p.words[0] == "rate" && isOneOf(before, "you", "to", "please", "would", "should", "could", "can", "i", "they", "clients", "did", "u") {
			return true
		}
		if after == "the" && compared(at(i+2)) && isOneOf(before, "s", "our", "their", nameWord) { // "is Northwind's rate the highest?"
			return false
		}
		return isOneOf(after, "this", "that", "these", "him", "her", "them", "my", "the", "candidate", "candidates", "cv") ||
			after == "of" && !isOneOf(at(i+2), "all", "our", "every", "each", "clients", nameWord) // "the rates of all our clients", never "the rate of pay"
	case "fee", "fees":
		return otherFees[before]
	case "terms":
		return before == "in" && after == "of" || isOneOf(before, "search", "key")
	case "charge", "charges":
		return isOneOf(before, "in", "take", "takes", "took") || after == "of"
	case "guarantee":
		return isOneOf(before, "to", "you", "i", "can", "cannot", "t")
	case "payment":
		return after == "from"
	case "percent", "percentage", "percentages": // "percentage of candidates placed"
		return after == "of" && !isOneOf(at(i+2), "salary", "the", "annual", "package", "their", "basic", "gross", "base", "pay", "first", "monthly", "yearly", "a", nameWord)
	case "phone", "mobile", "handphone":
		return isOneOf(after, "number", "numbers", "no", "call", "calls", "screen", "screening", "interview")
	case "hours":
		return isAmount(before) || isOneOf(before, "few", "couple", "two", "three", "half")
	case "al", "aws", "ot", "gp", "pto": // "Al Amin", "AWS engineers"
		return after != "" && after != nameWord && !clientFiller[after] && len(clientPhrases[after]) == 0 && !isAmount(after)
	case "leave", "leaves": // "why did she leave Northwind?"
		return isOneOf(before, "on", "to", "did", "does", "do", "they", "people", "who", "why", "he", "she", "i", "we", "you", "will", "would", "can", "could", "not", "staff", "employees", "it") ||
			after == nameWord && !isOneOf(before, "much", "many", "the", "of", "paid", "what", "which") ||
			after != "" && after != nameWord && !clientFiller[after] && len(clientPhrases[after]) == 0 || isOneOf(after, "the", "my", "a", "their", "this", "it", "here")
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
			if k == 0 || !tellsAClient(core[:k], k == len(core)) || k == 1 && k < len(core) && utf8.RuneCountInString(core[0]) < 3 && !shortClient(said, i) {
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
		span := m.asWritten(said, taken)
		for i := span.from; i < span.to; i++ {
			taken[i] = true
		}
		out = append(out, span)
	}
	slices.SortFunc(out, func(a, b clientSpan) int { return a.from - b.from })
	return out, taken
}

// notAName are words that begin many names, or stand for none.
var notAName = wordSet(`hr kumpulan syarikat pt cv it ai kl my sg job jobs role one new top best the of and for standard usual normal average minimum maximum good great perfect prime fair senior junior`)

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
	return len(w) > 1 || !slices.Contains(commonWords, w[0])
}

// oneOf are the clients a span may mean, those with what is asked for saved
// first in line: "Northwind" is Northwind Trading when it alone of the
// Northwinds has terms saved. One left, or one whose name was said in full:
// that one.
func (s clientSpan) oneOf(ask ClientAsk) []NamedClient {
	if len(s.of) < 2 {
		return s.of
	}
	var of []NamedClient
	for _, c := range s.of {
		if ask.Terms && c.HasTerms || ask.Benefits && c.HasBenefits {
			of = append(of, c)
		}
	}
	if len(of) == 0 {
		of = s.of
	}
	if i := slices.IndexFunc(of, s.inFull); i >= 0 {
		return of[i : i+1]
	}
	return eachNameOnce(of)
}
