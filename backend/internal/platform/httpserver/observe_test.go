package httpserver

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// The access log never shows a secret in a path (an invitation or reset
// link, a booking or a shortlist link): whoever reads the logs could use it.
func TestTheAccessLogLeavesSecretsOutOfPaths(t *testing.T) {
	spec, err := api.GetSpec()
	require.NoError(t, err)
	paths := make([]string, 0, spec.Paths.Len())
	for p := range spec.Paths.Map() {
		paths = append(paths, p)
	}
	var log bytes.Buffer
	handler := observe(slog.New(slog.NewJSONHandler(&log, nil)), "", secretPathsOf(paths), nil,
		http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusGone) }))
	secret := "3f9a0c1b2d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5061728394a5b6c7d8e"
	for path, logged := range map[string]string{
		"/v1/auth/links/" + secret:                                    "/v1/auth/links/{linkToken}",
		"/v1/public/bookings/" + secret:                               "/v1/public/bookings/{bookingToken}",
		"/v1/public/client-shortlists/" + secret + "/candidates/x/cv": "/v1/public/client-shortlists/{shortlistToken}/candidates/x/cv",
		"/v1/auth/links/" + secret + "/no-such-route":                 "/v1/auth/links/{linkToken}/no-such-route",
		"/v1/candidates/cand_1":                                       "/v1/candidates/cand_1", // ids stay, for finding a request
		// Written another way (empty segments, dots, letter case): the secret is left out too.
		"//v1/auth/links/" + secret:        "/v1/auth/links/{linkToken}",
		"/v1//auth/links/" + secret:        "/v1/auth/links/{linkToken}",
		"/v1/auth/./links/" + secret + "/": "/v1/auth/links/{linkToken}",
		"/v1/x/../auth/links//" + secret:   "/v1/auth/links/{linkToken}",
		"/V1/Auth/Links/" + secret:         "/V1/Auth/Links/{linkToken}",
	} {
		log.Reset()
		for _, method := range []string{http.MethodGet, http.MethodPost, http.MethodDelete} {
			handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(method, path, nil))
		}
		assert.NotContains(t, log.String(), secret, path)
		assert.Contains(t, log.String(), `"path":"`+logged+`"`, path)
	}
}

// A server error (500) is handed to OnServerError once its answer is
// sent (the Problems list keeps it), a panic too; an expected error (a 4xx,
// a 503 said on purpose) and a client gone away are not.
func TestServerErrorsAreHandedOn(t *testing.T) {
	var got []ServerError
	var w *httptest.ResponseRecorder
	hook := func(_ context.Context, e ServerError) {
		assert.True(t, w.Flushed, "the answer is sent before the error is recorded: nobody waits on it")
		got = append(got, e)
	}
	serve := func(h http.HandlerFunc) *httptest.ResponseRecorder {
		w = httptest.NewRecorder()
		observe(slog.New(slog.NewJSONHandler(io.Discard, nil)), "", nil, hook, h).ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/v1/things?q=x", nil))
		return w
	}

	failed := serve(func(w http.ResponseWriter, r *http.Request) {
		setCaller(r.Context(), authz.NewPrincipalWithAccess("ten_1", "usr_1", "", "", api.RoleRecruiter, nil, authz.Scope{}))
		setRoute(r.Context(), "/v1/things")
		WriteError(w, r, errors.New("reading things: connection refused"))
	})
	assert.Equal(t, http.StatusInternalServerError, failed.Code)
	require.Len(t, got, 1)
	assert.Equal(t, "ten_1", got[0].Principal.TenantID)
	assert.Equal(t, "usr_1", got[0].Principal.UserID)
	assert.Equal(t, http.MethodGet, got[0].Method)
	assert.Equal(t, "/v1/things", got[0].Route)
	assert.Equal(t, "/v1/things", got[0].Path, "never the query string")
	assert.Equal(t, failed.Header().Get("X-Request-Id"), got[0].RequestID)
	assert.EqualError(t, got[0].Err, "reading things: connection refused")

	serve(func(http.ResponseWriter, *http.Request) { panic("boom") })
	require.Len(t, got, 2)
	assert.EqualError(t, got[1].Err, "panic: boom")
	assert.Empty(t, got[1].Principal.TenantID, "nobody signed in")

	serve(func(w http.ResponseWriter, r *http.Request) { WriteError(w, r, apperr.NotFound("thing")) })
	unavailable := serve(func(w http.ResponseWriter, r *http.Request) {
		WriteError(w, r, apperr.New(api.ErrorCodeSERVICEUNAVAILABLE, "Files cannot be checked for viruses right now.").WithCause(errors.New("dial unix: no such file")))
	})
	assert.Equal(t, http.StatusServiceUnavailable, unavailable.Code)
	serve(func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithCancel(r.Context())
		cancel()
		WriteError(w, r.WithContext(ctx), context.Canceled)
	})
	assert.Len(t, got, 2, "a 404, a 503 said on purpose and a client gone away are no server errors")
}
