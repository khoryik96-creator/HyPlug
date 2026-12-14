package documents

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/quote"
)

// groundProfile keeps only the values of p whose quote is in the CV text and
// whose value can be read from the quote (rules in domain.go), and
// counts what it dropped. Jobs and schools left with nothing are dropped.
// One job's title (the current one's) may also be quoted from the file name (fileName,
// read as words: see FileNameWords), for a CV whose jobs have no titles
// ("Resume-Arjun_Example_Sybase_DB_Architect.pdf", 1.172.0). The name,
// email and phone the rules and the AI read differently are settled by
// twoWays (two_ways.go).
func groundProfile(text, fileName string, p api.ParsedProfile) api.ParsedProfile {
	g := grounder{text: quote.Prepare(text)}
	named := grounder{text: quote.Prepare(FileNameWords(fileName))}
	out := api.ParsedProfile{
		Parser:           p.Parser,
		FullName:         g.one(p.FullName, FieldName),
		Email:            g.one(p.Email, FieldText),
		Phone:            g.one(p.Phone, FieldText),
		LinkedinUrl:      g.one(p.LinkedinUrl, FieldURL),
		Location:         g.one(p.Location, FieldPlace),
		Nationality:      g.one(p.Nationality, FieldCountry),
		ResidenceCountry: g.one(p.ResidenceCountry, FieldCountry),
		Industry:         g.one(p.Industry, FieldInferred),
		NoticePeriod:     g.one(p.NoticePeriod, FieldNoticePeriod),
		Skills:           []api.SourcedText{},
		Experience:       []api.ParsedJob{},
		Education:        []api.ParsedEducation{},
	}
	for _, s := range p.Skills {
		if g.ok(s, FieldText) && len(out.Skills) < 100 {
			out.Skills = append(out.Skills, s)
		}
	}
	fromName := false // one job's title, at most, from the file name (the current one's, as the reader picks it)
	for _, j := range p.Experience {
		title := g.one(j.Title, FieldText)
		if !fromName && !isSet(title) && isSet(j.Title) && named.ok(j.Title.MustGet(), FieldText) {
			title, g.dropped, fromName = j.Title, g.dropped-1, true // in the file name, not the text
		}
		j.Title, j.Company, j.Dates = title, g.one(j.Company, FieldText), g.one(j.Dates, FieldText)
		if !j.Dates.IsSpecified() || j.Dates.IsNull() {
			j.StartDate, j.EndDate = nullable.NewNullNullable[string](), nullable.NewNullNullable[string]()
		}
		if (isSet(j.Title) || isSet(j.Company)) && len(out.Experience) < 30 {
			out.Experience = append(out.Experience, j)
		}
	}
	for _, e := range p.Education {
		e.Qualification, e.Institution, e.Dates = g.one(e.Qualification, FieldText), g.one(e.Institution, FieldText), g.one(e.Dates, FieldText)
		if !isSet(e.Dates) {
			e.EndYear = nullable.NewNullNullable[int]()
		}
		if (isSet(e.Qualification) || isSet(e.Institution)) && len(out.Education) < 15 {
			out.Education = append(out.Education, e)
		}
	}
	g.twoWays(p, &out)            // name, email and phone read two ways (rules and AI): both checked
	if p.WorkPass.IsSpecified() { // left out by readers before 1.194.0: the CV's text is read for passes (work_auth)
		out.WorkPass = g.one(p.WorkPass, FieldPass)
	}
	out.Confidence = keptConfidence(p.Confidence, p, out)
	out.Dropped = g.dropped
	return out
}

// keptConfidence is the learned scorer's confidence in the values kept:
// only for a value kept as the reader read it (none for a value dropped, or
// one the AI's reading replaced when the reader's was not in the CV).
func keptConfidence(c *api.CvReadingConfidence, read, kept api.ParsedProfile) *api.CvReadingConfidence {
	if c == nil {
		return nil
	}
	only := func(v *float32, read, kept nullable.Nullable[api.SourcedText]) *float32 {
		r, errRead := read.Get()
		k, errKept := kept.Get()
		if errRead == nil && errKept == nil && r == k {
			return v
		}
		return nil
	}
	out := api.CvReadingConfidence{
		FullName:         only(c.FullName, read.FullName, kept.FullName),
		Email:            only(c.Email, read.Email, kept.Email),
		Phone:            only(c.Phone, read.Phone, kept.Phone),
		Location:         only(c.Location, read.Location, kept.Location),
		Nationality:      only(c.Nationality, read.Nationality, kept.Nationality),
		ResidenceCountry: only(c.ResidenceCountry, read.ResidenceCountry, kept.ResidenceCountry),
		WorkPass:         only(c.WorkPass, read.WorkPass, kept.WorkPass),
	}
	if out == (api.CvReadingConfidence{}) {
		return nil
	}
	return &out
}

type grounder struct {
	text    quote.Source
	dropped int
}

func (g *grounder) ok(s api.SourcedText, kind string) bool {
	// Limits in characters, as the contract counts them (not bytes: Chinese or accented text is longer in bytes).
	keep := utf8.RuneCountInString(s.Value) <= 300 && utf8.RuneCountInString(s.Quote) <= 1000 &&
		g.text.Has(s.Quote) && ValueFromQuote(kind, s.Value, s.Quote)
	if !keep {
		g.dropped++
	}
	return keep
}

func (g *grounder) one(v nullable.Nullable[api.SourcedText], kind string) nullable.Nullable[api.SourcedText] {
	if s, err := v.Get(); err == nil && g.ok(s, kind) {
		return v
	}
	return nullable.NewNullNullable[api.SourcedText]()
}

var (
	fileExtension = regexp.MustCompile(`\.[A-Za-z0-9]{1,5}$`)
	fileSeparator = regexp.MustCompile(`[\s_.,()\[\]\-]+`)
)

// FileNameWords is a file name as words, as the CV reader reads it
// (ai/.../parsing/file_title.py): the extension off, "_", "-", ".", "," and brackets as spaces.
func FileNameWords(name string) string {
	return strings.Join(strings.Fields(fileSeparator.ReplaceAllString(fileExtension.ReplaceAllString(name, ""), " ")), " ")
}

func isSet[T any](v nullable.Nullable[T]) bool {
	_, err := v.Get()
	return err == nil
}
