package shortlists

// The candidate's CVs on a client link, as plain functions on plain values:
// in which order they are offered, which one is chosen unless the recruiter
// picks another, and the name the client sees beside it.

import (
	"cmp"
	"slices"
	"strings"
	"time"
)

// How a CV came to be, as the contract spells it, in the order offered.
const (
	Blind     = "blind"     // made by HyPlug without the name
	Formatted = "formatted" // made by HyPlug with it
	Edited    = "edited"    // uploaded, then edited in HyPlug
	Uploaded  = "uploaded"
)

var kinds = []string{Blind, Formatted, Edited, Uploaded}

// ClientCV is a CV of the candidate that may go to a client (cvformats and
// documents modules).
type ClientCV struct {
	ID, Kind, Source, FileName, ContentType string
	PdfStatus                               *string
	Main                                    bool
	CreatedAt                               time.Time
	Shows                                   Shows
	WithSalary                              bool // made with the salary by HyPlug
	Checked                                 bool // what it shows could be checked, all of it
}

// Shows is what a CV's own text shows of the candidate.
type Shows struct{ Name, Email, Phone, LinkedIn, Salary bool }

// ClientCVs are a candidate's CVs that may go to a client.
type ClientCVs struct {
	Reference  string // "Candidate C-4F2K9Q"
	Items      []ClientCV
	SalaryHeld []string // left out: made with the salary, which the user may not see
}

// Pick is the CV chosen among them, or why it may not go, in words for the
// recruiter ("includes the salary, ...").
func (c ClientCVs) Pick(documentID string) (ClientCV, string) {
	for _, cv := range c.Items {
		if cv.ID == documentID {
			return cv, ""
		}
	}
	if slices.Contains(c.SalaryHeld, documentID) {
		return ClientCV{}, "includes the salary, which your role may not see: choose another CV"
	}
	return ClientCV{}, "is not one of their CVs any more: choose another"
}

// Offered puts CVs, given newest first, in the order a recruiter is offered
// them: made by HyPlug (blind, then with the name), edited in HyPlug, then
// uploaded, the main CV first there.
func Offered(cvs []ClientCV) []ClientCV {
	out := slices.Clone(cvs)
	slices.SortStableFunc(out, func(a, b ClientCV) int {
		if by := cmp.Compare(slices.Index(kinds, a.Kind), slices.Index(kinds, b.Kind)); by != 0 || a.Kind != Uploaded || a.Main == b.Main {
			return by
		}
		if a.Main {
			return -1
		}
		return 1
	})
	return out
}

// Suggested is the CV to choose, of those offered (in that order), unless
// the recruiter picks another: the first formatted one, whoever made it, one
// without the salary before one with it; else their main CV, else the
// newest. Nil when there are none.
func Suggested(offered []ClientCV) *string {
	rules := []func(ClientCV) bool{
		func(c ClientCV) bool { return c.Kind != Uploaded && !c.WithSalary },
		func(c ClientCV) bool { return c.Kind != Uploaded },
		func(c ClientCV) bool { return c.Source == "formatted" },
		func(ClientCV) bool { return true }, // the main CV comes first
	}
	for _, rule := range rules {
		if i := slices.IndexFunc(offered, rule); i >= 0 {
			return &offered[i].ID
		}
	}
	return nil
}

// HidesName says whether the client sees the reference instead of the
// candidate's name beside a CV: always with a blind one HyPlug made; else as
// the recruiter asked or, when they did not say, unless the CV's own text
// shows the name (a blind CV made elsewhere never comes with the name
// beside it; nor does one that could not be checked).
func HidesName(cv ClientCV, asked *bool) bool {
	switch {
	case cv.Kind == Blind:
		return true
	case asked != nil:
		return *asked
	}
	return !cv.Shows.Name
}

// Label is the name the client sees beside a CV.
func Label(cv ClientCV, hide *bool, name, reference string) string {
	name = strings.TrimSpace(name)
	if name == "" || HidesName(cv, hide) {
		return reference
	}
	return name
}
