package jobadder

// A migrated contact's health (1.226.0): pure rules, no database, no AI and
// no email sent. Each archived JobAdder contact is scored from what the
// archive holds about them (when they were last active, the jobs they gave
// and the placements on those jobs, their email, their name, their company's
// website, others like them) and sorted into one of four buckets:
//
//   - keep:  recent, a good email at their own company, a real name, one record;
//   - check: something to look at first (a shared or personal mailbox, an
//     odd name, a duplicate, an email not checked);
//   - moved: worth following (they gave jobs or placements) but their email
//     no longer works, is at another company's domain, or they have gone quiet;
//   - dead:  no history with the agency, and old or with no usable email.
//
// Only keep and check are made live by a release with triage; moved waits in
// a queue, dead stays in the archive. Each reason is said in words.

import (
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Health buckets.
const (
	BucketKeep  = "keep"
	BucketCheck = "check"
	BucketMoved = "moved"
	BucketDead  = "dead"
)

// Email statuses as the health rules read them (the contacts module's email
// check, and "none" for no email).
const (
	EmailValid   = "valid"
	EmailRisky   = "risky"
	EmailInvalid = "invalid"
	EmailUnknown = "unknown"
	EmailNone    = "none"
)

// ContactFacts is what the archive tells about one contact.
type ContactFacts struct {
	FirstName, LastName string
	Email               string // "" for none
	EmailStatus         string // EmailValid ... EmailNone
	EmailReasons        []string
	CompanyName         string
	CompanyWebsite      string     // "" when unknown
	LastActive          *time.Time // the newest of: made or changed in JobAdder, a job they gave, a placement on it
	Jobs, Placements    int        // jobs where they are the contact; placements on those jobs
	Duplicates          int        // other archive contacts with the same email, or the same name at the same company
}

// HealthRules are the owner's thresholds.
type HealthRules struct {
	RecentYears, DeadYears int
	Now                    time.Time
}

// DefaultHealthRules: active in the last 3 years is recent; nothing for 5 is old.
func DefaultHealthRules(now time.Time) HealthRules {
	return HealthRules{RecentYears: 3, DeadYears: 5, Now: now}
}

// Health is a contact's score (0 to 100), bucket and reasons, the strongest first.
type Health struct {
	Score   int
	Bucket  string
	Reasons []string
}

// ContactHealth scores one contact.
func ContactHealth(f ContactFacts, r HealthRules) Health {
	score := 50
	var good, bad []string
	history := f.Jobs > 0 || f.Placements > 0
	recent := f.LastActive != nil && f.LastActive.After(r.Now.AddDate(-r.RecentYears, 0, 0))
	old := f.LastActive == nil || f.LastActive.Before(r.Now.AddDate(-r.DeadYears, 0, 0))

	switch {
	case recent:
		score += 25
		good = append(good, "active in the last "+strconv.Itoa(r.RecentYears)+" years")
	case f.LastActive == nil:
		score -= 25
		bad = append(bad, "no activity on record")
	case old:
		score -= 25
		bad = append(bad, "nothing since "+strconv.Itoa(f.LastActive.Year()))
	default:
		bad = append(bad, "quiet since "+strconv.Itoa(f.LastActive.Year()))
	}
	if f.Placements > 0 {
		score += 15
		good = append(good, countOf(f.Placements, "placement")+" on their jobs")
	}
	if f.Jobs > 0 {
		score += 10
		good = append(good, "gave "+countOf(f.Jobs, "job"))
	}

	switch f.EmailStatus {
	case EmailValid:
		score += 15
	case EmailRisky:
		score -= 5
		bad = append(bad, f.EmailReasons...)
	case EmailInvalid:
		score -= 30
		if len(f.EmailReasons) > 0 {
			bad = append(bad, f.EmailReasons...)
		} else {
			bad = append(bad, "the email does not work")
		}
	case EmailNone:
		score -= 20
		bad = append(bad, "no email")
	default:
		bad = append(bad, "email not checked")
	}
	elsewhere, personal := false, false
	if d := emailDomainOf(f.Email); d != "" {
		switch {
		case freeMail(d):
			personal = true
			score -= 5
			bad = append(bad, "a personal email ("+d+"), not their company's")
		case f.CompanyWebsite != "" && !sameOrg(d, hostOf(f.CompanyWebsite)):
			elsewhere = true
			score -= 10
			bad = append(bad, "the email is at "+d+", not "+hostOf(f.CompanyWebsite)+": moved, or tagged to the wrong company")
		}
	}
	nameOK, why := sensibleName(f.FirstName, f.LastName, f.CompanyName)
	if !nameOK {
		score -= 15
		bad = append(bad, why)
	}
	if f.Duplicates > 0 {
		score -= 5
		bad = append(bad, "also in JobAdder "+countOf(f.Duplicates, "more time"))
	}
	score = max(0, min(100, score))

	emailGone := f.EmailStatus == EmailInvalid || f.EmailStatus == EmailNone
	bucket := BucketCheck
	switch {
	case !history && (old || (emailGone && !recent)):
		bucket = BucketDead
	case history && (emailGone || elsewhere || !recent):
		bucket = BucketMoved
	case recent && f.EmailStatus == EmailValid && !personal && !elsewhere && nameOK && f.Duplicates == 0:
		bucket = BucketKeep
	}
	reasons := bad
	if bucket == BucketKeep || bucket == BucketMoved {
		reasons = append(good, bad...) // what makes them worth keeping or following first
	}
	if reasons == nil {
		reasons = []string{}
	}
	return Health{Score: score, Bucket: bucket, Reasons: reasons}
}

func countOf(n int, word string) string {
	if n == 1 {
		return "1 " + word
	}
	return strconv.Itoa(n) + " " + word + "s"
}

func emailDomainOf(email string) string {
	at := strings.LastIndex(email, "@")
	if at < 0 {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(email[at+1:]))
}

// hostOf is a website's host without www: "" when it has none, when it is
// not one ("N/A", "-") or when it is a page on a site that is not the
// company's own (a Facebook or LinkedIn page, a free site builder).
func hostOf(website string) string {
	s := strings.ToLower(strings.TrimSpace(website))
	s = strings.TrimPrefix(strings.TrimPrefix(s, "https://"), "http://")
	if i := strings.IndexAny(s, "/?#:"); i >= 0 {
		s = s[:i]
	}
	s = strings.Trim(strings.TrimPrefix(s, "www."), ".")
	if !strings.Contains(s, ".") || strings.ContainsAny(s, " ,;@") || notOwnSite[baseDomain(s)] || freeMail(s) {
		return ""
	}
	return s
}

// notOwnSite are sites whose pages are given as a company's website but are not its own.
var notOwnSite = map[string]bool{
	"facebook.com": true, "fb.com": true, "linkedin.com": true, "instagram.com": true, "twitter.com": true, "x.com": true,
	"youtube.com": true, "tiktok.com": true, "linktr.ee": true, "wix.com": true, "wixsite.com": true, "blogspot.com": true,
	"wordpress.com": true, "google.com": true, "business.site": true, "jobstreet.com": true, "jobstreet.com.my": true,
	"jobadder.com": true, "glassdoor.com": true, "indeed.com": true,
}

// baseDomain is a host's organisation part: maju.com.my for mail.maju.com.my, maju.com for hr.maju.com.
func baseDomain(host string) string {
	labels := strings.Split(strings.Trim(host, "."), ".")
	n := len(labels)
	if n >= 3 && len(labels[n-1]) == 2 && secondLevel[labels[n-2]] {
		return strings.Join(labels[n-3:], ".")
	}
	if n >= 2 {
		return strings.Join(labels[n-2:], ".")
	}
	return host
}

var secondLevel = map[string]bool{"com": true, "co": true, "net": true, "org": true, "gov": true, "edu": true, "ac": true, "biz": true}

// sameOrg says whether an email's domain is the website's organisation's,
// the country's domain and the global one taken as the same (maju.com.my, maju.com).
func sameOrg(emailDomain, websiteHost string) bool {
	if websiteHost == "" {
		return true
	}
	a, b := baseDomain(emailDomain), baseDomain(websiteHost)
	return a == b || orgLabel(a) == orgLabel(b)
}

// orgLabel is an organisation domain's name without its ending: maju for maju.com.my.
func orgLabel(base string) string {
	name, _, _ := strings.Cut(base, ".")
	return name
}

// freeMail: a personal mailbox service, not a company's.
func freeMail(domain string) bool {
	if freeMailDomains[domain] {
		return true
	}
	base := baseDomain(domain)
	return strings.HasPrefix(base, "yahoo.") || strings.HasPrefix(base, "hotmail.") || strings.HasPrefix(base, "live.")
}

var freeMailDomains = map[string]bool{
	"gmail.com": true, "googlemail.com": true, "outlook.com": true, "icloud.com": true, "me.com": true, "mac.com": true,
	"aol.com": true, "msn.com": true, "ymail.com": true, "rocketmail.com": true, "protonmail.com": true, "proton.me": true,
	"gmx.com": true, "mail.com": true, "zoho.com": true, "qq.com": true, "163.com": true, "126.com": true,
	"tm.net.my": true, "streamyx.com": true, "singnet.com.sg": true, "pacific.net.sg": true,
}

var (
	digitRe     = regexp.MustCompile(`[0-9]`)
	notNameRe   = regexp.MustCompile(`(?i)\b(manager|director|executive|officer|department|dept|hr|human resources?|recruit(er|ment)?|admin|team|accounts?|sales|finance|enquir(y|ies)|info|reception|ceo|cfo|coo|cto|head|lead|sdn|bhd|pte|ltd|inc|company|test|unknown|n/?a)\b`)
	placeholder = regexp.MustCompile(`(?i)^(jobadder contact|contact|tbc|tba|-+|\.+|x+|na|n/a|none|unknown|test)$`)
)

// sensibleName says whether a name looks like a person's, and why not.
func sensibleName(first, last, company string) (bool, string) {
	whole := strings.Join(strings.Fields(first+" "+last), " ")
	switch {
	case whole == "":
		return false, "no name"
	case placeholder.MatchString(whole) || placeholder.MatchString(strings.TrimSpace(first)):
		return false, `"` + whole + `" is not a name`
	case strings.Contains(whole, "@"):
		return false, "an email in the name"
	case digitRe.MatchString(whole):
		return false, `digits in the name ("` + whole + `")`
	case company != "" && strings.EqualFold(whole, strings.Join(strings.Fields(company), " ")):
		return false, "the company's name as the name"
	case notNameRe.MatchString(whole):
		return false, `"` + whole + `" looks like a role or a company, not a person`
	case strings.TrimSpace(last) == "" && !strings.Contains(strings.TrimSpace(first), " "):
		return false, "only one name (" + whole + ")"
	}
	return true, ""
}
