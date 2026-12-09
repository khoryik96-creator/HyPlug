package leads

// Lead finder: the role family a CV (or a target role) is in, and the job
// titles to look for. CV Studio's rules (cvstudio_lead_enrich.py
// _LEAD_FAMILY_PATTERNS ... _lead_job_title_angles), as pure functions: the
// CV's own strong role family wins over a target role that does not suit it,
// and titles are added only within that family, so a Data Engineer whose CV
// mentions HR stakeholders is not sent HR jobs.

import (
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strings"
)

type roleFamily struct {
	name, defaultTitle string
	patterns           []*regexp.Regexp
	boost              []string // single words that also count (1 each; 2 for database_dba)
	titles             []string
}

func patterns(p ...string) []*regexp.Regexp {
	out := make([]*regexp.Regexp, len(p))
	for i, s := range p {
		out[i] = regexp.MustCompile(`(?i)` + s)
	}
	return out
}

// roleFamilies are CV Studio's, in its order.
var roleFamilies = []roleFamily{
	{name: "hr", defaultTitle: "HR Executive", patterns: patterns(
		`\bhr\s+(executive|assistant|manager|specialist|generalist|officer|administrator|admin|business partner|bp|partner|operations|shared services|shared service)\b`,
		`\b(human resources|people\s*&\s*culture|talent acquisition|recruiter|recruitment consultant|payroll specialist|employee relations|compensation and benefits|c&b|learning and development|l&d|organizational development|organisation development)\b`),
		titles: []string{"HR Executive", "Human Resources Executive", "HR Specialist", "HR Generalist", "HR Manager",
			"Senior HR Manager", "HR Business Partner", "People Partner", "People & Culture Manager",
			"Talent Acquisition Specialist", "Talent Acquisition Partner", "Talent Acquisition Manager", "Recruiter",
			"Employee Relations Specialist", "Compensation and Benefits Specialist", "Learning and Development Specialist",
			"HR Operations Specialist", "Payroll Specialist", "HR Shared Services Specialist"}},
	{name: "data", defaultTitle: "Data Engineer", patterns: patterns(
		`\b(data engineer|data engineering|senior data engineer|lead data engineer|data platform|data architect|etl|elt|data warehouse|data lake|lakehouse|databricks|snowflake|spark|pyspark|airflow|dbt|analytics engineer|bi developer|business intelligence|data analyst|data scientist|machine learning|mlops|ai engineer|data governance)\b`),
		boost: []string{"python", "sql", "spark", "pyspark", "databricks", "snowflake", "airflow", "dbt"},
		titles: []string{"Data Engineer", "Senior Data Engineer", "Lead Data Engineer", "Data Platform Engineer", "Data Architect",
			"ETL Developer", "Data Warehouse Engineer", "Analytics Engineer", "Data Analyst", "Senior Data Analyst",
			"Business Intelligence Analyst", "BI Developer", "Data Scientist", "Machine Learning Engineer", "MLOps Engineer", "AI Engineer",
			"Data Governance Analyst"}},
	{name: "software_tech", defaultTitle: "Software Engineer", patterns: patterns(
		`\b(software engineer|software developer|backend developer|front[- ]?end developer|full[- ]?stack developer|mobile developer|qa engineer|test engineer|solution architect|technical architect|cloud engineer|devops|sre|site reliability|platform engineer|infrastructure engineer|cybersecurity|security engineer|application support|production support|systems engineer|network engineer|euc|desktop support|end user computing|it support)\b`),
		boost: []string{"java", "javascript", "react", "node", ".net", "kubernetes", "aws", "azure", "gcp"},
		titles: []string{"Software Engineer", "Software Developer", "Backend Developer", "Frontend Developer", "Full Stack Developer", "Mobile Developer",
			"QA Engineer", "Test Engineer", "Solution Architect", "Technical Architect", "Cloud Engineer", "DevOps Engineer",
			"SRE Engineer", "Platform Engineer", "Infrastructure Engineer", "Cybersecurity Analyst", "Application Support Analyst",
			"Production Support Analyst", "IT Project Manager", "Technical Project Manager", "EUC Engineer", "Desktop Support Engineer"}},
	{name: "finance", defaultTitle: "Finance Executive", patterns: patterns(
		`\b(finance executive|finance analyst|finance manager|head of finance|chief financial officer|cfo|accountant|accounting|accounts payable|accounts receivable|accounts executive|ap analyst|ar analyst|r2r|record to report|otc|order to cash|p2p|procure to pay|fp&a|financial analyst|financial controller|treasury|tax executive|tax manager|audit executive|internal auditor|shared services analyst|finance operations|payroll executive|payroll specialist|payroll manager|credit control|credit controller|billing executive|billing specialist|collections executive|bookkeeper|cost accountant|general ledger accountant|gl accountant)\b`),
		boost: []string{"ifrs", "audit", "tax", "treasury", "fp&a"},
		titles: []string{"Finance Executive", "Finance Analyst", "Finance Manager", "Head of Finance", "Accountant", "Senior Accountant",
			"Accounting Manager", "Accounts Executive", "Accounts Payable Specialist", "Accounts Receivable Specialist",
			"Record to Report Analyst", "Order to Cash Analyst", "Procure to Pay Analyst", "FP&A Analyst", "FP&A Manager",
			"Financial Analyst", "Financial Controller", "Treasury Analyst", "Treasury Manager", "Tax Executive", "Tax Manager",
			"Audit Executive", "Internal Auditor", "Shared Services Analyst", "Finance Operations Specialist"}},
	{name: "operations", defaultTitle: "Operations Executive", patterns: patterns(
		`\b(operations executive|operations specialist|operations analyst|operations manager|head of operations|business operations|process improvement|continuous improvement|supply chain|logistics|warehouse|fulfillment|procurement|purchasing|production supervisor|production manager|manufacturing|plant manager|quality executive|qa executive|qc executive|customer service|contact centre|call center)\b`),
		titles: []string{"Operations Executive", "Operations Specialist", "Operations Analyst", "Operations Manager", "Head of Operations",
			"Business Operations Manager", "Process Improvement Specialist", "Supply Chain Executive", "Supply Chain Analyst",
			"Supply Chain Manager", "Logistics Executive", "Logistics Manager", "Warehouse Manager", "Procurement Executive",
			"Procurement Specialist", "Production Supervisor", "Production Manager", "Manufacturing Engineer", "Plant Manager",
			"Quality Executive", "QA Executive", "QC Executive", "Customer Service Executive", "Customer Service Manager"}},
	{name: "marketing", defaultTitle: "Marketing Executive", patterns: patterns(
		`\b(marketing executive|marketing specialist|marketing manager|brand executive|brand manager|digital marketing|performance marketing|growth marketer|growth marketing|seo specialist|sem specialist|content marketing|social media|communications executive|communications manager|pr executive|crm executive|campaign manager|ecommerce|e-commerce|trade marketing|market research|events executive)\b`),
		titles: []string{"Marketing Executive", "Marketing Specialist", "Marketing Manager", "Brand Executive", "Brand Manager",
			"Digital Marketing Executive", "Digital Marketing Specialist", "Digital Marketing Manager", "Performance Marketing Specialist",
			"Performance Marketing Manager", "Growth Marketer", "Growth Manager", "SEO Specialist", "SEM Specialist",
			"Content Marketing Specialist", "Social Media Executive", "Social Media Manager", "Communications Executive",
			"Communications Manager", "PR Executive", "CRM Executive", "Campaign Manager", "Ecommerce Executive", "Trade Marketing Executive"}},
	{name: "sales", defaultTitle: "Sales Executive", patterns: patterns(
		`\b(sales executive|sales representative|sales consultant|sales manager|business development|bd manager|account executive|account manager|key account|commercial executive|commercial manager|partnerships manager|channel sales|retail sales|customer success|client success|revenue operations|pre[- ]?sales)\b`),
		titles: []string{"Sales Executive", "Sales Representative", "Sales Consultant", "Sales Manager", "Business Development Executive",
			"Business Development Manager", "Account Executive", "Account Manager", "Key Account Executive", "Key Account Manager",
			"Commercial Executive", "Commercial Manager", "Partnerships Manager", "Channel Sales Manager", "Customer Success Executive",
			"Customer Success Manager", "Pre-Sales Consultant"}},
	{name: "legal_risk", defaultTitle: "Compliance Executive", patterns: patterns(
		`\b(legal executive|legal counsel|general counsel|legal advisor|legal manager|contracts specialist|contracts manager|contract manager|company secretary|corporate secretarial|compliance executive|compliance analyst|compliance manager|compliance officer|chief compliance officer|chief risk officer|regulatory compliance|risk analyst|risk manager|operational risk|governance specialist|aml analyst|kyc analyst|data protection officer|privacy specialist)\b`),
		titles: []string{"Legal Executive", "Legal Counsel", "Legal Manager", "Contracts Specialist", "Compliance Executive", "Compliance Analyst",
			"Compliance Manager", "Regulatory Compliance Specialist", "Risk Analyst", "Risk Manager", "Governance Specialist",
			"AML Analyst", "KYC Analyst", "Data Protection Officer", "Privacy Specialist"}},
	{name: "admin", defaultTitle: "Admin Executive", patterns: patterns(
		`\b(admin executive|administrative assistant|administration manager|office manager|business support|executive assistant|personal assistant|secretary|receptionist|facilities executive|facilities manager|corporate services)\b`),
		titles: []string{"Admin Executive", "Administrative Assistant", "Administration Manager", "Office Manager", "Business Support Executive",
			"Business Support Manager", "Executive Assistant", "Personal Assistant", "Secretary", "Receptionist", "Facilities Executive"}},
	{name: "product_design", defaultTitle: "Product Manager", patterns: patterns(
		`\b(product executive|product analyst|product manager|senior product manager|product owner|product lead|ux designer|ui designer|product designer|ux researcher|service designer|customer experience|cx manager)\b`),
		titles: []string{"Product Executive", "Product Analyst", "Product Manager", "Senior Product Manager", "Product Owner", "Product Lead",
			"Business Analyst", "UX Designer", "UI Designer", "Product Designer", "UX Researcher", "Service Designer",
			"Customer Experience Executive", "Customer Experience Manager", "CX Manager"}},
	{name: "oil_gas", defaultTitle: "Oil and Gas Engineer", patterns: patterns(
		`\b(oil and gas|o&g|petroleum|upstream|downstream|offshore|marine engineer|epc|hse|ehs|process engineer|rotating equipment|static equipment|maintenance engineer|turnaround planner|reliability engineer|energy analyst)\b`),
		titles: []string{"Oil and Gas Engineer", "Process Engineer", "Project Engineer", "Maintenance Engineer", "Mechanical Engineer",
			"Electrical Engineer", "Instrumentation Engineer", "HSE Executive", "HSE Manager", "Offshore Engineer", "Marine Engineer",
			"EPC Project Manager", "Turnaround Planner", "Reliability Engineer", "Rotating Equipment Engineer", "Static Equipment Engineer"}},
	{name: "consulting_project", defaultTitle: "Business Analyst", patterns: patterns(
		`\b(management consultant|strategy consultant|business consultant|advisory consultant|transformation consultant|change management|business analyst|senior business analyst|pmo analyst|pmo consultant|project consultant|implementation consultant|project manager|programme manager|program manager|delivery manager)\b`),
		titles: []string{"Consultant", "Senior Consultant", "Management Consultant", "Strategy Consultant", "Business Consultant",
			"Advisory Consultant", "Transformation Consultant", "Change Management Consultant", "Business Analyst", "Senior Business Analyst",
			"PMO Analyst", "PMO Consultant", "Project Consultant", "Implementation Consultant", "Project Manager", "Programme Manager"}},
	{name: "sap_erp", defaultTitle: "SAP Consultant", patterns: patterns(
		`\b(sap fico|sap basis|sap consultant|sap functional|sap solution architect|sap finance|sap mm|sap sd|sap abap|s/4hana|s4hana|erp consultant|erp business analyst|enterprise applications|oracle consultant|workday consultant|microsoft dynamics)\b`),
		titles: []string{"SAP FICO Consultant", "SAP Consultant", "SAP Functional Consultant", "SAP Solution Architect", "SAP Finance Lead",
			"SAP MM Consultant", "SAP SD Consultant", "SAP ABAP Developer", "S/4HANA Consultant", "ERP Consultant",
			"ERP Business Analyst", "Enterprise Applications Consultant", "Business Applications Analyst", "Oracle Consultant", "Workday Consultant"}},
	{name: "database_dba", defaultTitle: "Database Administrator", patterns: patterns(
		`\b(database administrator|dba|oracle dba|oracle rac|exadata|mysql dba|sql server dba|postgresql dba|postgres dba|mongodb dba|db2 dba|database engineer|database architect|database administration|rman|data guard|golden gate|asm administrator|database reliability engineer|dre)\b`),
		boost: []string{"rac", "exadata", "rman", "asm", "data guard", "dataguard", "goldengate", "golden gate",
			"pl/sql", "plsql", "t-sql", "tsql", "asm administrator", "tablespace", "oem", "toad"},
		titles: []string{"Database Administrator", "Senior Database Administrator", "Oracle DBA", "Oracle RAC DBA", "Exadata DBA",
			"MySQL DBA", "SQL Server DBA", "PostgreSQL DBA", "MongoDB DBA", "DB2 DBA", "Database Engineer",
			"Database Architect", "Database Reliability Engineer", "Lead Database Administrator", "Database Team Lead",
			"Database Consultant", "Data Guard Administrator", "Database Operations Engineer"}},
}

