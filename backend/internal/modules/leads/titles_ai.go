package leads

// Lead finder › Suggest titles with AI: the company's AI is asked for job
// titles (and keywords) related to a CV, from the CV's job titles, skills,
// years and seniority and the places asked for only: never the CV's text,
// its pay or contact details (ReadCVFacts). An "ai" queue job answered by the
// Python worker, counted in the AI usage as lead_finder.

import (
	"context"
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// AIFeature is Lead finder's AI feature in the AI usage.
const AIFeature = "lead_finder"

// CVFacts are what the AI is told of a CV.
type CVFacts struct {
	Titles, Skills []string
	Years          *int
	Seniority      string
}

var (
	skillsHeading = regexp.MustCompile(`(?i)^\W*(key |technical |core |main )?(skills|competencies|competences|expertise|tools|technologies|tech stack)\b[^a-z]*$`)
	skillsInline  = regexp.MustCompile(`(?i)^\W*(key |technical |core |main )?(skills|competencies|competences|expertise|tools|technologies|tech stack)\s*:\s*(\S.*)$`)
	anyHeading    = regexp.MustCompile(`^\W*[A-Z][A-Za-z &/]{2,40}:?\s*$`)
	skillSplit    = regexp.MustCompile(`[,;•|·▪●/\t]+|\s{2,}|^\W+`)
	yearsOf       = regexp.MustCompile(`(?i)\b(\d{1,2})\+?\s*(?:years|yrs)\b`)
	contactish    = regexp.MustCompile(`@|https?:|www\.|\d{6,}|\+\d`)
	digitsOnly    = regexp.MustCompile(`^[\d\s.\-]+$`)
	// orgish lines name an employer or a school, which the AI is never told.
	orgish = regexp.MustCompile(`(?i)\b(sdn|bhd|berhad|ltd|limited|pte|inc|corp|corporation|llc|plc|group|holdings|company|university|universiti|college|school|institute)\b|&|\d`)
	// roleTitle is roleWord as whole words: "Christopher" is no "HR".
	roleTitle = regexp.MustCompile(`(?i)\b(engineer|developer|architect|analyst|manager|executive|specialist|consultant|associate|lead|head|director|partner|recruiter|accountant|controller|officer|advisor|designer|marketer|sales|operations|finance|hr|human resources|data|sap|fico|marketing|legal|compliance|risk|procurement|supply chain)s?\b`)
	// employerCut ends a title where its employer starts: "Finance Manager, Maybank", "Accountant at Grab", "Analyst @ Axiata".
	employerCut = regexp.MustCompile(`(?i)\s*,|\s+(?:at|@)\s+|\s+@`)
	nameFiller  = map[string]bool{"bin": true, "binti": true, "bt": true, "a/l": true, "a/p": true, "al": true, "van": true, "de": true, "the": true}
)

// cvTitleOf is the job title a CV's line holds, without the employer or
// the person's name beside it ("Siti Aminah | Senior Accountant",
// "Finance Manager, Maybank"); "" when it holds none.
func cvTitleOf(line string) string {
	for _, part := range titleParts.Split(line, -1) {
		part = employerCut.Split(part, 2)[0]
		if r := cleanRole(part); len(r) >= 4 && roleTitle.MatchString(r) {
			return r
		}
	}
	return ""
}

// nameWords are the words of the candidate's name, and of the CV's first
// line where it holds no job title (the name heading a CV): a title with
// one of them is never told to the AI.
func nameWords(text string, names []string) map[string]bool {
	out := map[string]bool{}
	add := func(s string) {
		for _, w := range strings.Fields(strings.ToLower(s)) {
			if w = strings.Trim(w, ".,;:()|-"); len([]rune(w)) >= 3 && !nameFiller[w] && !roleTitle.MatchString(w) {
				out[w] = true
			}
		}
	}
	for _, n := range names {
		add(n)
	}
	for _, line := range strings.Split(text, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			for _, part := range titleParts.Split(line, -1) {
				if !roleTitle.MatchString(part) && !contactish.MatchString(part) {
					add(part)
				}
			}
			break
		}
	}
	return out
}

func hasNameWord(title string, words map[string]bool) bool {
	for _, w := range strings.Fields(strings.ToLower(title)) {
		if words[strings.Trim(w, ".,;:()|-")] {
			return true
		}
	}
	return false
}

