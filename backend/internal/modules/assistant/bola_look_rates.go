package assistant

// Every client's terms of business side by side (1.301.0): "what is the
// highest rate we signed so far?", "which clients pay 25%?", "what guarantee
// do we usually give?". HyPlug compares and counts over all of them itself:
// of a long list the AI sees only some rows, and it is no good at sums.

import (
	"context"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

const ratesInRow = 4 // of a client written out; of more: from the lowest to the highest

// termsFigure is one thing that terms settle, as a figure to compare.
type termsFigure struct {
	name        string // as a look-up's "by" calls it
	title, row  string // before all of them compared, and in a company's line
	most, least string // "highest", "lowest"
	words       map[string]bool
	of          func(api.CompanyTermsTier) (float64, bool)
	shown       func(float64) string
}

// termsFigures are what clients are compared by.
var termsFigures = []termsFigure{
	{"fee", "Fee", "Fee", "highest", "lowest", wordSet(`fee fees rate rates percent percentage percentages charge charges charged commission price pricing kadar yuran caj`),
		func(t api.CompanyTermsTier) (float64, bool) {
			v, err := strconv.ParseFloat(given(t.FeePercent), 64)
			return v, err == nil
		}, percentOf},
	{"guarantee", "Guarantee", "Guarantee", "longest", "shortest", wordSet(`guarantee guarantees guaranteed replacement warranty rebate jaminan`),
		func(t api.CompanyTermsTier) (float64, bool) { return daysOf(t.GuaranteeDays) }, daysLong},
	{payment, "Time to pay after the invoice", "Payment within", "longest", "shortest", wordSet(`payment payments credit bayaran`),
		func(t api.CompanyTermsTier) (float64, bool) { return daysOf(t.PaymentTermsDays) }, daysLong},
}

const payment = "payment"

var (
	payWords     = wordSet(`pay pays paying invoice bayar`)                                      // of the time to pay, when nothing else is named: "which client pays the highest fee?"
	signedWords  = wordSet(`signed sign signing date dated day when new old`)                    // by the day they were signed, when nothing else is named
	signedFirst  = wordSet(`newest latest recent recently last oldest earliest terbaru terkini`) // so also beside another: "the latest rate we signed"
	leastWords   = wordSet(`lowest least shortest smallest minimum min cheapest worst bottom oldest earliest fastest quickest soonest ascending asc terendah`)
	mostWords    = wordSet(`highest most longest biggest largest greatest maximum max best top slowest descending desc tertinggi terbaik paling`)
	againstWords = wordSet(`average averages averaged mean median usual usually typical typically normal normally common commonly standard compare compared comparison comparing
		rank ranked ranking range spread purata biasa biasanya`)
)

// compared reports a word that sets one beside others: "highest", "average".
func compared(w string) bool { return mostWords[w] || leastWords[w] || againstWords[w] }

// sideBySide is by what a question about terms sets all clients' side by side
// ("highest fee"), "" for one that does not: "what is the highest rate we
// signed so far?", "which clients pay 25%?", "the rates of all our clients".
// free are its words but for the clients' names.
func sideBySide(free []string, many bool) string {
	for i, w := range free {
		if isOneOf(w, "client", "customer", "klien", "pelanggan") {
			many = many || i > 0 && isOneOf(free[i-1], "which", "what", "any") || i+1 < len(free) && free[i+1] == "mana"
		}
	}
	signed := hasWord(free, weakTerms)
	who := isOneOf("who", free...) && (signed || slices.ContainsFunc(free, isAmount))
	if many || who || slices.ContainsFunc(free, compared) || signed && hasWord(free, signedFirst) {
		by, _ := ratesBy(free)
		return by
	}
	return ""
}

func daysOf(n nullable.Nullable[int]) (float64, bool) {
	v, err := n.Get()
	return float64(v), err == nil
}

func percentOf(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) + "%" }

func daysLong(v float64) string {
	if v == 1 {
		return "1 day"
	}
	return strconv.FormatFloat(v, 'f', -1, 64) + " days"
}

// ratesBy is by what words set all clients' terms side by side, as a look-up
// writes it: "longest guarantee"; "highest fee" when they do not say, which
// is false.
func ratesBy(said []string) (string, bool) {
	at := slices.IndexFunc(said, func(w string) bool { return mostWords[w] || leastWords[w] })
	least, f := at >= 0 && leastWords[said[at]], figureNamed(said, at+1)
	switch {
	case f == nil || hasWord(said, signedFirst):
	case least:
		return f.least + " " + f.name, true
	default:
		return f.most + " " + f.name, true
	}
	switch {
	case !hasWord(said, signedWords) && !hasWord(said, signedFirst):
		return "highest fee", false
	case least:
		return "oldest signed", true
	}
	return "newest signed", true
}

// figureNamed is the figure that words name, the first from said[from] on
// before any other: "clients on 25% with the longest guarantee".
func figureNamed(said []string, from int) *termsFigure {
	for _, w := range slices.Concat(said[from:], said) {
		for i, f := range termsFigures {
			if f.words[w] {
				return &termsFigures[i]
			}
		}
	}
	if hasWord(said, payWords) {
		return figureOf(payment)
	}
	return nil
}