var (
	terminalRoleWords = []string{"manager", "head", "director", "vp", "svp", "chief", "lead", "executive", "specialist", "analyst",
		"engineer", "developer", "consultant", "assistant", "associate", "officer", "accountant", "recruiter",
		"designer", "scientist", "administrator", "dba", "controller", "auditor", "secretary", "counsel",
		"marketer", "representative", "technician", "coordinator", "planner", "supervisor", "architect",
		"partner", "clerk", "principal"}
	seniorityWords = []string{"senior", "lead", "principal", "head", "director", "vp", "svp", "chief",
		"junior", "intern", "trainee", "fresh", "assistant", "associate"}
	freshGraduate = []string{"fresh graduate", "graduate trainee", "management trainee", "entry level", "internship"}
	spaces        = regexp.MustCompile(`\s+`)
)

// hasWord reports whether word appears in text (lower case) with no letter
// or digit right before or after it ("hr" is not in "through").
func hasWord(text, word string) bool {
	for i := 0; ; {
		j := strings.Index(text[i:], word)
		if j < 0 {
			return false
		}
		start, end := i+j, i+j+len(word)
		if (start == 0 || !isAlnum(text[start-1])) && (end == len(text) || !isAlnum(text[end])) {
			return true
		}
		i = start + 1
	}
}

