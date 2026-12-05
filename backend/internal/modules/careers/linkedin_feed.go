package careers

// The careers page's open ads as LinkedIn's XML job feed (1.134.0), the one
// LinkedIn reads for job wrapping: LinkedIn posts each job and takes it down
// once it is no longer in the feed. Each job's apply link is its ad on the
// careers page with ?via=linkedin, so applicants count as from LinkedIn.

import (
	"bytes"
	"encoding/xml"
	"html"
	"net/url"
	"strings"
	"time"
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
	City           *cdata `xml:"city,omitempty"`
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
	f := linkedInFeed{LastBuildDate: now.UTC().Format(time.RFC1123), PublisherURL: page, Publisher: company, ExpectedJobCount: len(ads)}
	for _, a := range ads {
		j := linkedInJob{
			PartnerJobID: cdata{a.ID}, Company: cdata{company}, Title: cdata{a.Title},
			Description: cdata{descriptionHTML(a.Description)}, ApplyURL: cdata{page + "/" + a.ID + "?via=linkedin"},
		}
		var place []string
		if a.Location != nil && strings.TrimSpace(*a.Location) != "" {
			place = append(place, strings.TrimSpace(*a.Location))
			j.City = &cdata{strings.TrimSpace(*a.Location)}
		}
		if a.Country != nil && *a.Country != "" {
			place = append(place, *a.Country)
			j.Country = &cdata{*a.Country}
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

// descriptionHTML writes an ad's text as the simple HTML LinkedIn shows: a
// paragraph a block, lines starting "- " or "• " as a list, the text escaped.
func descriptionHTML(text string) string {
	var out strings.Builder
	for _, block := range strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n\n") {
		lines := strings.Split(strings.TrimSpace(block), "\n")
		inList := false
		var para []string
		flush := func() {
			if len(para) > 0 {
				out.WriteString("<p>" + strings.Join(para, "<br>") + "</p>")
				para = nil
			}
		}
		for _, line := range lines {
			line = strings.TrimSpace(line)
			if line == "" {
				continue
			}
			item, isItem := strings.CutPrefix(line, "- ")
			if !isItem {
				item, isItem = strings.CutPrefix(line, "• ")
			}
			if isItem {
				flush()
				if !inList {
					out.WriteString("<ul>")
					inList = true
				}
				out.WriteString("<li>" + html.EscapeString(item) + "</li>")
				continue
			}
			if inList {
				out.WriteString("</ul>")
				inList = false
			}
			para = append(para, html.EscapeString(line))
		}
		flush()
		if inList {
			out.WriteString("</ul>")
		}
	}
	return out.String()
}