// ReadCVFacts reads a CV's titles (its role and the lines that look like job
// titles), skills (its skills section), years of work and seniority. Lines
// with an address, a link, a phone number, a date or an employer's or
// school's name are never taken, a title is cut where its employer starts,
// and no title holds a word of the candidate's names (or of the name heading
// the CV); the text's amounts of money are taken out first.
func ReadCVFacts(text, target string, names ...string) CVFacts {
	text = redact.WithoutMoney(redact.WithoutSalary(text))
	role, _ := ResolveRole(RoleSources{Target: target, CV: text})
	out := CVFacts{Titles: []string{}, Skills: []string{}} // never null: the job's schema wants lists
	add := func(list *[]string, s string, most, longest int) {
		s = strings.Trim(squeeze(s), " -–—:.()")
		if s != "" && len(s) <= longest && len(*list) < most && !containsFold(*list, s) && !contactish.MatchString(s) && !digitsOnly.MatchString(s) {
			*list = append(*list, s)
		}
	}
	never := nameWords(text, names)
	if strings.TrimSpace(target) != "" || !hasNameWord(role, never) { // the role asked for is the recruiter's own words
		add(&out.Titles, role, 20, 120)
	}
	lines := strings.Split(text, "\n")
	inSkills := 0
	for _, line := range lines {
		l := strings.TrimSpace(line)
		switch {
		case skillsHeading.MatchString(l):
			inSkills = 12 // the next lines, until a blank line or another heading
			continue
		case skillsInline.MatchString(l): // "Skills: a, b, c" on one line
			for _, part := range skillSplit.Split(skillsInline.FindStringSubmatch(l)[3], -1) {
				add(&out.Skills, part, 30, 60)
			}
			continue
		case inSkills > 0 && (l == "" || anyHeading.MatchString(l)):
			inSkills = 0
		case inSkills > 0:
			inSkills--
			for _, part := range skillSplit.Split(l, -1) {
				add(&out.Skills, part, 30, 60)
			}
			continue
		}
		if len(l) <= 70 && len(strings.Fields(l)) <= 7 && !strings.HasSuffix(l, ".") && !contactish.MatchString(l) && !orgish.MatchString(l) {
			if r := cvTitleOf(l); r != "" && !hasNameWord(r, never) {
				add(&out.Titles, r, 8, 120)
			}
		}
	}
	for _, m := range yearsOf.FindAllStringSubmatch(text, -1) {
		if n, err := strconv.Atoi(m[1]); err == nil && n <= 45 && (out.Years == nil || n > *out.Years) {
			out.Years = &n
		}
	}
	for _, t := range out.Titles { // the most senior title held
		if level := seniorityOf(t); seniorityRank(level) > seniorityRank(out.Seniority) {
			out.Seniority = level
		}
	}
	return out
}

func seniorityOf(role string) string {
	r := " " + strings.ToLower(role) + " "
	switch {
	case hasAny(r, []string{" head ", " director", " vp ", " vice president", " chief "}):
		return "head / director"
	case hasAny(r, []string{" manager", " lead "}):
		return "lead / manager"
	case strings.Contains(r, " senior "):
		return "senior"
	case hasAny(r, []string{" junior ", " executive", " associate "}):
		return "junior / executive"
	case hasAny(r, []string{" intern", " graduate", " trainee"}):
		return "entry level"
	}
	return ""
}

var seniorityLevels = []string{"", "entry level", "junior / executive", "senior", "lead / manager", "head / director"}

func seniorityRank(level string) int { return slices.Index(seniorityLevels, level) }

func aiOff() error {
	return apperr.New(api.ErrorCodeLEADAIOFF,
		"Suggesting titles needs the AI: set up an AI provider in Settings, or wait for next month's AI allowance.")
}

// SuggestTitles asks the company's AI for titles related to a candidate's CV.
func (s *Service) SuggestTitles(ctx context.Context, p authz.Principal, in api.LeadTitleSuggestionInput) (api.LeadTitleSuggestion, error) {
	if !p.Can(api.PermissionCandidatesRead) || !p.Can(api.PermissionDocumentsRead) {
		return api.LeadTitleSuggestion{}, apperr.New(api.ErrorCodeFORBIDDEN, "Lead finder needs permission to see candidates and their CVs.")
	}
	var out api.LeadTitleSuggestion
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		names, err := s.candidates.Names(ctx, tx, []string{in.CandidateId}) // never told to the AI: ReadCVFacts leaves them out
		if err != nil {
			return err
		}
		if _, ok := names[in.CandidateId]; !ok {
			return apperr.NotFound("candidate")
		}
		cv, err := s.cvs.CVForLeads(ctx, tx, in.DocumentId)
		if database.IsNoRows(err) || (err == nil && cv.CandidateID != in.CandidateId) {
			return apperr.NotFound("CV")
		}
		if err != nil {
			return err
		}
		if why := readableCV(cv); why != "" {
			return cvNotReadable(why)
		}
		var access *api.AiAccess
		on := false
		if s.ai != nil {
			if access, on, err = s.ai.Allowed(ctx, tx, p.TenantID, AIFeature); err != nil {
				return err
			}
		}
		if !on {
			return aiOff()
		}
		q := store.New(tx)
		if err := q.DeleteOldTitleSuggestions(ctx); err != nil {
			return err
		}
		row, err := q.InsertTitleSuggestion(ctx, store.InsertTitleSuggestionParams{CandidateID: in.CandidateId, DocumentID: in.DocumentId})
		if err != nil {
			return err
		}
		facts := ReadCVFacts(cv.Text, deref(in.TargetRole), names[in.CandidateId])
		places := []string{}
		if in.Countries != nil {
			for _, c := range *in.Countries {
				if c = squeeze(c); c != "" && len(places) < 12 {
					places = append(places, head(c, 60))
				}
			}
		}
		var target *string
		if t := squeeze(redact.WithoutMoney(deref(in.TargetRole))); t != "" {
			target = &t
		}
		var seniority *string
		if facts.Seniority != "" {
			seniority = &facts.Seniority
		}
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindLeadTitlesSuggest, api.LeadTitlesSuggestJob{
			SuggestionId: row.ID, TargetRole: apiconv.OrNull(target), Titles: facts.Titles, Skills: facts.Skills, Years: apiconv.OrNull(facts.Years),
			Seniority: apiconv.OrNull(seniority), Places: places, Ai: access,
		}); err != nil {
			return err
		}
		out = suggestionToAPI(row)
		return audit.Record(ctx, tx, audit.Entry{Action: "lead_titles.asked", EntityType: "lead_title_suggestion", EntityID: row.ID,
			Changes: map[string]any{"candidateId": in.CandidateId, "documentId": in.DocumentId, "titles": len(facts.Titles), "skills": len(facts.Skills)}})
	})
	return out, err
}

