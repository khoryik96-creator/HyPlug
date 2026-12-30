package app

// Bola looks things up in HyPlug (1.301.0) through HyPlug's own API, called
// inside the process as the person who asks: every permission, "own or team
// only" rule, hidden salary or fee and "who was shown a salary" record is the
// one the pages have, and a rule added there later holds for Bola too. It
// reads only: GET, the lists' own counts, and the candidates' own search.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"sync"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authn"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/httpserver"
)

// The POSTs that only read: a list's filters are too long for an address.
var (
	countPaths  = []string{"/v1/companies/counts", "/v1/contacts/counts", "/v1/candidates/counts"}
	searchPaths = []string{"/v1/candidates/search"}
)

// askerKey is where a call through the door holds who it is for.
type askerKey struct{}

type assistantDoor struct {
	api func() (http.Handler, error) // built at the first look-up, when every module is wired
}

func newAssistantDoor(d Deps, m *Modules) assistantDoor {
	return assistantDoor{api: sync.OnceValues(func() (http.Handler, error) {
		return httpserver.New(httpserver.Options{
			Logger: d.Logger, API: m.Server(), Files: http.NotFoundHandler(),
			Authenticate: func(ctx context.Context, _ string) (authz.Principal, error) {
				if p, ok := ctx.Value(askerKey{}).(authz.Principal); ok {
					return p, nil
				}
				return authz.Principal{}, fmt.Errorf("%w: a look-up says who asks", authn.ErrInvalidToken)
			},
			Ready:        func(context.Context) error { return nil },
			MaxBodyBytes: maxJSONBodyBytes,
			OnServerError: func(ctx context.Context, e httpserver.ServerError) {
				m.Problems.RecordServerError(ctx, e.Principal, e.Method, e.Route, e.Path, e.RequestID, e.Err)
			},
		})
	})}
}

// Get implements assistant.Door.
func (a assistantDoor) Get(ctx context.Context, p authz.Principal, path string, query url.Values, into any) error {
	if len(query) > 0 {
		path += "?" + query.Encode()
	}
	return a.call(ctx, p, http.MethodGet, path, http.NoBody, into)
}

// Search implements assistant.Door.
func (a assistantDoor) Search(ctx context.Context, p authz.Principal, path string, filters, into any) error {
	if !slices.Contains(searchPaths, path) {
		return fmt.Errorf("assistant: %s does not search", path)
	}
	body, err := json.Marshal(filters)
	if err != nil {
		return err
	}
	return a.call(ctx, p, http.MethodPost, path, bytes.NewReader(body), into)
}

// Counts implements assistant.Door.
func (a assistantDoor) Counts(ctx context.Context, p authz.Principal, path string, filters any) ([]int, error) {
	if !slices.Contains(countPaths, path) {
		return nil, fmt.Errorf("assistant: %s does not count", path)
	}
	body, err := json.Marshal(filters)
	if err != nil {
		return nil, err
	}
	var got api.ListCounts
	if err := a.call(ctx, p, http.MethodPost, path, bytes.NewReader(body), &got); err != nil {
		return nil, err
	}
	out := make([]int, len(got.Counts))
	for i, n := range got.Counts {
		out[i] = n.GetOrEmpty()
	}
	return out, nil
}

func (a assistantDoor) call(ctx context.Context, p authz.Principal, method, target string, body io.Reader, into any) error {
	handler, err := a.api()
	if err != nil {
		return err
	}
	r, err := http.NewRequestWithContext(context.WithValue(ctx, askerKey{}, p), method, target, body)
	if err != nil {
		return err
	}
	r.Header.Set("Authorization", "Bearer look-up") // who asks is in the context: this names no one
	r.Header.Set("Content-Type", "application/json")
	answer := &heldAnswer{header: http.Header{}, status: http.StatusOK}
	handler.ServeHTTP(answer, r)
	if err := ctx.Err(); err != nil {
		return err
	}
	if answer.status != http.StatusOK {
		var e api.Error
		if err := json.Unmarshal(answer.body.Bytes(), &e); err != nil || e.Error.Code == "" {
			return fmt.Errorf("assistant: a look-up was answered %d", answer.status)
		}
		refused := apperr.New(e.Error.Code, e.Error.Message)
		if e.Error.Details != nil {
			refused.Details = *e.Error.Details // which part of the request, and why
		}
		return refused
	}
	if err := json.Unmarshal(answer.body.Bytes(), into); err != nil { // its own words may quote a figure, and are logged
		return fmt.Errorf("assistant: a look-up's answer is not what %T holds", into)
	}
	return nil
}

// heldAnswer is an answer kept in memory.
type heldAnswer struct {
	header http.Header
	status int
	wrote  bool
	body   bytes.Buffer
}

func (h *heldAnswer) Header() http.Header { return h.header }

func (h *heldAnswer) WriteHeader(status int) {
	if !h.wrote {
		h.status, h.wrote = status, true
	}
}

func (h *heldAnswer) Write(b []byte) (int, error) {
	h.wrote = true
	return h.body.Write(b)
}

var (
	_ assistant.Door      = assistantDoor{}
	_ http.ResponseWriter = (*heldAnswer)(nil)
)
