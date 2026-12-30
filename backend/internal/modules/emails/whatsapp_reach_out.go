package emails

// The first message to a candidate about a job, which never says whose job it
// is (1.306.0; the owner: "it shouldn't reveal the job client"). Written by
// rules, not the AI: it is there at once, and nothing in it is a guess.

import (
	"cmp"
	"maps"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// JobBrief is a job without its client. "" is not known, or could only be
// said by giving the client away.
type JobBrief struct {
	Title, Client, Place string // Client: what stands for its name, "a leading Malaysian bank"
	Setup, Type          string // "hybrid", "full-time"
}

// checkReachOut refuses a first message with nobody to write to, or no job.
func checkReachOut(r WhatsAppDraftRequest) error {
	var errs apperr.FieldErrors
	if r.CandidateID == nil {
		errs.Add("candidateId", "is who a first message about a job is for")
	}
	if r.ApplicationID == nil {
		errs.Add("applicationId", "is the job a first message is about")
	}
	return errs.Err()
}

// aboutJob are a candidate's values with their job as j tells it: the fields
// to choose from, and what a template is filled with. The job's title never
// says whose job it is (1.306.1): a template says so with the client's own
// fields, or in the words of the job's ad with unnamedClient ("our client"
// while no ad says more). In a first message those words are all there is of
// the client, also where a template would name it.
func aboutJob(values map[string]string, j JobBrief, first bool) (fields, template map[string]string) {
	fields = maps.Clone(values)
	delete(fields, "job.title")
	for key, v := range map[string]string{"job.title": j.Title, unnamedClient.Key: j.Client} {
		if v != "" {
			fields[key] = v
		}
	}
	if first {
		delete(fields, "company.name")
		delete(fields, "client.name")
	}
	template = maps.Clone(fields)
	template[unnamedClient.Key] = cmp.Or(j.Client, "our client")
	if first {
		template["company.name"] = template[unnamedClient.Key]
	}
	return fields, template
}

// firstMessage introduces the sender and the job, and asks for a call.
func firstMessage(values map[string]string, j JobBrief) string {
	role := "I have a role that may suit you"
	if j.Title != "" {
		role += ": " + j.Title
	}
	if j.Client != "" {
		if j.Title == "" {
			role += ","
		}
		role += " with " + j.Client
	}
	if j.Place != "" && !inTitle(j.Title, j.Place) {
		role += " in " + j.Place
	}
	var kind []string
	for _, k := range []string{j.Setup, j.Type} {
		if k != "" && !inTitle(j.Title, k) {
			kind = append(kind, k)
		}
	}
	if len(kind) > 0 {
		role += " (" + strings.Join(kind, ", ") + ")"
	}
	return "Hi " + values["candidate.firstName"] + ", this is " + values["sender.name"] + " from " + values["agency.name"] + ".\n\n" +
		role + ".\n\nAre you open to a quick call this week?"
}

// inTitle reports a job title that says this already: "Penang" and
// "contract" in "Finance Manager (Contract, Penang)".
func inTitle(title, words string) bool {
	plain := func(s string) string {
		return " " + strings.Join(strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return strings.ContainsRune(" -–—/|,.;:()[]&+", r) }), " ") + " "
	}
	return strings.Contains(plain(title), plain(words))
}
