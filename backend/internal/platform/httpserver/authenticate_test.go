package httpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authn"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Only a sign-in that was refused is answered 401, which signs the person
// out. One that could not be looked up (the database restarts) is a 503 to
// try again, logged once with its cause, which the answer never says.
func TestOnlyARefusedSignInSignsSomeoneOut(t *testing.T) {
	router, err := Router()
	require.NoError(t, err)
	var log bytes.Buffer
	ask := func(ctx context.Context, answer error) (*httptest.ResponseRecorder, []map[string]any) {
		t.Helper()
		log.Reset()
		reached := false
		handler := observe(slog.New(slog.NewJSONHandler(&log, nil)), "", nil, nil, enforceContract(router,
			func(_ context.Context, token string) (authz.Principal, error) {
				assert.Equal(t, "a-token", token)
				return authz.Principal{}, answer
			}, 1<<20, 1<<20, http.HandlerFunc(func(http.ResponseWriter, *http.Request) { reached = true })))
		r := httptest.NewRequest(http.MethodGet, "/v1/me", nil).WithContext(ctx)
		r.Header.Set("Authorization", "Bearer a-token")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		assert.Equal(t, answer == nil, reached, "%v", answer)
		var said []map[string]any // what it logs beside the request itself
		for line := range bytes.Lines(log.Bytes()) {
			var entry map[string]any
			require.NoError(t, json.Unmarshal(line, &entry))
			if entry["msg"] != "http request" {
				said = append(said, entry)
			}
		}
		return w, said
	}
	codeOf := func(w *httptest.ResponseRecorder) api.Error {
		t.Helper()
		var body api.Error
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body), "%s", w.Body)
		return body
	}

	w, said := ask(t.Context(), fmt.Errorf("%w: token is expired", authn.ErrInvalidToken))
	assert.Equal(t, http.StatusUnauthorized, w.Code)
	assert.Equal(t, api.ErrorCodeUNAUTHENTICATED, codeOf(w).Error.Code)
	assert.NotContains(t, w.Body.String(), "token is expired", "the reason is for the log")
	require.Len(t, said, 2, "why, then the answer")
	assert.Equal(t, "authentication failed", said[0]["msg"])
	assert.Contains(t, said[0]["reason"], "token is expired")

	away := errors.New("failed to connect to `host=postgres`: connection refused")
	w, said = ask(t.Context(), fmt.Errorf("database: scoping transaction: %w", away))
	assert.Equal(t, http.StatusServiceUnavailable, w.Code)
	busy := codeOf(w)
	assert.Equal(t, api.ErrorCodeSERVICEUNAVAILABLE, busy.Error.Code)
	assert.Equal(t, "HyPlug is busy. Try again in a moment.", busy.Error.Message)
	assert.NotContains(t, w.Body.String(), "postgres")
	require.Len(t, said, 1, "logged once")
	assert.Equal(t, "ERROR", said[0]["level"])
	assert.Contains(t, said[0]["error"], away.Error())

	w, _ = ask(t.Context(), apperr.New(api.ErrorCodeFORBIDDEN, "Not from here."))
	assert.Equal(t, http.StatusForbidden, w.Code, "an answer of its own is kept as it is")
	assert.Equal(t, "Not from here.", codeOf(w).Error.Message)

	gone, cancel := context.WithCancel(t.Context())
	cancel()
	w, said = ask(gone, context.Canceled)
	assert.Empty(t, w.Body.String(), "the client went away: nobody is told")
	assert.Empty(t, said, "nor is it an error of ours")

	w, _ = ask(t.Context(), nil)
	assert.Equal(t, http.StatusOK, w.Code)
}