func figureOf(name string) *termsFigure {
	return &termsFigures[slices.IndexFunc(termsFigures, func(f termsFigure) bool { return f.name == name })]
}

// lookUpRates are the terms of business of every client, compared.
func lookUpRates(ctx context.Context, l *looker, ask lookUpAsk) (string, error) {
	by, known := ratesBy(words(ask.args["by"]))
	if !known && ask.args["by"] != "" {
		return "", inWords(fmt.Sprintf("Terms are not compared by %q, but by: highest or lowest fee, longest or shortest guarantee, longest or shortest payment, newest or oldest signed.", ask.args["by"]))
	}
	owner, err := l.owner(ctx, ask)
	if err != nil {
		return "", err
	}
	from, to, err := l.days(ask, time.Time{}, l.today().AddDate(100, 0, 0))
	if err != nil {
		return "", err
	}
	var all api.CompanyTermsList
	if err := l.get(ctx, api.PermissionCompaniesRead, "/v1/companies/terms", nil, &all); err != nil {
		return "", err
	}
	if owner != "" {
		id := owner
		switch owner {
		case "me":
			id = l.p.UserID
		case "none":
			id = ""
		}
		all.Items = keepIf(all.Items, func(r api.CompanyTermsRow) bool { return given(r.OwnerId) == id })
	}
	var saved, none []api.CompanyTermsRow
	for _, r := range all.Items {
		if len(r.Tiers) > 0 {
			saved = append(saved, r)
		} else {
			none = append(none, r)
		}
	}
	when, undated := "", 0
	if ask.args["from"] != "" || ask.args["to"] != "" {
		when = " that were signed from " + l.between(from, to)
		switch {
		case ask.args["to"] == "":
			when = " that were signed since " + l.day(from)
		case ask.args["from"] == "":
			when = " that were signed up to " + l.day(to)
		}
		saved = keepIf(saved, func(r api.CompanyTermsRow) bool {
			on, err := r.SignedOn.Get()
			if err != nil {
				undated++
				return false
			}
			day := on.Format(time.DateOnly)
			return day >= from.Format(time.DateOnly) && day <= to.Format(time.DateOnly)
		})
	}
	var b strings.Builder
	kinds := make([]api.CompanyType, len(saved))
	for i, r := range saved {
		kinds[i] = r.Type
	}
	if slices.ContainsFunc(kinds, func(k api.CompanyType) bool { return k != api.CompanyTypeClient }) {
		fmt.Fprintf(&b, "Companies with rates saved%s: %d (%s).", when, len(saved), statusCounts(kinds, api.CompanyTypeClient, api.CompanyTypeProspect, api.CompanyTypeInternal))
	} else {
		fmt.Fprintf(&b, "Clients with rates saved%s: %d.", when, len(saved))
	}
	if undated > 0 {
		fmt.Fprintf(&b, " Not counted: %d with no signing date saved.", undated)
	}
	if len(none) > 0 && when == "" {
		fmt.Fprintf(&b, "\nClients with no rate saved: %d: %s.", len(none), l.firstOf(none))
	}
	if len(saved) == 0 {
		return b.String(), nil
	}
	for _, f := range termsFigures {
		b.WriteString("\n" + l.sideBySide(f, saved))
	}
	sortTerms(saved, by)
	b.WriteString("\nThe terms of each, " + by + " first (a fee is a share of the yearly salary; from and below are yearly salaries too):")
	for _, r := range saved[:min(len(saved), rowsShown)] {
		b.WriteString("\n- " + l.termsRow(r))
	}
	if len(saved) > rowsShown {
		fmt.Fprintf(&b, "\n(the first %d of %d; HyPlug's Companies page shows every client's fee beside its name)", rowsShown, len(saved))
	}
	return b.String(), nil
}

// firstOf names some companies: "Contoh Berhad; Maju Foods; and 3 more".
func (l *looker) firstOf(of []api.CompanyTermsRow) string {
	names := make([]string, 0, maxListed+1)
	for _, r := range of[:min(len(of), maxListed)] {
		names = append(names, l.company(r.CompanyName))
	}
	return strings.Join(andMore(names, len(of)), "; ")
}

func andMore(shown []string, total int) []string {
	if total > len(shown) {
		return append(shown, fmt.Sprintf("and %d more", total-len(shown)))
	}
	return shown
}

// figuresOf are the figures of one kind in a company's rates, each once.
func (f termsFigure) figuresOf(r api.CompanyTermsRow) []float64 {
	var out []float64
	for _, t := range r.Tiers {
		if v, ok := f.of(t); ok && !slices.Contains(out, v) {
			out = append(out, v)
		}
	}
	slices.Sort(out)
	return out
}