// TitleSuggestion returns a suggestion, once the AI has answered with its titles.
func (s *Service) TitleSuggestion(ctx context.Context, p authz.Principal, id string) (api.LeadTitleSuggestion, error) {
	var out api.LeadTitleSuggestion
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).GetTitleSuggestion(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("title suggestion")
		}
		out = suggestionToAPI(row)
		return err
	})
	return out, err
}

func suggestionToAPI(r store.LeadTitleSuggestion) api.LeadTitleSuggestion {
	titles, keywords := r.Titles, r.Keywords
	if titles == nil {
		titles = []string{}
	}
	if keywords == nil {
		keywords = []string{}
	}
	return api.LeadTitleSuggestion{Id: r.ID, Status: api.LeadTitleSuggestionStatus(r.Status), Titles: titles, Keywords: keywords,
		Error: apiconv.OrNull(r.Error), CreatedAt: r.CreatedAt}
}

// tidyList keeps short, distinct texts.
func tidyList(in []string, most, longest int) []string {
	out := []string{}
	for _, s := range in {
		if s = squeeze(s); s != "" && len(s) <= longest && !containsFold(out, s) && !contactish.MatchString(s) && len(out) < most {
			out = append(out, s)
		}
	}
	return out
}

// titlesSuggested handles lead_titles.suggested: the AI's titles kept, its
// tokens counted for the person who asked.
func (s *Service) titlesSuggested(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var r api.LeadTitlesSuggestedJob
	if err := job.Decode(&r); err != nil {
		return err
	}
	q := store.New(tx)
	row, err := q.GetTitleSuggestion(ctx, r.SuggestionId)
	if database.IsNoRows(err) || (err == nil && row.Status != "asking") {
		return nil // a repeated answer, or gone
	}
	if err != nil {
		return err
	}
	status, failure := "done", (*string)(nil)
	titles, keywords := tidyList(r.Titles, 12, 100), tidyList(r.Keywords, 12, 60)
	reason, _ := r.Error.Get()
	switch {
	case strings.TrimSpace(reason) != "":
		why := head("The AI could not suggest titles: "+strings.TrimSpace(reason), 500)
		status, failure = "failed", &why
	case len(titles) == 0:
		why := "The AI suggested no titles. Try again, or type the titles yourself."
		status, failure = "failed", &why
	}
	if _, err := q.FinishTitleSuggestion(ctx, store.FinishTitleSuggestionParams{ID: row.ID, Status: status, Titles: titles, Keywords: keywords,
		Error: failure, Model: apiconv.ValueOrNil(r.Model)}); err != nil {
		return err
	}
	if s.ai != nil {
		if err := s.ai.RecordAI(ctx, tx, job.TenantID, AIFeature, row.ID, "", &row.CreatedBy, int64(r.InputTokens), int64(r.OutputTokens)); err != nil {
			return err
		}
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "lead_titles.suggested", EntityType: "lead_title_suggestion", EntityID: row.ID,
		Changes: map[string]any{"status": status, "titles": len(titles)}})
}

// titlesDied marks a suggestion failed when its job, or its answer, was given up.
func titlesDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var in struct {
		SuggestionID string `json:"suggestionId"`
	}
	if json.Unmarshal(job.Payload, &in) != nil || in.SuggestionID == "" {
		return nil //nolint:nilerr // names no suggestion
	}
	why := "The AI could not suggest titles. Try again."
	_, err := store.New(tx).FinishTitleSuggestion(ctx, store.FinishTitleSuggestionParams{ID: in.SuggestionID, Status: "failed",
		Titles: []string{}, Keywords: []string{}, Error: &why})
	return err
}
