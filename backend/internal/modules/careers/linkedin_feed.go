package careers

// The careers page's open ads as LinkedIn's XML job feed (1.134.0), the one
// LinkedIn reads for job wrapping: LinkedIn posts each job and takes it down
// once it is no longer in the feed. Each job's apply link is its ad on the
// careers page with ?via=linkedin, so applicants count as from LinkedIn.

import (
	"bytes"
	"encoding/xml"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type linkedInFeed struct {
	XMLName          xml.Name      `xml:"source"`
	LastBuildDate    string        `xml:"lastBuildDate"`
	PublisherURL     string        `xml:"publisherUrl"`
	Publisher        string        `xml:"publisher"`
	ExpectedJobCount int           `xml:"expectedJobCount"`
	Jobs             []linkedInJob `xml:"job"`
}

type cdata struct {
	Text string `xml:",cdata"`
}

type linkedInJob struct {
	PartnerJobID   cdata  `xml:"partnerJobId"`
	Company        cdata  `xml:"company"`
	Title          cdata  `xml:"title"`
	Description    cdata  `xml:"description"`
	ApplyURL       cdata  `xml:"applyUrl"`
	Location       *cdata `xml:"location,omitempty"`
	Country        *cdata `xml:"country,omitempty"`
	JobType        *cdata `xml:"jobtype,omitempty"`
	WorkplaceTypes *cdata `xml:"workplaceTypes,omitempty"`
}

// LinkedIn's words for a job's type and where it is done.
var (
	linkedInJobTypes = map[string]string{
		"full_time": "FULL_TIME", "part_time": "PART_TIME", "contract": "CONTRACT", "temporary": "TEMPORARY", "internship": "INTERNSHIP",
	}
	linkedInWorkplaces = map[string]string{"onsite": "On-site", "hybrid": "Hybrid", "remote": "Remote"}
)

// LinkedInFeed renders a careers page's ads as LinkedIn's XML job feed.
func LinkedInFeed(company, slug, publicURL string, ads []Ad, now time.Time) ([]byte, error) {
	page := publicURL + "/careers/" + url.PathEscape(slug)
	company = xmlText(company)
	f := linkedInFeed{LastBuildDate: now.UTC().Format(http.TimeFormat), PublisherURL: page, Publisher: company, ExpectedJobCount: len(ads)}
	for _, a := range ads {
		j := linkedInJob{
			PartnerJobID: cdata{a.ID}, Company: cdata{company}, Title: cdata{xmlText(a.Title)},
			Description: cdata{descriptionHTML(xmlText(a.Description))}, ApplyURL: cdata{page + "/" + a.ID + "?via=linkedin"},
		}
		var place []string
		if a.Location != nil && strings.TrimSpace(xmlText(*a.Location)) != "" {
			// An ad's location is free text ("Our client hub, Shah Alam"), not
			// always a city, so it goes in location (LinkedIn reads it whole).
			place = append(place, strings.TrimSpace(xmlText(*a.Location)))
		}
		if a.Country != nil && xmlText(*a.Country) != "" {
			country := xmlText(*a.Country)
			place = append(place, country)
			j.Country = &cdata{country}
		}
		if len(place) > 0 {
			j.Location = &cdata{strings.Join(place, ", ")}
		}
		if a.WorkType != nil {
			if t, ok := linkedInJobTypes[*a.WorkType]; ok {
				j.JobType = &cdata{t}
			}
		}
		if a.WorkArrangement != nil {
			if w, ok := linkedInWorkplaces[*a.WorkArrangement]; ok {
				j.WorkplaceTypes = &cdata{w}
			}
		}
		f.Jobs = append(f.Jobs, j)
	}
	var buf bytes.Buffer
	buf.WriteString(xml.Header)
	enc := xml.NewEncoder(&buf)
	enc.Indent("", "  ")
	if err := enc.Encode(f); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// xmlText keeps only what XML allows. CDATA writes text byte for byte, so
// one form feed or vertical tab pasted from a PDF or Word (characters XML
// forbids) would make the whole feed unreadable and LinkedIn would take every
// job down. Those two read as a space; the other characters XML forbids are
// left out, and broken UTF-8 becomes U+FFFD.
func xmlText(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r == '\v' || r == '\f':
			return ' '
		case r == '\t' || r == '\n' || r == '\r', r >= 0x20 && r <= 0xD7FF,
			r >= 0xE000 && r <= 0xFFFD, r >= 0x10000 && r <= utf8.MaxRune:
			return r
		}
		return -1
	}, s)
}

// The ad text's marks, as the careers page reads them (web/src/careersAd.ts):
// "- ", "• " or "* " points, "## Pay" or "**Pay**" headings, **bold** words.
var (
	bulletMark  = regexp.MustCompile(`^[-•*]\s+`)
	hashHeading = regexp.MustCompile(`^#{1,6}\s+(.+)$`)
	boldHeading = regexp.MustCompile(`^\*\*([^*]+)\*\*:?$`)
	boldWords   = regexp.MustCompile(`\*\*([^*]+)\*\*`)
)

// adHeading returns the heading a line is, if it is one.
func adHeading(line string) (string, bool) {
	if m := hashHeading.FindStringSubmatch(line); m != nil {
		return strings.TrimSuffix(strings.TrimPrefix(m[1], "**"), "**"), true
	}
	if m := boldHeading.FindStringSubmatch(line); m != nil {
		return m[1], true
	}
	return "", false
}

// inlineHTML escapes a line and keeps its **bold** words bold.
func inlineHTML(line string) string {
	return boldWords.ReplaceAllString(html.EscapeString(line), "<strong>$1</strong>")
}

// descriptionHTML writes an ad's text as the simple HTML LinkedIn shows:
// paragraphs (split by blank lines), headings in bold, points as a list, the
// text escaped so nothing typed into an ad becomes markup.
func descriptionHTML(text string) string {
	var out strings.Builder
	var para []string
	inList := false
	flush := func() {
		if len(para) > 0 {
			out.WriteString("<p>" + strings.Join(para, "<br>") + "</p>")
			para = nil
		}
	}
	endList := func() {
		if inList {
			out.WriteString("</ul>")
			inList = false
		}
	}
	for _, line := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			flush()
			endList()
			continue
		}
		if heading, ok := adHeading(line); ok {
			flush()
			endList()
			out.WriteString("<p><strong>" + html.EscapeString(strings.TrimSpace(heading)) + "</strong></p>")
			continue
		}
		if m := bulletMark.FindString(line); m != "" {
			flush()
			if !inList {
				out.WriteString("<ul>")
				inList = true
			}
			out.WriteString("<li>" + inlineHTML(line[len(m):]) + "</li>")
			continue
		}
		endList()
		para = append(para, inlineHTML(line))
	}
	flush()
	endList()
	return out.String()
}
