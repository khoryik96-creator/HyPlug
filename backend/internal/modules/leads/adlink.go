package leads

// Rules for an ad's address, as plain functions: the key that names an ad
// (one ad is one lead, however it came in) and the site it is on.

import (
	"regexp"
	"slices"
	"strings"
)

// Lead origins: how a lead came in.
const (
	OriginFeed     = "feed"     // a source's job board feed or careers page
	OriginManual   = "manual"   // saved by hand
	OriginLinkedIn = "linkedin" // read from LinkedIn by the companion
	OriginFinder   = "finder"   // picked from a Lead finder run
	OriginWeb      = "web"      // picked from an internet search's results
)

var (
	adAddress    = regexp.MustCompile(`(?s)^[Hh][Tt][Tt][Pp][Ss]?://([^/?#@\s]+)(/[^?#\s]*)?(\?[^#\s]*)?(#.*)?$`)
	linkedinView = regexp.MustCompile(`^/jobs/view/(?:[^/]*-)?([0-9]{1,24})/?$`)
	linkedinJobs = regexp.MustCompile(`^/jobs(/search(-results)?|/collections/[^/]+)?/?$`)
	currentJob   = regexp.MustCompile(`^currentJobId=([0-9]{1,24})$`)
	tracking     = regexp.MustCompile(`^(utm_.*|gclid|dclid|fbclid|msclkid|gh_src|trk|trkinfo|trackingid|refid|ref|referrer|src|source|lever-source|lever-origin|mc_cid|mc_eid|_hsenc|_hsmi|li_fat_id|igshid)$`)
)

const linkedinKey = "linkedin.com/jobs/view/"

// URLKey is what names the ad at address, "" when it is not a web address.
// A LinkedIn job, on any country's host (my.linkedin.com), with or without
// its slug ("/jobs/view/hr-manager-at-acme-4012345678"), or the job picked on
// a jobs search page (?currentJobId=), is linkedin.com/jobs/view/<id>, as in
// CV Studio. Any other address is its host (without www.), its path (without
// a closing /) and its parameters other than tracking ones (utm_*, gh_src,
// trk, ref...), sorted; http and https, and the #part, are the same ad.
//
// The migration's job_lead_url_key() in SQL follows the same rule, to give
// the leads saved before it their key (TestURLKeyAgreesWithTheDatabase).
func URLKey(address string) string {
	m := adAddress.FindStringSubmatch(strings.Trim(address, " "))
	if m == nil {
		return ""
	}
	host := strings.TrimPrefix(strings.ToLower(m[1]), "www.")
	path, query := m[2], strings.TrimPrefix(m[3], "?")
	if host == "linkedin.com" || strings.HasSuffix(host, ".linkedin.com") {
		if id := linkedinJobID(path, query); id != "" {
			return linkedinKey + id
		}
	}
	var kept []string
	for p := range strings.SplitSeq(query, "&") {
		name, _, _ := strings.Cut(p, "=")
		if p != "" && !tracking.MatchString(strings.ToLower(name)) {
			kept = append(kept, p)
		}
	}
	slices.Sort(kept)
	key := host + strings.TrimRight(path, "/")
	if len(kept) > 0 {
		key += "?" + strings.Join(kept, "&")
	}
	if len(key) > 1000 {
		return ""
	}
	return key
}

func linkedinJobID(path, query string) string {
	if m := linkedinView.FindStringSubmatch(path); m != nil {
		return m[1]
	}
	if !linkedinJobs.MatchString(path) {
		return ""
	}
	for p := range strings.SplitSeq(query, "&") {
		if m := currentJob.FindStringSubmatch(p); m != nil {
			return m[1]
		}
	}
	return ""
}

// LinkedInJob returns the plain address of the LinkedIn job a key names
// (https://www.linkedin.com/jobs/view/<id>/), "" for any other key.
func LinkedInJob(key string) string {
	id, ok := strings.CutPrefix(key, linkedinKey)
	if !ok {
		return ""
	}
	return "https://www.linkedin.com/jobs/view/" + id + "/"
}

// portalLabels are the job sites known by a part of their host name
// (jobstreet.com.my, my.jobstreet.com, hk.jobsdb.com...).
var portalLabels = []struct{ label, portal string }{
	{"linkedin", "linkedin"}, {"jobstreet", "jobstreet"}, {"jobsdb", "jobsdb"}, {"indeed", "indeed"},
	{"glassdoor", "glassdoor"}, {"hiredly", "hiredly"}, {"foundit", "foundit"}, {"monster", "foundit"},
	{"mycareersfuture", "mycareersfuture"}, {"kalibrr", "kalibrr"}, {"greenhouse", "greenhouse"},
	{"lever", "lever"}, {"ashbyhq", "ashby"}, {"smartrecruiters", "smartrecruiters"},
	{"myworkdayjobs", "workday"}, {"workday", "workday"},
}

// Portal is the site a lead's ad is on: its source's kind for a source's
// lead (a careers page is company_site), else what its address's host names,
// "other" for any other site, and "" without an address.
func Portal(address, sourceKind *string) string {
	if sourceKind != nil {
		if *sourceKind == CareersPage {
			return "company_site"
		}
		return *sourceKind
	}
	if address == nil {
		return ""
	}
	m := adAddress.FindStringSubmatch(strings.Trim(*address, " "))
	if m == nil {
		return ""
	}
	labels := strings.Split(strings.ToLower(m[1]), ".")
	for _, p := range portalLabels {
		if slices.Contains(labels, p.label) {
			return p.portal
		}
	}
	return "other"
}

// companyPageRe is a LinkedIn company page, with or without www and after its name.
var companyPageRe = regexp.MustCompile(`^https?://(?:[a-z]{2,3}\.)?linkedin\.com/company/([A-Za-z0-9%_.-]{1,200})(?:[/?#].*)?$`)

// companyPageOf is a company's LinkedIn page as kept
// (https://www.linkedin.com/company/<name>/), nil for anything else (1.169.0).
func companyPageOf(raw *string) *string {
	if raw == nil {
		return nil
	}
	m := companyPageRe.FindStringSubmatch(strings.TrimSpace(*raw))
	if m == nil {
		return nil
	}
	page := "https://www.linkedin.com/company/" + m[1] + "/"
	return &page
}

// firstPage is the linked company's LinkedIn page in HyPlug, else the one the ad named; nil for neither.
func firstPage(linked string, named *string) *string {
	if linked = strings.TrimSpace(linked); linked != "" {
		return &linked
	}
	return named
}

// samePage: whether the LinkedIn page an ad named can be the one a company
// has in HyPlug, where the names are the same: another "Apex" has another
// page. Unknown on either side, or one of them by its number: it can be.
func samePage(named *string, ours string) bool {
	a, b := companyPageOf(named), companyPageOf(&ours)
	return a == nil || b == nil || byNumber(*a) != byNumber(*b) || strings.EqualFold(*a, *b)
}

// byNumber: LinkedIn's number for a company in its page, instead of its name.
func byNumber(page string) bool {
	return strings.Trim(companyPageRe.FindStringSubmatch(page)[1], "0123456789") == ""
}
