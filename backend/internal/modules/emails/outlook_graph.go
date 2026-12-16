package emails

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlimit"
)

type outlookGraphError struct {
	status int
	retry  time.Time
	code   string // Microsoft's error code ("ErrorAccessDenied"), when it gave one
	// badLink: the folder's saved link (or the next one Outlook gave) is not
	// one to follow: the folder starts afresh rather than retry it.
	badLink bool
	// why: what in Microsoft's answer could not be read (a 502 made here),
	// shown and logged so a failing mailbox can be told apart from another.
	why string
	// paused: refused here, without asking Microsoft, as it asked HyPlug
	// to wait for the mailbox until retry (a 429 of its own).
	paused bool
}

// unreadable is Microsoft's answer that could not be read, and why.
func unreadable(why string) *outlookGraphError {
	return &outlookGraphError{status: http.StatusBadGateway, why: why}
}

// outlookErrorCode is Microsoft's error code from an error response's body,
// kept only when it is a plain code (it is shown and logged).
var outlookErrorCode = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_.]{1,79}$`)

func outlookCode(body io.Reader) string {
	var out struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}
	raw, _ := io.ReadAll(io.LimitReader(body, 64<<10))
	if json.Unmarshal(raw, &out) != nil || !outlookErrorCode.MatchString(out.Error.Code) {
		return ""
	}
	return out.Error.Code
}

// outlookReason is the error in words for the mailbox: Microsoft's code, or
// what went wrong on the way.
func outlookReason(err *outlookGraphError) string {
	switch {
	case err.code != "":
		return "Microsoft said " + err.code
	case err.status == 0:
		return "Microsoft could not be reached"
	case err.status == http.StatusBadGateway && err.why != "":
		return "Microsoft's answer could not be read: " + err.why
	case err.status == http.StatusBadGateway:
		return "Microsoft's answer could not be read"
	default:
		return fmt.Sprintf("Microsoft answered HTTP %d", err.status)
	}
}

// outlookMaxFolders is how many of a mailbox's folders are synced.
const outlookMaxFolders = 500

var outlookGraphID = regexp.MustCompile(`^[A-Za-z0-9_+=/-]{1,1000}$`)

func (e *outlookGraphError) Error() string {
	return fmt.Sprintf("outlook mail request failed (HTTP %d)", e.status)
}

func (s *Service) outlookRoot() string {
	return strings.TrimSuffix(s.endpoint(ProviderMicrosoft).SendURL, "/sendMail")
}

func (s *Service) outlookRequest(ctx context.Context, token, method, target string, body any, out any) error {
	return s.outlookConditional(ctx, token, method, target, body, out, "")
}

func (s *Service) outlookConditional(ctx context.Context, token, method, target string, body any, out any, etag string) error {
	var data []byte
	if body != nil {
		var err error
		data, err = json.Marshal(body)
		if err != nil {
			return err
		}
	}
	response, err := s.openOutlookResponse(ctx, token, method, target, data, etag)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()
	if out == nil {
		return nil
	}
	const limit = 6 << 20
	raw, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	switch {
	case err != nil:
		return unreadable("it was cut off")
	case len(raw) > limit:
		return unreadable("it was larger than 6 MB")
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return unreadable("it was not in the expected form (" + truncate(err.Error(), 160) + ")")
	}
	return nil
}

// outlookRetryGap is the least time before a request is asked again.
const outlookRetryGap = time.Second

// openOutlookResponse is Microsoft's answer to a request: a 2xx, whose body
// holds the mailbox's turn (s.graph) until it is closed; anything else is an
// *outlookGraphError. Told to slow down, or busy, it is asked once more after
// the wait Microsoft asked, when that is short (outlookAgain).
func (s *Service) openOutlookResponse(ctx context.Context, token, method, target string, data []byte, etag string) (*http.Response, error) {
	response, err := s.outlookAttempt(ctx, token, method, target, data, etag)
	var graph *outlookGraphError
	if !errors.As(err, &graph) || !outlookAgain(graph, method, target, etag != "") {
		return response, err
	}
	timer := time.NewTimer(max(time.Until(graph.retry), outlookRetryGap))
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return nil, err
	case <-timer.C:
	}
	response, err = s.outlookAttempt(ctx, token, method, target, data, etag)
	var again *outlookGraphError
	if method != http.MethodGet && graph.status == http.StatusServiceUnavailable &&
		errors.As(err, &again) && again.status == http.StatusTooManyRequests {
		// The change may have been made while Outlook was busy: refused
		// the second time, it is still busy, never a change not made.
		graph.retry = again.retry
		return nil, graph
	}
	return response, err
}

// outlookAgain is whether a failed request is asked once more: Microsoft
// asked HyPlug to slow down (429: it did nothing), or was busy (503) with a
// request that does the same when made twice (reading, setting a message's
// fields, moving it: ids stay as they are; not one made only if the item is
// unchanged, which would then be refused as changed); and only when its wait
// is short. One refused here, as the mailbox waits a longer wait, is not.
func outlookAgain(err *outlookGraphError, method, target string, conditional bool) bool {
	if err.paused || time.Until(err.retry) > graphlimit.Patience {
		return false
	}
	switch err.status {
	case http.StatusTooManyRequests:
		return true
	case http.StatusServiceUnavailable:
		switch method {
		case http.MethodGet:
			return true
		case http.MethodPatch:
			return !conditional
		case http.MethodPost:
			return strings.HasSuffix(target, "/move")
		}
	}
	return false
}

// outlookAttempt asks Microsoft once, in the mailbox's turn.
func (s *Service) outlookAttempt(ctx context.Context, token, method, target string, data []byte, etag string) (*http.Response, error) {
	release, err := s.graph.Take(ctx, token)
	var paused *graphlimit.Paused
	if errors.As(err, &paused) {
		return nil, &outlookGraphError{status: http.StatusTooManyRequests, retry: paused.Until, paused: true}
	}
	if err != nil {
		return nil, &outlookGraphError{}
	}
	req, err := http.NewRequestWithContext(ctx, method, target, bytes.NewReader(data))
	if err != nil {
		release()
		return nil, &outlookGraphError{}
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if etag != "" {
		req.Header.Set("If-Match", etag)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Prefer", `IdType="ImmutableId", outlook.body-content-type="html", odata.maxpagesize=50`)
	client := *s.connections.HTTPClient
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	response, err := client.Do(req)
	if err != nil {
		release()
		return nil, &outlookGraphError{}
	}
	if response.StatusCode/100 != 2 {
		code := outlookCode(response.Body)
		_ = response.Body.Close()
		retry := s.graph.Heed(token, response.StatusCode, response.Header) // before the turn passes on
		release()
		return nil, &outlookGraphError{status: response.StatusCode, retry: retry, code: code}
	}
	response.Body = &turnBody{ReadCloser: response.Body, release: release}
	return response, nil
}

// turnBody is an answer's body that gives the mailbox's turn back once closed.
type turnBody struct {
	io.ReadCloser
	release func()
}

func (b *turnBody) Close() error {
	err := b.ReadCloser.Close()
	b.release()
	return err
}

func outlookContinuation(initial, next string) bool {
	base, e1 := url.Parse(initial)
	target, e2 := url.Parse(next)
	if e1 != nil || e2 != nil || target.User != nil || target.Fragment != "" || target.Scheme != base.Scheme || target.Host != base.Host {
		return false
	}
	return graphScope(outlookFolderPath(base.Path)) == graphScope(outlookFolderPath(target.Path))
}

// graphScope is a Graph path from its mail folders on, with its version: the
// same mailbox's folder whether a link says /me/... or /users/{id}/...
// (Microsoft writes either in the links it hands back).
func graphScope(path string) string {
	at := strings.Index(path, "/mailfolders")
	if at < 0 && strings.HasSuffix(path, "/messages") {
		at = len(path) - len("/messages") // the whole mailbox's mail (a search across its folders)
	}
	if at < 0 {
		return path
	}
	return graphMailbox.ReplaceAllString(path[:at], "") + path[at:]
}

// graphMailbox is the mailbox part of a Graph path: /me, or /users/{id}.
var graphMailbox = regexp.MustCompile(`/(me|users/[^/]+)$`)

// Graph may return either /mailFolders/ID or /mailfolders('ID').
// Normalize route segments while preserving the case of opaque folder IDs.
func outlookFolderPath(path string) string {
	lower := strings.ToLower(path)
	marker := "/mailfolders"
	start := strings.Index(lower, marker)
	if start < 0 {
		return path
	}
	start += len(marker)
	tail := path[start:]
	if strings.HasPrefix(tail, "('") {
		end := strings.Index(tail, "')")
		if end > 2 {
			return lower[:start] + "/" + tail[2:end] + strings.ToLower(tail[end+2:])
		}
	}
	if !strings.HasPrefix(tail, "/") {
		return lower[:start] + tail
	}
	for _, suffix := range []string{"/messages/delta", "/childfolders", "/messagerules"} {
		if strings.HasSuffix(strings.ToLower(tail), suffix) {
			return lower[:start] + tail[:len(tail)-len(suffix)] + suffix
		}
	}
	return lower[:start] + tail
}

type outlookRecipient struct {
	EmailAddress struct {
		Name    string `json:"name"`
		Address string `json:"address"`
	} `json:"emailAddress"`
}
type outlookRemoteMessage struct {
	ID, ConversationID, Subject, WebLink, ParentFolderID, ChangeKey string
	ETag                                                            string `json:"@odata.etag"`
	SentDateTime                                                    time.Time
	From, Sender                                                    outlookRecipient
	ToRecipients, CcRecipients, BccRecipients, ReplyTo              []outlookRecipient
	ReceivedDateTime, LastModifiedDateTime, CreatedDateTime         time.Time
	IsRead, IsDraft, HasAttachments                                 bool
	Removed                                                         json.RawMessage `json:"@removed"`
	Body                                                            struct{ ContentType, Content string }
	Importance                                                      string
	Flag                                                            struct{ FlagStatus string }
	InternetMessageID                                               string `json:"internetMessageId"`
}

// senderName is who sent it, as their mail app names them.
func (m outlookRemoteMessage) senderName() string {
	if m.From.EmailAddress.Address != "" {
		return m.From.EmailAddress.Name
	}
	return m.Sender.EmailAddress.Name
}

func (m outlookRemoteMessage) sender() string {
	if m.From.EmailAddress.Address != "" {
		return m.From.EmailAddress.Address
	}
	return m.Sender.EmailAddress.Address
}

type outlookRemoteFolder struct {
	ID, DisplayName, ParentFolderID string
	ChildFolderCount                int
}
type outlookPage[T any] struct {
	Value *[]T   `json:"value"`
	Next  string `json:"@odata.nextLink"`
	Delta string `json:"@odata.deltaLink"`
}

func (s *Service) outlookFolders(ctx context.Context, token string) (map[string]outlookRemoteFolder, map[string]string, error) {
	root := s.outlookRoot() + "/mailFolders"
	folders := map[string]outlookRemoteFolder{}
	pending := []string{root}
	seenPages := map[string]bool{}
	for len(pending) > 0 {
		initial := pending[0]
		pending = pending[1:]
		for next := initial; next != ""; {
			if !outlookContinuation(initial, next) || seenPages[next] || len(seenPages) >= 2*outlookMaxFolders {
				return nil, nil, &outlookGraphError{status: 502}
			}
			seenPages[next] = true
			var page outlookPage[outlookRemoteFolder]
			if err := s.outlookRequest(ctx, token, http.MethodGet, next, nil, &page); err != nil {
				return nil, nil, err
			}
			if page.Value == nil {
				return nil, nil, &outlookGraphError{status: 502}
			}
			for _, folder := range *page.Value {
				if folder.ID == "" || len(folder.ID) > 1024 {
					return nil, nil, &outlookGraphError{status: 502}
				}
				if len(folders) >= outlookMaxFolders {
					continue // a mailbox with very many folders: the first ones are synced
				}
				if _, ok := folders[folder.ID]; ok {
					continue
				}
				folders[folder.ID] = folder
				if folder.ChildFolderCount > 0 {
					pending = append(pending, root+"/"+url.PathEscape(folder.ID)+"/childFolders")
				}
			}
			next = page.Next
		}
	}
	kinds := map[string]string{}
	for _, kind := range []string{"inbox", "sentitems", "drafts", "deleteditems", "junkemail", "archive"} {
		var folder outlookRemoteFolder
		err := s.outlookRequest(ctx, token, http.MethodGet, root+"/"+kind, nil, &folder)
		var graph *outlookGraphError
		if (kind == "archive" || kind == "junkemail" || kind == "deleteditems") && errors.As(err, &graph) && graph.status == 404 {
			continue
		}
		if err != nil {
			return nil, nil, err
		}
		if folder.ID == "" || len(folder.ID) > 1024 {
			return nil, nil, &outlookGraphError{status: 502}
		}
		folders[folder.ID] = folder
		kinds[folder.ID] = kind
	}
	return folders, kinds, nil
}
