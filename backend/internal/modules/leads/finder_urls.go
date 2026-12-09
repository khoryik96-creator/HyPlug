package leads

// Lead finder: what an ad's address says. Whether it is one job ad (not a
// search, listing or article page), which of Lead finder's sites it is on,
// and the words that point a web search at a site. CV Studio's rules
// (cvstudio_lead_enrich.py _lead_is_direct_job_url, _lead_guess_portal_from_url,
// _lead_portal_domain_hint), as pure functions.

import (
	"net/url"
	"regexp"
	"slices"
	"strings"
)

// Lead finder's sites (LeadFinderPortal in the contract), in CV Studio's order.
const (
	PortalJobStreet       = "jobstreet"
	PortalLinkedIn        = "linkedin"
	PortalFoundit         = "foundit"
	PortalIndeed          = "indeed"
	PortalGlassdoor       = "glassdoor"
	PortalHiredly         = "hiredly"
	PortalJobsDB          = "jobsdb"
	PortalMyCareersFuture = "mycareersfuture"
	PortalKalibrr         = "kalibrr"
	PortalCompanyCareers  = "company_careers"
	PortalOther           = "other"
)

// FinderPortals are all of Lead finder's sites.
var FinderPortals = []string{PortalJobStreet, PortalLinkedIn, PortalFoundit, PortalIndeed, PortalGlassdoor, PortalHiredly,
	PortalJobsDB, PortalMyCareersFuture, PortalKalibrr, PortalCompanyCareers, PortalOther}

var (
	httpAddress    = regexp.MustCompile(`(?i)^https?://`)
	searchEngine   = regexp.MustCompile(`(?i)(^|\.)(google\.[a-z.]+|bing\.com|yahoo\.com|duckduckgo\.com)$`)
	googleCareers  = map[string]string{"google.com": "/about/careers/applications/jobs/results/", "www.google.com": "/about/careers/applications/jobs/results/", "careers.google.com": "/jobs/results/"}
	googleJob      = regexp.MustCompile(`^[0-9]{1,24}(?:-[a-z0-9-]+)?/?$`)
	jobstreetOther = regexp.MustCompile(`^/(companies|my-activity|profile|sign-in|login|register|account|saved-jobs|saved|applied-jobs|applied|applications)(/|$)`)
	jobIDParam     = regexp.MustCompile(`(^|&)job[_-]?id=\d+`)
	listingPath    = regexp.MustCompile(`/(?:jobs|job-search)/`)
	categoryPath   = regexp.MustCompile(`-jobs(?:/|$)`)
	listingLeaf    = regexp.MustCompile(`(?i)^(jobs?|careers?|vacancies|positions|openings|search|listings?|in-[a-z0-9-]+|page-?\d+)$`)
	plainLeaf      = regexp.MustCompile(`^(jobs?|careers?|vacancies|positions|openings|search|listings?)$`)
	atsListing     = regexp.MustCompile(`/(jobs|careers|search|openings)/?$`)
	careerPath     = regexp.MustCompile(`/(job|jobs|career|careers|vacancy|vacancies|position|positions|opening|openings|role|roles)/`)
	careerTail     = regexp.MustCompile(`/(?:job|jobs|career|careers|vacancy|vacancies|position|positions|opening|openings|role|roles)/(.+)$`)
	singleJob      = regexp.MustCompile(`/(?:job|vacancy|position|opening|role)/[^/]+`)
	notAlnum       = regexp.MustCompile(`[^a-z0-9]+`)
	jobParam       = regexp.MustCompile(`(jobid|job_id|job=|reqid|req_id|requisition|gh_jid|currentjobid)=`)
	careersHost    = regexp.MustCompile(`/(careers?|jobs?|vacanc)`)
)

// atsHosts are applicant tracking systems with a page per opening.
var atsHosts = []string{"greenhouse.io", "lever.co", "ashbyhq.com", "workdayjobs.com", "myworkdayjobs.com",
	"smartrecruiters.com", "bamboohr.com", "icims.com", "jobvite.com", "workable.com",
	"successfactors", "recruitee.com", "comeet.co", "oraclecloud.com", "brassring.com",
	"jobadder.com", "pinpointhq.com", "teamtailor.com", "personio.com"}

// nonJobContent are a job site's articles, salary guides and help pages.
var nonJobContent = []string{"/career-advice", "/career-guide", "/careers-advice", "/salary-guide", "/salary-guides",
	"/salary-report", "/salary-centre", "/salary-center", "/career-resources", "/resources/",
	"/trends/", "/blog/", "/articles/", "/news/", "/insights/", "/help/", "/faq"}

// IsNonJobContent reports whether an address is a job site's article,
// salary guide or help page (never a job ad, whatever words it has).
func IsNonJobContent(address string) bool {
	u, err := url.Parse(strings.TrimSpace(address))
	if err != nil {
		return false
	}
	path := strings.ToLower(u.Path)
	return slices.ContainsFunc(nonJobContent, func(m string) bool { return strings.Contains(path, m) })
}

