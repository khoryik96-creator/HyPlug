package companies

// What Bola read of a client's terms of business (1.270.0), cleaned before it
// is kept: only what the Terms form takes, within its limits. A value out of
// them is left empty, never changed; two rates sharing a salary stay as read
// (the form says so on Save). Pure: unit tested.

import (
	"math/big"
	"regexp"
	"strings"
	"time"
)

const (
	readTiersMax       = 20
	readTierRemarksMax = 500
	readTermsNotesMax  = 2000
	termsDaysMax       = 365
)

// TermsRead is what the AI read of a client's terms: nil or empty is what the
// document says nothing of.
type TermsRead struct {
	Tiers          []Tier     `json:"tiers"`
	SalaryCurrency *string    `json:"salaryCurrency,omitempty"`
	SignedOn       *time.Time `json:"signedOn,omitempty"`
	Notes          *string    `json:"notes,omitempty"`
	CheckThese     []string   `json:"checkThese"`
}

var currencyCode = regexp.MustCompile(`^[A-Z]{3}$`)

// CleanTermsRead keeps what the AI read that the Terms form takes.
func CleanTermsRead(in TermsRead) TermsRead {
	out := TermsRead{Tiers: []Tier{}, Notes: readText(in.Notes, readTermsNotesMax, true), CheckThese: shortList(in.CheckThese, checksMax, checkChars)}
	for _, t := range in.Tiers {
		x := Tier{
			SalaryFrom: amountWithin(t.SalaryFrom, nil), SalaryBelow: amountWithin(t.SalaryBelow, nil),
			FeePercent:       amountWithin(t.FeePercent, big.NewRat(100, 1)),
			PaymentTermsDays: daysWithin(t.PaymentTermsDays), GuaranteeDays: daysWithin(t.GuaranteeDays),
			Remarks: readText(t.Remarks, readTierRemarksMax, true),
		}
		if from, below := ratOf(x.SalaryFrom), ratOf(x.SalaryBelow); from != nil && below != nil && from.Cmp(below) >= 0 {
			x.SalaryBelow = nil
		}
		if !x.empty() && len(out.Tiers) < readTiersMax {
			out.Tiers = append(out.Tiers, x)
		}
	}
	if c := readText(in.SalaryCurrency, 3, false); c != nil && currencyCode.MatchString(strings.ToUpper(*c)) {
		code := strings.ToUpper(*c)
		out.SalaryCurrency = &code
	}
	if d := in.SignedOn; d != nil && d.Year() >= 1990 && d.Year() < 2100 {
		out.SignedOn = d
	}
	return out
}

// amountWithin is an amount above 0 (at most most, when given) as the form
// writes it, or nil.
func amountWithin(s *string, most *big.Rat) *string {
	v := ratOf(s)
	if v == nil || v.Sign() <= 0 || (most != nil && v.Cmp(most) > 0) {
		return nil
	}
	return trimZeros(s)
}

func daysWithin(d *int) *int {
	if d == nil || *d < 0 || *d > termsDaysMax {
		return nil
	}
	return d
}