func isAlnum(c byte) bool { return c >= 'a' && c <= 'z' || c >= '0' && c <= '9' }

func hasAnyWord(text string, words []string) bool {
	return slices.ContainsFunc(words, func(w string) bool { return hasWord(text, w) })
}

// hasAny is CV Studio's _lead_has_any: short terms (3 characters or fewer,
// such as "hr" or "c&b") as words, longer ones anywhere.
func hasAny(text string, terms []string) bool {
	text = strings.ToLower(text)
	for _, t := range terms {
		t = strings.ToLower(strings.TrimSpace(t))
		switch {
		case t == "":
		case len(t) <= 3:
			if hasWord(text, t) {
				return true
			}
		case strings.Contains(text, t):
			return true
		}
	}
	return false
}

func squeeze(s string) string { return strings.TrimSpace(spaces.ReplaceAllString(s, " ")) }

// head is the first n characters (not bytes) of s.
func head(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

func familyScores(text string) map[string]int {
	text = strings.ToLower(squeeze(text))
	scores := map[string]int{}
	for _, f := range roleFamilies {
		score := 0
		for _, p := range f.patterns {
			score += 3 * len(p.FindAllStringIndex(text, -1))
		}
		weight := 1
		if f.name == "database_dba" {
			weight = 2 // distinctive enough that a few make a DBA's CV
		}
		for _, w := range f.boost {
			if hasWord(text, w) {
				score += weight
			}
		}
		if score > 0 {
			scores[f.name] = score
		}
	}
	return scores
}

// familiesOf are the strong role families in text: within 65% of the best
// (and at least 3), best first, at most limit.
func familiesOf(text string, limit int) []string {
	scores := familyScores(text)
	best := 0
	for _, s := range scores {
		best = max(best, s)
	}
	names := make([]string, 0, len(scores))
	for name, s := range scores {
		if float64(s) >= max(3, float64(best)*0.65) {
			names = append(names, name)
		}
	}
	sort.Slice(names, func(i, j int) bool {
		if scores[names[i]] != scores[names[j]] {
			return scores[names[i]] > scores[names[j]]
		}
		return names[i] < names[j]
	})
	if len(names) > limit {
		names = names[:limit]
	}
	return names
}

// RoleSources is what the role is worked out from: the target role typed in,
// the CV's text (its pay already taken out), notes about the candidate, and
// industries.
type RoleSources struct {
	Target, CV, Context, Industry string
}

// cvFamilies are the CV's own role families, from the parts that say what
// the candidate does: the CV's opening (3,500 characters), the notes and the
// industry, not the whole CV, whose projects and stakeholders name other work.
func (s RoleSources) cvFamilies() []string {
	return familiesOf(strings.Join([]string{head(s.CV, 3500), head(s.Context, 1200), head(s.Industry, 500)}, " "), 2)
}

func (s RoleSources) primaryFamilies(target string) []string {
	if target != "" {
		if f := familiesOf(target, 2); len(f) > 0 {
			return f
		}
	}
	return s.cvFamilies()
}

func familyNamed(name string) roleFamily {
	i := slices.IndexFunc(roleFamilies, func(f roleFamily) bool { return f.name == name })
	return roleFamilies[i]
}

// ResolveRole is the role to look for: the target role typed in, unless it
// is in another role family than the CV's own (then the CV's family's usual
// title, and a warning saying so); without a target, the CV's family's usual
// title; "" when neither says.
func ResolveRole(s RoleSources) (role, warning string) {
	target := squeeze(s.Target)
	cv := s.cvFamilies()
	targetFamilies := familiesOf(target, 2)
	if target != "" && len(targetFamilies) > 0 && len(cv) > 0 && !slices.ContainsFunc(targetFamilies, func(f string) bool { return slices.Contains(cv, f) }) {
		role = familyNamed(cv[0]).defaultTitle
		return role, fmt.Sprintf("The target role %q does not suit this CV's kind of work, so Lead finder looked for %q instead.", target, role)
	}
	if target != "" {
		return target, ""
	}
	if len(cv) > 0 {
		return familyNamed(cv[0]).defaultTitle, ""
	}
	return "", ""
}

// TitleAngles are the job titles to look for (at most 40): the role and its
// levels ("Senior ...", "Lead ...", "... Manager" when it names no level or
// job word), then the titles of its role family (from the role, else from
// the CV), then entry-level titles for a fresh graduate; generic titles
// when nothing names a family.
func TitleAngles(role string, s RoleSources) []string {
	var titles []string
	add := func(items ...string) {
		for _, t := range items {
			t = squeeze(t)
			if t != "" && !containsFold(titles, t) {
				titles = append(titles, t)
			}
		}
	}
	role = squeeze(role)
	if role != "" {
		add(role)
		r := strings.ToLower(role)
		hasLevel, hasJob := hasAnyWord(r, seniorityWords), hasAnyWord(r, terminalRoleWords)
		if !hasAnyWord(r, []string{"senior", "lead", "principal", "head", "director", "vp", "svp", "chief"}) {
			add("Senior " + role)
		}
		if !hasAnyWord(r, []string{"senior", "lead", "head", "director", "vp", "svp", "chief"}) {
			add("Lead " + role)
		}
		if !hasJob {
			add(role + " Manager")
		}
		if !hasLevel {
			add("Assistant "+role, "Junior "+role)
		}
		if !hasJob {
			add(role+" Executive", role+" Specialist", role+" Consultant", role+" Analyst")
		}
	}
	for _, f := range s.primaryFamilies(role) {
		add(familyNamed(f).titles...)
	}
	if hasAny(strings.Join([]string{role, s.Context, head(s.CV, 2500)}, " "), freshGraduate) {
		add("Graduate Trainee", "Management Trainee", "Junior Executive", "Junior Specialist", "Entry Level")
	}
	if len(titles) == 0 {
		add("Executive", "Senior Executive", "Specialist", "Analyst", "Associate", "Consultant", "Manager")
	}
	if len(titles) > 40 {
		titles = titles[:40]
	}
	return titles
}