// IsDirectAd reports whether an address is one job ad (a page a recruiter
// can open and read the job on), not a site's home, search, listing or
// category page.
func IsDirectAd(address string) bool {
	address = strings.TrimSpace(address)
	if !httpAddress.MatchString(address) {
		return false
	}
	u, err := url.Parse(address)
	if err != nil {
		return false
	}
	host, path, query := strings.ToLower(u.Host), strings.ToLower(u.Path), strings.ToLower(u.RawQuery)
	if host == "" || path == "" || path == "/" {
		return false
	}
	if searchEngine.MatchString(u.Hostname()) {
		// Google lists its own jobs: only one careers result with its number.
		prefix, ok := googleCareers[strings.ToLower(u.Hostname())]
		rest, isJob := strings.CutPrefix(path, prefix)
		return ok && isJob && googleJob.MatchString(rest)
	}
	params, _ := url.ParseQuery(query)
	trimmed := strings.Trim(path, "/")
	switch {
	case strings.Contains(host, "linkedin.com"):
		return strings.Contains(path, "/jobs/view") || (strings.Contains(path, "/jobs/collections/recommended") && params.Get("currentjobid") != "")
	case strings.Contains(host, "jobstreet") || strings.Contains(host, "jobsdb"):
		if IsNonJobContent(address) || jobstreetOther.MatchString(path) {
			return false
		}
		if jobIDParam.MatchString(query) {
			return true // the split view: /jobs?jobId=87401944
		}
		if listingPath.MatchString(path) || categoryPath.MatchString(path) {
			return false
		}
		parts := strings.Split(strings.TrimRight(path, "/"), "/")
		if listingLeaf.MatchString(parts[len(parts)-1]) {
			return false
		}
		return len(trimmed) >= 8 // its ads' addresses have varied: anything not a listing
	case strings.Contains(host, "indeed"):
		if strings.Contains(path, "/viewjob") {
			return true
		}
		p := strings.TrimRight(path, "/")
		return (p == "/rc/clk" || p == "/pagead/clk") && params.Get("jk") != ""
	case strings.Contains(host, "glassdoor"):
		return strings.Contains(path, "job-listing") || strings.Contains(query, "jl=")
	case strings.Contains(host, "hiredly"):
		return strings.Contains(path, "/jobs/") && len(trimmed) > len("jobs")
	case strings.Contains(host, "mycareersfuture"):
		return strings.Contains(path, "/job/")
	case strings.Contains(host, "kalibrr"):
		return strings.Contains(path, "/jobs/") || strings.Contains(path, "/job/")
	case strings.Contains(host, "monster") || strings.Contains(host, "foundit"):
		return strings.Contains(path, "/job/") || strings.Contains(query, "jobid")
	case slices.ContainsFunc(atsHosts, func(h string) bool { return strings.Contains(host, h) }):
		return len(trimmed) > 8 && !atsListing.MatchString(path)
	}
	if careerPath.MatchString(path) {
		parts := strings.Split(trimmed, "/")
		if plainLeaf.MatchString(parts[len(parts)-1]) {
			return false
		}
		if m := careerTail.FindStringSubmatch(path); m != nil {
			tail := strings.Trim(m[1], "/")
			segments := 0
			for s := range strings.SplitSeq(tail, "/") {
				if s != "" {
					segments++
				}
			}
			if compact := notAlnum.ReplaceAllString(tail, ""); compact != "" && (len(compact) >= 5 || segments >= 2 || singleJob.MatchString(path)) {
				return true
			}
		}
	}
	return jobParam.MatchString(query)
}

// FinderPortal is the Lead finder site a lead's ad is on, from its address
// (or its source): an applicant tracking system's board or a careers page
// is company_careers; an address on another site that looks like a careers
// page is too; anything else (or no address) is other.
func FinderPortal(address, sourceKind *string) string {
	switch p := Portal(address, sourceKind); p {
	case PortalJobStreet, PortalLinkedIn, PortalFoundit, PortalIndeed, PortalGlassdoor, PortalHiredly, PortalJobsDB, PortalMyCareersFuture, PortalKalibrr:
		return p
	case Greenhouse, Lever, Ashby, SmartRecruiters, "workday", "company_site":
		return PortalCompanyCareers
	case "other":
		if u, err := url.Parse(*address); err == nil && (strings.Contains(strings.ToLower(u.Host), "career") || careersHost.MatchString(strings.ToLower(u.Path))) {
			return PortalCompanyCareers
		}
	}
	return PortalOther
}

// PortalSearchHint is what points a web search at a site's ads
// ("site:jobstreet.com/job/"): for one ad per result where the site has a
// page per ad.
func PortalSearchHint(portal string) string {
	switch portal {
	case PortalLinkedIn:
		return "site:linkedin.com/jobs/view/"
	case PortalJobStreet:
		return "site:jobstreet.com/job/"
	case PortalIndeed:
		return "site:indeed.com"
	case PortalGlassdoor:
		return "site:glassdoor.com"
	case PortalFoundit:
		return "site:foundit.my OR site:foundit.sg OR site:monster.com"
	case PortalHiredly:
		return "site:hiredly.com"
	case PortalJobsDB:
		return "site:jobsdb.com"
	case PortalMyCareersFuture:
		return "site:mycareersfuture.gov.sg"
	case PortalKalibrr:
		return "site:kalibrr.com"
	case PortalCompanyCareers:
		return "careers jobs"
	}
	return "jobs"
}
