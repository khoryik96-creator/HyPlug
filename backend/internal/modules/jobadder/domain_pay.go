package jobadder

// Which of a JobAdder record's fields hold pay, by their names: a member's
// own ("expectedSalary", "chargeAmount"), or the label of a custom field,
// in whichever shape it comes ({"name": "Placement fee", "value": ...}).

import (
	"encoding/json"
	"slices"
	"strings"
)

// payWords are the words of a field's name (or a custom field's label) that
// say it holds pay, or what a client is charged: those fields go to their
// own table, shown only to roles that may see salaries. Two words together
// are written as one ("mark up", "deal value"). Better one field too many
// than a salary shown.
var payWords = wordSet(
	"salary", "salaries", "compensation", "remuneration", "wage", "wages", "pay", "payrate", "payroll", "rate", "rates",
	"bonus", "bonuses", "commission", "commissions", "allowance", "allowances", "package", "income", "earnings", "ctc", "ote",
	"stipend", "emolument", "emoluments", "basic", "gross", "nett", "drawn", "takehome", "increment", "increments", "incentive",
	"incentives", "hourly", "perdiem", "superannuation", "super",
	// What the client pays, and what is left of it.
	"fee", "fees", "margin", "margins", "markup", "charge", "charges", "charged", "chargeable", "billing", "billings", "billed",
	"billable", "payment", "payments", "payable", "paid", "payout", "payouts", "amount", "amounts", "cost", "costs", "costing",
	"price", "prices", "pricing", "revenue", "retainer", "retainers", "budget", "rebate", "rebates", "profit",
	"invoicetotal", "totalinvoiced", "grandtotal", "totalvalue", "invoicevalue", "contractvalue", "dealvalue", "placementvalue", "jobvalue", "ordervalue",
	// A currency in a label: "Expected (RM)".
	"rm", "myr", "sgd", "usd", "aud", "eur", "gbp", "idr",
)

// notPay are pairs of words that hold no pay, though one of them alone would.
var notPay = wordSet("in charge", "payment terms", "payment term", "payment method", "cost centre", "cost center", "cost code",
	"basic info", "basic information", "basic details", "basic skills")

func wordSet(ws ...string) map[string]bool {
	out := make(map[string]bool, len(ws))
	for _, w := range ws {
		out[w] = true
	}
	return out
}

// isPay reports a name that says it holds pay.
func isPay(name string) bool {
	ws := words(name)
	for i, w := range ws {
		before, after := "", ""
		if i > 0 {
			before = ws[i-1]
		}
		if i+1 < len(ws) {
			after = ws[i+1]
		}
		if (payWords[w] && !notPay[before+" "+w] && !notPay[w+" "+after]) || (after != "" && payWords[w+after]) {
			return true
		}
	}
	return false
}

// payMember reports a record's member that holds pay, by its name or its
// label. JobAdder's "billing" of a placement is who is billed and where: its
// parts go by their own names.
func payMember(key string, raw json.RawMessage) bool {
	if key == "billing" && kindOf(raw) == '{' {
		return false
	}
	return isPay(key) || payValue(raw)
}

// A labelled value: its label is under a key that ends in one of these
// words, what it holds under one of valueKeys.
var (
	labelWords = wordSet("name", "label", "title", "key", "field", "caption", "question", "heading")
	valueKeys  = []string{"value", "values", "answer", "answers", "text", "total"}
)

// labelled reports an object with a label that says it holds pay.
func labelled(o map[string]json.RawMessage) bool {
	for k := range o {
		if slices.Contains(valueKeys, k) {
			continue
		}
		if ws := words(k); len(ws) > 0 && labelWords[ws[len(ws)-1]] {
			if s := text(o, k); s != nil && isPay(*s) {
				return true
			}
		}
	}
	return false
}

// payValue reports an object that is a labelled value whose label says it
// holds pay, wherever it is and whatever the label is under: {"key":
// "Salary", "value": ...}, or on the field's own definition {"field":
// {"name": "Placement fee"}, "value": ...}. An object with no value is not
// one: a job's category {"name": "Pricing"} is only its name.
func payValue(raw json.RawMessage) bool {
	if kindOf(raw) != '{' {
		return false
	}
	o := object(raw)
	if !slices.ContainsFunc(valueKeys, func(k string) bool { _, ok := o[k]; return ok }) {
		return false
	}
	if labelled(o) {
		return true
	}
	for k, inner := range o {
		if !slices.Contains(valueKeys, k) && kindOf(inner) == '{' && labelled(object(inner)) {
			return true
		}
	}
	return false
}

// payItem reports an array item that is a custom field (or the like) whose
// name says it holds pay: {"name": "Expected salary", "value": "9k"}, or
// anything else beside its name (one with only a name and an id, an
// industry called Payments, holds nothing).
func payItem(raw json.RawMessage) bool {
	if kindOf(raw) != '{' {
		return false
	}
	o := object(raw)
	for _, k := range []string{"name", "label", "fieldName", "title"} {
		if s := text(o, k); s != nil && isPay(*s) && holdsMore(o, k) {
			return true
		}
	}
	return payValue(raw)
}

// holdsMore reports an object with more in it than its label, ids, links
// and yes/no flags.
func holdsMore(o map[string]json.RawMessage, label string) bool {
	for k, raw := range o {
		ws := words(k)
		if k == label || k == "links" || (len(ws) > 0 && ws[len(ws)-1] == "id") {
			continue
		}
		switch strings.TrimSpace(string(raw)) {
		case "true", "false", "null":
			continue
		}
		return true
	}
	return false
}
