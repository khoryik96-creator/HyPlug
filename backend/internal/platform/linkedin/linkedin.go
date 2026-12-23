// Package linkedin tidies LinkedIn profile addresses, for contacts and
// candidates alike.
package linkedin

import (
	"net/url"
	"regexp"
	"strings"
)

var companyPathRe = regexp.MustCompile(`^/company/((?:[A-Za-z0-9_-]|%[0-9A-Fa-f]{2})+)(?:/.*)?$`)

// Normalize turns "my.linkedin.com/in/siti/" into
// "https://www.linkedin.com/in/siti"; lnkd.in short links are kept as they
// are (as Kano reads them). ok is false for anything else.
func Normalize(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil {
		return raw, false
	}
	host := strings.ToLower(u.Hostname())
	path := strings.Trim(u.Path, "/")
	switch {
	case path == "":
		return raw, false
	case host == "lnkd.in":
		return "https://lnkd.in/" + path, true
	case host != "linkedin.com" && !strings.HasSuffix(host, ".linkedin.com"):
		return raw, false
	}
	u.Scheme, u.Host, u.RawQuery, u.Fragment = "https", "www.linkedin.com", "", ""
	return strings.TrimSuffix(u.String(), "/"), true
}

// Profile is a person's own profile address (linkedin.com/in/<them>) as
// "https://www.linkedin.com/in/<them>", however it was written (a country's
// subdomain, http, "/en" or "/details/…" after it, a query), and key, the
// person's part in lower case: one profile, one key (an imported profile is
// looked for, and held, by it). ok is false for any other address,
// including lnkd.in short links (nobody's part shows in them).
func Profile(raw string) (url, key string, ok bool) {
	normal, ok := Normalize(raw)
	rest, found := strings.CutPrefix(normal, "https://www.linkedin.com/in/")
	if !ok || !found {
		return "", "", false
	}
	part, _, _ := strings.Cut(rest, "/")
	if part == "" || len(part) > 200 {
		return "", "", false
	}
	return "https://www.linkedin.com/in/" + part, strings.ToLower(part), true
}

// Address reads an address on linkedin.com (any country's subdomain), with
// or without https://. ok is false for any other.
func Address(raw string) (*url.URL, bool) {
	s := strings.TrimSpace(raw)
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil || u.User != nil || u.Port() != "" {
		return nil, false
	}
	host := strings.ToLower(u.Hostname())
	if host != "linkedin.com" && !strings.HasSuffix(host, ".linkedin.com") {
		return nil, false
	}
	return u, true
}

// CompanyPage is a company's LinkedIn page as the companion opens it,
// https://www.linkedin.com/company/<name>/, however it was written, and "" for
// any other address (the web app's companyPage). One page may be written in
// any letter case: compare in lower case.
func CompanyPage(raw string) string {
	u, ok := Address(raw)
	if !ok {
		return ""
	}
	m := companyPathRe.FindStringSubmatch(u.EscapedPath())
	if m == nil {
		return ""
	}
	return "https://www.linkedin.com/company/" + m[1] + "/"
}
