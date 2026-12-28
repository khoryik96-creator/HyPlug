package calendars

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlimit"
)

const calendarScope = "openid offline_access User.Read Calendars.ReadWrite"

type tokens struct {
	AccessToken, RefreshToken, Scope string
	ExpiresAt                        time.Time
}
type providerError struct {
	Status int
	Retry  time.Duration
}

// Error is for the log (whatWentWrong says it to the person).
func (e *providerError) Error() string {
	if e.Status == 0 {
		return "outlook calendar: no answer"
	}
	return "outlook calendar: HTTP " + strconv.Itoa(e.Status)
}

// request asks Microsoft; an event in the answer has its message as text.
func (s *Service) request(ctx context.Context, method, target, token string, body []byte, key string) ([]byte, error) {
	return s.requestAs(ctx, "text", method, target, token, body, key)
}

// requestAs asks Microsoft for messages as "text" or as "html".
func (s *Service) requestAs(ctx context.Context, messages, method, target, token string, body []byte, key string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, target, bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("calendar request could not be prepared")
	}
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	} else {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	req.Header.Set("Prefer", `outlook.timezone="UTC", IdType="ImmutableId", outlook.body-content-type="`+messages+`"`)
	if key != "" {
		req.Header.Set("If-Match", key)
	}
	if token != "" {
		// The mailbox's turn, shared with its mail (graphlimit): nothing is
		// sent until it comes, nor while Microsoft asked HyPlug to wait.
		release, err := s.turns.Take(ctx, token)
		var paused *graphlimit.Paused
		if errors.As(err, &paused) {
			return nil, &providerError{Status: http.StatusTooManyRequests, Retry: time.Until(paused.Until)}
		}
		if err != nil {
			return nil, &providerError{Status: 0}
		}
		defer release()
	}
	response, err := s.config.HTTP.Do(req)
	if err != nil {
		return nil, &providerError{Status: 0}
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode/100 != 2 {
		if token != "" {
			s.turns.Heed(token, response.StatusCode, response.Header) // a wait asked holds the whole mailbox
		}
		delay := time.Duration(0)
		if at := graphlimit.RetryAfter(response.Header); !at.IsZero() {
			delay = time.Until(at)
		}
		return nil, &providerError{Status: response.StatusCode, Retry: delay}
	}
	raw, err := io.ReadAll(io.LimitReader(response.Body, (5<<20)+1))
	if err != nil {
		return nil, &providerError{Status: 0} // it broke off
	}
	if len(raw) > 5<<20 {
		return nil, errAnswerTooBig
	}
	return withoutNUL(raw), nil
}

var jsonEscape = regexp.MustCompile(`\\(u0000|[\s\S])`)

// withoutNUL is a JSON answer without the NUL characters in its texts: the
// database cannot hold one, and one in an appointment would stop every refresh.
func withoutNUL(raw []byte) []byte {
	nul := []byte(`\u0000`)
	if !bytes.Contains(raw, nul) {
		return raw
	}
	return jsonEscape.ReplaceAllFunc(raw, func(escape []byte) []byte {
		if bytes.Equal(escape, nul) {
			return nil
		}
		return escape
	})
}
func (s *Service) exchange(ctx context.Context, app Application, form url.Values) (tokens, error) {
	form.Set("client_id", app.ClientID)
	form.Set("client_secret", app.ClientSecret)
	raw, err := s.request(ctx, "POST", s.config.Provider.TokenURL, "", []byte(form.Encode()), "")
	if err != nil {
		return tokens{}, err
	}
	var p struct {
		Access  string `json:"access_token"`
		Refresh string `json:"refresh_token"`
		Type    string `json:"token_type"`
		Expires int    `json:"expires_in"`
		Scope   string `json:"scope"`
	}
	if json.Unmarshal(raw, &p) != nil || p.Access == "" || !strings.EqualFold(p.Type, "Bearer") || p.Expires < 1 || p.Expires > 86400 {
		return tokens{}, &outlookProblem{what: "Microsoft gave a sign-in HyPlug could not read", check: "the token answer is not usable"}
	}
	return tokens{AccessToken: p.Access, RefreshToken: p.Refresh, ExpiresAt: s.now().Add(time.Duration(p.Expires) * time.Second), Scope: p.Scope}, nil
}
func writeScope(scope string) bool {
	for _, v := range strings.Fields(scope) {
		if strings.EqualFold(v, "Calendars.ReadWrite") || strings.EqualFold(v, "https://graph.microsoft.com/Calendars.ReadWrite") {
			return true
		}
	}
	return false
}

type outlookIdentity struct {
	ID, Address, CalendarID, CalendarName string
	Teams                                 bool
}

func (s *Service) profile(ctx context.Context, token string) (outlookIdentity, error) {
	var out outlookIdentity
	raw, err := s.request(ctx, "GET", s.graph("/me?$select=id,mail,userPrincipalName"), token, nil, "")
	if err != nil {
		return out, err
	}
	var p struct{ ID, Mail, UserPrincipalName string }
	if json.Unmarshal(raw, &p) != nil || p.ID == "" {
		return out, &outlookProblem{what: "Microsoft did not say whose account this is", check: "the profile has no id"}
	}
	address := p.Mail
	if address == "" {
		address = p.UserPrincipalName
	}
	parsed, err := mail.ParseAddress(address)
	if err != nil || parsed.Address != address || strings.ContainsAny(address, "\r\n") {
		return out, &outlookProblem{what: "This Microsoft account has no Outlook mailbox", check: "the profile has no usable address"}
	}
	raw, err = s.request(ctx, "GET", s.graph("/me/calendar?$select=id,name,canEdit,allowedOnlineMeetingProviders"), token, nil, "")
	if err != nil {
		return out, err
	}
	var cal struct {
		ID, Name                      string
		CanEdit                       bool
		AllowedOnlineMeetingProviders []string
	}
	if json.Unmarshal(raw, &cal) != nil || cal.ID == "" || !cal.CanEdit {
		return out, &outlookProblem{what: "Outlook gave no calendar HyPlug may add appointments to", check: "no editable default calendar"}
	}
	out = outlookIdentity{ID: p.ID, Address: strings.ToLower(address), CalendarID: cal.ID, CalendarName: cal.Name}
	for _, provider := range cal.AllowedOnlineMeetingProviders {
		if provider == "teamsForBusiness" {
			out.Teams = true
		}
	}
	return out, nil
}
func (s *Service) graph(path string) string {
	return strings.TrimRight(s.config.Provider.GraphURL, "/") + path
}
func (s *Service) calendarPath(id string) string { return "/me/calendars/" + url.PathEscape(id) }
