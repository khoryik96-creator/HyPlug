package candidates

// A work authorization suggested from a candidate's CV: what it says of their
// nationality and of a pass they hold (the pass its reading found, since
// 1.194.0: not one named in a duty). Shown striped on their card until
// someone confirms or sets one; never set on its own.

import (
	"context"
	"encoding/json"
	"regexp"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
)

// WorkAuthSuggestion is a suggested work authorization and why.
type WorkAuthSuggestion struct {
	Status string  `json:"status"`
	Basis  *string `json:"basis,omitempty"`
	Reason string  `json:"reason"`
}

var (
	cvRPT    = regexp.MustCompile(`(?i)\bRP[- ]?T\b|residence pass[- ]talent`)
	cvSpouse = regexp.MustCompile(`(?i)\bspouse(?:'s)? (?:visa|pass)\b|\bdependant(?:'s)? pass\b|\bdependent(?:'s)? pass\b|long[- ]term social visit pass|\bLTSVP\b`)
	cvPR     = regexp.MustCompile(`(?i)\bpermanent resident\b|\bPR (?:holder|status)\b`)
)

// SuggestWorkAuth reads a suggestion from a CV: its nationality (an ISO
// code), and a pass it mentions. home is the agency's country. Nil when the
// CV does not say enough.
func SuggestWorkAuth(nationality, cvText, home string) *WorkAuthSuggestion {
	return suggestWorkAuth(nationality, passInText(cvText), home)
}

// SuggestWorkAuthRead is SuggestWorkAuth with the pass the CV reading
// found (1.194.0: rp_t, spouse_visa, permanent_resident; "" for none of
// the candidate's, such as one named in a duty).
func SuggestWorkAuthRead(nationality, pass, home string) *WorkAuthSuggestion {
	return suggestWorkAuth(nationality, pass, home)
}

// passInText is the first pass a CV's text mentions, in this order (as
// readers before 1.194.0 did not say).
func passInText(text string) string {
	switch {
	case cvRPT.MatchString(text):
		return "rp_t"
	case cvSpouse.MatchString(text):
		return "spouse_visa"
	case cvPR.MatchString(text):
		return "permanent_resident"
	}
	return ""
}

func suggestWorkAuth(nationality, pass, home string) *WorkAuthSuggestion {
	expat := func(basis, reason string) *WorkAuthSuggestion {
		return &WorkAuthSuggestion{Status: "expat_eligible", Basis: &basis, Reason: reason}
	}
	switch {
	case nationality != "" && nationality == home:
		return &WorkAuthSuggestion{Status: "local", Reason: "Nationality on the CV: " + country.Name(nationality)}
	case pass == "rp_t":
		return expat("rp_t", "The CV mentions an RP-T (Residence Pass-Talent)")
	case pass == "spouse_visa":
		return expat("spouse_visa", "The CV mentions a spouse or dependant pass")
	case pass == "permanent_resident":
		return expat("permanent_resident", "The CV mentions permanent residency")
	case nationality != "":
		return &WorkAuthSuggestion{Status: "requires_visa", Reason: "Nationality on the CV: " + country.Name(nationality) + ", and no pass mentioned"}
	}
	return nil
}

// SuggestWorkAuthFromCV keeps a suggestion read from a candidate's CV, while
// they have no work authorization set, in the caller's transaction. pass is
// the pass the CV's reading found ("" for none of theirs); nil when its
// reader did not say (before 1.194.0): the CV's text is read for one.
func (m *Module) SuggestWorkAuthFromCV(ctx context.Context, tx pgx.Tx, candidateID, nationality, cvText string, pass *string) error {
	s := SuggestWorkAuth(nationality, cvText, m.service.phoneRegion)
	if pass != nil {
		s = SuggestWorkAuthRead(nationality, *pass, m.service.phoneRegion)
	}
	if s == nil {
		return nil
	}
	raw, err := json.Marshal(s)
	if err != nil {
		return err
	}
	if err := store.New(tx).SetWorkAuthSuggestion(ctx, store.SetWorkAuthSuggestionParams{ID: candidateID, Suggestion: raw}); err != nil {
		return err
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "candidate.work_authorization_suggested", EntityType: "candidate", EntityID: candidateID,
		Changes: map[string]any{"status": s.Status, "basis": s.Basis, "reason": s.Reason}})
}

func suggestionOf(raw []byte) *WorkAuthSuggestion {
	if len(raw) == 0 {
		return nil
	}
	var s WorkAuthSuggestion
	if json.Unmarshal(raw, &s) != nil || s.Status == "" {
		return nil
	}
	return &s
}
