package jobadder

// JobAdder's job applications (1.285.0): who was on which job, and how far
// they got. A status there is read into one of HyPlug's stages, and kept
// under JobAdder's own name: a step of the job's pipeline, or, once it
// ended, why it closed. The agency's own steps go where its owner had them;
// one JobAdder names otherwise (a status renamed, or added since) goes by
// its words, else by what JobAdder says of it.

import (
	"encoding/json"
	"slices"
	"strings"
	"time"
)

// The JobAdder API routes that hold applications.
const (
	routeApplication        = "/applications/{applicationId}"
	routeApplications       = "/applications"
	routeJobApplications    = "/jobs/{jobId}/applications"
	routePersonApplications = "/candidates/{candidateId}/applications"
	activeOnly              = "/active" // those lists have one of the ones still going, too
)

// Step is one of JobAdder's own pipeline steps: its name there, HyPlug's
// stage for it, and the interview round it is, where the agency keeps that
// category ("": the stage's own).
type Step struct{ Label, Stage, Round string }

// StepsName is what the stage template made of JobAdder's steps is called.
const StepsName = "JobAdder"

// ApplicationSteps are JobAdder's steps of an application still going, in order.
func ApplicationSteps() []Step {
	return []Step{
		{"Applied", "applied", ""}, {"Sourced", "applied", ""},
		{"A Possibility", "screening", ""}, {"Left message to call", "screening", ""}, {"Internal Interview", "screening", ""},
		{"Resume Submitted", "submitted", ""},
		{"Client Interview 1", "interview", "interview"}, {"Client Interview 2/3/4", "interview", "interview_2"},
		{"Final Interview", "interview", "interview_final"}, {"Reference Checking", "interview", "interview_final"},
		{"Offered", "offer", ""},
		{"Placed PERM", "placed", ""}, {"Placed CONTRACT", "placed", ""},
	}
}

// Application is what is read from an application record.
type Application struct {
	Person, Job                     Ref
	JobTitle, JobReference, Company *string
	Status, Source                  *string // as written
	Stage                           string  // HyPlug's: open, rejected or withdrawn
	Step, Note                      string  // JobAdder's name of it: the step it is at, or why it closed
	Channel                         *string // where it came from (nil: a recruiter added it)
	AddedAt, UpdatedAt              *time.Time
}

// ReadApplication reads an application record.
func ReadApplication(record []byte) Application {
	o := object(record)
	a := Application{Person: refOf(o, "candidate", "candidateId"), Job: refOf(o, "job", "jobId"), JobReference: text(o, "jobReference"),
		Status: named(o, "status"), Source: named(o, "source"), AddedAt: moment(o, "createdAt"), UpdatedAt: moment(o, "updatedAt")}
	job := object(o["job"])
	if a.JobTitle = firstText(job, "jobTitle", "title"); a.JobTitle == nil {
		a.JobTitle = firstText(o, "jobTitle")
	}
	a.Company = named(job, "company")
	st := object(o["status"])
	a.Stage = applicationStage(ptr(a.Status), statusFlags{active: flag(st, "active"), rejected: flag(st, "rejected"), first: flag(st, "default"),
		stage: ptr(text(object(st["workflow"]), "stage"))})
	if name := ptr(a.Status); a.Stage == "rejected" || a.Stage == "withdrawn" {
		a.Note = cut(name, 1000)
	} else {
		a.Step = name
	}
	if by := flag(o, "manual"); by == nil || !*by {
		_, advertised := o["jobAd"]
		a.Channel = channelOf(ptr(a.Source), advertised)
	}
	return a
}

// flag is a member that is true or false (nil: neither).
func flag(o map[string]json.RawMessage, key string) *bool {
	var b *bool
	if json.Unmarshal(o[key], &b) != nil {
		return nil
	}
	return b
}

// statusFlags are what JobAdder says of a status besides its name.
type statusFlags struct {
	active, rejected, first *bool
	stage                   string // its workflow stage ("Filled by Us")
}

func applicationStage(name string, is statusFlags) string {
	yes := func(b *bool) bool { return b != nil && *b }
	name = strings.Join(strings.Fields(name), " ")
	steps := ApplicationSteps()
	if i := slices.IndexFunc(steps, func(s Step) bool { return strings.EqualFold(s.Label, name) }); i >= 0 && !yes(is.rejected) {
		return steps[i].Stage
	}
	said, stage := words(strings.ToLower(name)), words(strings.ToLower(is.stage))
	has := func(in []string, any ...string) bool {
		return slices.ContainsFunc(in, func(w string) bool { return slices.Contains(any, w) })
	}
	switch {
	case has(said, "withdrew", "withdrawn", "withdraw"):
		return "withdrawn"
	case yes(is.rejected), has(said, "rejected", "reject", "unsuccessful", "declined", "unsuitable"):
		return "rejected"
	case has(said, "placed", "hired"), has(stage, "filled") && has(stage, "us"): // JobAdder's own: Filled by Us
		return "placed"
	case is.active != nil && !yes(is.active): // over, and not placed
		return "rejected"
	}
	for _, in := range [][]string{said, stage} {
		switch {
		case has(in, "offer", "offered"):
			return "offer"
		case has(in, "interview", "interviewed", "interviewing", "reference", "references"):
			return "interview"
		case has(in, "submitted", "submission", "submit"):
			return "submitted"
		case has(in, "screening", "screened", "shortlisted", "shortlist", "contacted"):
			return "screening"
		}
	}
	if yes(is.first) || has(said, "applied", "new", "sourced") {
		return "applied"
	}
	return "screening"
}

// channelOf is where someone who applied came from, by their application's
// source there; advertised: they answered a job ad.
func channelOf(source string, advertised bool) *string {
	said := words(strings.ToLower(source))
	for _, c := range []struct {
		channel string
		words   []string
	}{
		{"linkedin", []string{"linkedin"}}, {"jobstreet", []string{"jobstreet", "seek"}}, {"indeed", []string{"indeed"}},
		{"facebook", []string{"facebook"}}, {"referral", []string{"referral", "referred", "refer"}},
	} {
		if slices.ContainsFunc(said, func(w string) bool { return slices.Contains(c.words, w) }) {
			return &c.channel
		}
	}
	if !advertised {
		return nil
	}
	other := "other"
	return &other
}
