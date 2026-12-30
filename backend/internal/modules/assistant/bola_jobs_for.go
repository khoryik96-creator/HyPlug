package assistant

// Bola matches a candidate to open jobs (1.225.0): "summarise this candidate
// and match them to my open jobs", sent when a candidate or one of their CVs
// is dropped on Bola's ball, or typed with their page open. Go gathers the
// jobs (Deps.JobsFor) and the AI ranks them against the candidate read: the
// jobs they are already on, then the open jobs to weigh them against (those
// the hourly check noted them for first), each without salary or money; the
// candidate only as their label, never by name or id.

import (
	"fmt"
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// JobsFor is what Bola read to match one candidate to open jobs.
type JobsFor struct {
	CandidateID string
	NotRead     bool         // the recruiter may not see jobs: none were read
	On          []JobOn      // the jobs they are on now (not rejected or withdrawn)
	Jobs        []JobToMatch // the open jobs to match them against, the noted ones first
}

// JobOn is a job the candidate is on, and their stage on it (the id is
// never shown to the AI).
type JobOn struct{ ID, Title, Company, Stage string }

// JobToMatch is an open job to weigh the candidate against.
type JobToMatch struct {
	Job   Job  // as ForAssistant reads it: never its salary
	Noted bool // the hourly check noted them as a strong or good match for it
}

// Limits on the jobs Bola matches a candidate against.
const (
	JobsToMatch       = 8    // jobs listed to match against
	jobForDescription = 1500 // characters of each job's description
)

// jobsForRe are the words that ask to match the candidate read to jobs.
var jobsForRe = regexp.MustCompile(`(?i)\bmatch(es|ing)?\s+(this\s+(candidate|person|profile|cv|resume)|them|him|her)\s+(to|with|against)\b.*\b(jobs?|roles?|vacanc(y|ies)|openings?)\b` +
	`|\bwhich\s+(of\s+my\s+)?(open\s+)?(jobs?|roles?)\s+(would\s+|could\s+|might\s+)?(suits?|fits?)\b` +
	`|\b(jobs?|roles?)\s+(for|that\s+suits?|that\s+fits?)\s+(this\s+(candidate|person|profile|cv|resume)|them|him|her)\b`)

// withNamed puts the open job the question names ("match her to the Senior
// Auditor job") first among the jobs to match, as the AI may name only the
// jobs listed: kept at JobsToMatch, and left out when they are on it already
// (it is listed among those) or none were read (nil: none named).
func (jf JobsFor) withNamed(named *Job) JobsFor {
	if named == nil || jf.NotRead || slices.ContainsFunc(jf.On, func(o JobOn) bool { return o.ID == named.ID }) {
		return jf
	}
	jobs := []JobToMatch{{Job: *named}}
	for _, m := range jf.Jobs {
		if m.Job.ID == named.ID {
			jobs[0].Noted = m.Noted
		} else if len(jobs) < JobsToMatch {
			jobs = append(jobs, m)
		}
	}
	jf.Jobs = jobs
	return jf
}

// AsksJobsFor reports a question asking which open jobs suit the candidate
// read ("match them to my open jobs", "which of my jobs suit her?"); "find
// candidates for this job" asks the other way round.
func AsksJobsFor(question string) bool { return jobsForRe.MatchString(question) }

// jobStatusWords are a job's statuses as the AI reads them.
var jobStatusWords = map[string]string{"open": "open", "on_hold": "on hold", "filled": "filled", "closed": "closed"}

// jobsForSection is what the AI sees of the jobs to match the candidate
// against (nil: none read).
func jobsForSection(jf *JobsFor, labels Labels, text catchUpText) []Section {
	if jf == nil {
		return nil
	}
	label := labels.of(jf.CandidateID)
	title := "Open jobs to match " + label + " against"
	if jf.NotRead {
		return []Section{{Title: title, Text: "Not read: the recruiter may not see jobs. Say so; do not guess which jobs suit them."}}
	}
	var b strings.Builder
	if len(jf.On) > 0 {
		fmt.Fprintf(&b, "%s is already on these jobs (do not suggest them again; say where they are):\n", label)
		for _, j := range jf.On {
			fmt.Fprintf(&b, "- %s at %s: %s\n", jobWords(j.Title), orUnknown(jobWords(j.Company)), orWords(stageWords[j.Stage], j.Stage))
		}
	}
	if len(jf.Jobs) == 0 {
		b.WriteString("No other open jobs to match them against.")
		return []Section{{Title: title, Text: strings.TrimSpace(b.String())}}
	}
	fmt.Fprintf(&b, "The recruiter's open jobs to weigh %s against (at most %d; those the hourly check noted for them first):\n", label, JobsToMatch)
	for i, m := range jf.Jobs {
		j := m.Job
		parts := []string{"status " + orWords(jobStatusWords[j.Status], j.Status)}
		for _, f := range []struct {
			label string
			v     *string
		}{{"location", j.Location}, {"work type", j.WorkType}, {"arrangement", j.WorkArrangement}} {
			if f.v != nil && strings.TrimSpace(*f.v) != "" {
				parts = append(parts, f.label+" "+jobWords(*f.v))
			}
		}
		parts = append(parts, fmt.Sprintf("openings %d", j.Openings))
		fmt.Fprintf(&b, "%d. %s at %s (%s)", i+1, jobWords(j.Title), orUnknown(jobWords(j.CompanyName)), strings.Join(parts, "; "))
		if m.Noted {
			b.WriteString("; noted as a strong or good match by the hourly check")
		}
		b.WriteString("\n")
		if j.Description != nil && strings.TrimSpace(*j.Description) != "" {
			b.WriteString("   Description: " + text.row(redact.WithoutSalary(*j.Description), jobForDescription) + "\n")
		}
	}
	return []Section{{Title: title, Text: strings.TrimSpace(b.String())}}
}

// jobWords is a job's own words as the AI may read them: no salary, money,
// emails, links or phone numbers.
func jobWords(s string) string {
	return redact.WithoutMoney(redact.WithoutSalary(redact.Scrub(strings.TrimSpace(s), redact.Identity{})))
}

func orWords(words, fallback string) string {
	if words == "" {
		return fallback
	}
	return words
}