// sideBySide says the most and the least of a figure among some companies,
// with whose they are, what it is on average, and how many have each.
func (l *looker) sideBySide(f termsFigure, of []api.CompanyTermsRow) string {
	having, sum := map[float64][]api.CompanyTermsRow{}, 0.0
	var without []api.CompanyTermsRow
	for _, r := range of {
		mine := f.figuresOf(r)
		if len(mine) == 0 {
			without = append(without, r)
			continue
		}
		own := 0.0
		for _, v := range mine {
			having[v], own = append(having[v], r), own+v
		}
		sum += own / float64(len(mine))
	}
	n := len(of) - len(without)
	if n == 0 {
		return f.title + ": saved for none of these."
	}
	each := slices.Sorted(maps.Keys(having))
	slices.Reverse(each)
	whose := func(v float64) string {
		names := make([]string, 0, maxListed+1)
		for _, r := range having[v][:min(len(having[v]), maxListed)] {
			name := l.company(r.CompanyName)
			if bands := f.bandsOf(r, v); bands != "" {
				name += " (" + bands + ")"
			}
			names = append(names, name)
		}
		return f.shown(v) + ": " + strings.Join(andMore(names, len(having[v])), "; ")
	}
	var says string
	if len(each) == 1 {
		says = fmt.Sprintf("%s: the same with all %d of them that have it, %s.", f.title, n, whose(each[0]))
	} else {
		counts := make([]string, 0, rowsShown+1)
		for _, v := range each[:min(len(each), rowsShown)] {
			counts = append(counts, fmt.Sprintf("%s: %d", f.shown(v), len(having[v])))
		}
		says = fmt.Sprintf("%s: %s %s. %s %s. On average %s (each company's own rates averaged first). How many companies have each: %s.", f.title, f.most, whose(each[0]),
			strings.ToUpper(f.least[:1])+f.least[1:], whose(each[len(each)-1]), f.shown(tenths(sum/float64(n))), strings.Join(andMore(counts, len(each)), ", "))
	}
	if len(without) > 0 {
		says += fmt.Sprintf(" Not saved for %d: %s.", len(without), l.firstOf(without))
	}
	return says
}

// tenths is a figure with one decimal.
func tenths(v float64) float64 { return float64(int(v*10+0.5)) / 10 }

// bandsOf is for which salaries a company's rates have v, "" when all do.
func (f termsFigure) bandsOf(r api.CompanyTermsRow, v float64) string {
	var bands []string
	all := true
	for _, t := range r.Tiers {
		if is, ok := f.of(t); !ok || is != v {
			all = false
		} else if band := salaryBand(r.SalaryCurrency, t); band != "" {
			bands = append(bands, band)
		}
	}
	if all || len(bands) == 0 {
		return ""
	}
	return "yearly salary " + strings.Join(bands, " and ")
}

// salaryBand is "from MYR 60,000 to below MYR 120,000", "" for any salary.
func salaryBand(currency string, t api.CompanyTermsTier) string {
	var out []string
	if v := given(t.SalaryFrom); v != "" {
		out = append(out, "from "+money(currency, v))
	}
	if v := given(t.SalaryBelow); v != "" {
		out = append(out, "below "+money(currency, v))
	}
	return strings.Join(out, " to ")
}

// termsRow is a line of one company's terms.
func (l *looker) termsRow(r api.CompanyTermsRow) string {
	name := l.company(r.CompanyName)
	if r.Type != api.CompanyTypeClient {
		name += " (" + string(r.Type) + ")"
	}
	var pairs []string
	for _, f := range termsFigures {
		says, all := "", f.figuresOf(r)
		if len(all) > 0 {
			says = f.shown(all[0])
		}
		if len(all) > 1 {
			says = strings.TrimSuffix(says, " days") + " to " + f.shown(all[len(all)-1])
		}
		if f.name == "fee" && len(r.Tiers) <= ratesInRow {
			var rates []string
			for _, t := range r.Tiers {
				if v, ok := f.of(t); ok {
					rates = append(rates, strings.TrimSpace(f.shown(v)+" "+salaryBand(r.SalaryCurrency, t)))
				}
			}
			says = strings.Join(rates, ", ")
		}
		if f.name == "fee" && says == "" {
			says = "no percentage saved"
		}
		pairs = append(pairs, f.row, says)
	}
	if on, err := r.SignedOn.Get(); err == nil {
		pairs = append(pairs, "Signed", on.Format("2 Jan 2006"))
	}
	return name + ": " + facts(pairs...)
}

// sortTerms puts the terms in the order of by, as ratesBy writes it; those
// that do not have it saved come last, and equals stand by name, as read.
func sortTerms(of []api.CompanyTermsRow, by string) {
	order, what, _ := strings.Cut(by, " ")
	least := leastWords[order]
	value := func(r api.CompanyTermsRow) (float64, bool) {
		if what == "signed" {
			on, err := r.SignedOn.Get()
			return float64(on.Unix()), err == nil
		}
		all := figureOf(what).figuresOf(r)
		switch {
		case len(all) == 0:
			return 0, false
		case least:
			return all[0], true
		}
		return all[len(all)-1], true
	}
	slices.SortStableFunc(of, func(a, b api.CompanyTermsRow) int {
		x, hasX := value(a)
		y, hasY := value(b)
		switch {
		case !hasX && !hasY || hasX && hasY && x == y:
			return 0
		case !hasY || hasX && (x < y) == least:
			return -1
		}
		return 1
	})
}
