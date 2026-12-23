package intake

// Very many files dropped at once (1.254.15): a person's own uploads are read
// with the company's AI, but a drop that would take more than a quarter of
// what is left of the month is asked about first, and can be given to the
// free rules instead.

const (
	// askFrom is the fewest files ever asked about: small uploads see no question.
	askFrom = 20
	// askShare: asked when more than one part in this many of what is left.
	askShare = 4
)

// AIUse is about what reading files with the AI takes.
type AIUse struct {
	Ask            bool  // say so before it starts, and offer the free rules
	Tokens         int64 // about
	PercentOfLeft  int   // of what is left this month, at most 100
	PercentOfMonth *int  // of the month's limit (nil: it is an amount of money)
}

// UseOf is what reading files files takes at cost (none when the AI is off).
func UseOf(files int, cost ReadingCost) AIUse {
	if files <= 0 || cost.PerCV <= 0 {
		return AIUse{}
	}
	out := AIUse{Tokens: int64(files) * cost.PerCV}
	if cost.Month > 0 {
		p := percent(out.Tokens, cost.Month)
		out.PercentOfMonth = &p
	}
	if cost.Left <= 0 { // nothing left: the free rules read them all, whatever is chosen
		return out
	}
	out.PercentOfLeft = min(percent(out.Tokens, cost.Left), 100)
	out.Ask = files >= askFrom && out.Tokens*askShare > cost.Left
	return out
}

// percent is part of whole, rounded up, so "about 1%" is never "0%".
func percent(part, whole int64) int { return int((part*100 + whole - 1) / whole) }
