package mailcheck

// Shared addresses (1.220.1): the ones job boards, applicant tracking systems
// and teams send from on someone's behalf ("Lutz Koller
// <applications@jobadder.com>"). They are never one person's own, so an email
// from one says nothing about who the person is.

import (
	"slices"
	"strings"
)

// sharedDomains send for others: job boards, applicant tracking systems and
// their mail relays (a subdomain counts too: mail.jobstreet.com).
var sharedDomains = []string{
	"jobadder.com", "jobstreet.com", "jobstreet.com.my", "jobstreet.com.sg", "jobsdb.com", "seek.com.au", "seek.co.nz",
	"linkedin.com", "indeed.com", "indeedemail.com", "glints.com", "hiredly.com", "ricebowl.my", "maukerja.my",
	"jobstore.com", "foundit.my", "foundit.sg", "monster.com", "kalibrr.com", "wobb.my", "jora.com", "mycareersfuture.gov.sg",
	"workday.com", "myworkday.com", "myworkdayjobs.com", "greenhouse.io", "lever.co", "hire.lever.co", "smartrecruiters.com",
	"workable.com", "workablemail.com", "bamboohr.com", "breezy.hr", "recruitee.com", "zohorecruit.com", "jobvite.com",
	"icims.com", "taleo.net", "successfactors.com", "teamtailor.com", "personio.de", "ashbyhq.com", "pinpointhq.com",
	"bullhornstaffing.com", "vincere.io", "manatal.com", "recruitcrm.io", "ceipal.com", "jazzhr.com", "applytojob.com",
}

// sharedNames are the first parts of addresses a team or a system sends from
// (applications@, no-reply@, careers@...), whoever's name goes with them.
var sharedNames = []string{
	"application", "applications", "apply", "applicant", "applicants", "noreply", "no-reply", "no_reply", "donotreply",
	"do-not-reply", "do_not_reply", "notification", "notifications", "notify", "alerts", "mailer-daemon", "postmaster",
	"jobs", "job", "careers", "career", "recruitment", "recruiting", "recruiter", "recruiters", "hr", "talent",
	"hiring", "resume", "resumes", "cv", "cvs", "info", "admin", "support", "team", "hello", "contact", "enquiry",
	"enquiries", "inquiry", "office", "mail", "bounce", "bounces", "reply", "news", "newsletter",
}

// systemNames start the addresses only a system sends from, whatever follows
// them; the other names count only whole (job.seeker@ is someone's own).
var systemNames = []string{"noreply", "no-reply", "no_reply", "donotreply", "do-not-reply", "do_not_reply", "mailer-daemon", "bounce"}

// Shared reports an address someone else sends from on a person's behalf:
// a job board's or tracking system's, or a team's or system's (applications@,
// no-reply@, careers@). It never says the person's own address.
func Shared(address string) bool {
	at := strings.LastIndexByte(address, '@')
	if at <= 0 {
		return false
	}
	local, domain := strings.ToLower(strings.TrimSpace(address[:at])), strings.ToLower(strings.TrimSpace(address[at+1:]))
	if i := strings.IndexByte(local, '+'); i > 0 {
		local = local[:i] // applications+12123@ is applications@
	}
	if slices.Contains(sharedNames, local) {
		return true
	}
	for _, n := range systemNames { // noreply-12123@, bounce.abc@: a system's, whatever follows
		if strings.HasPrefix(local, n) {
			return true
		}
	}
	for _, d := range sharedDomains {
		if domain == d || strings.HasSuffix(domain, "."+d) {
			return true
		}
	}
	return false
}
